// Crafting calculation. Pure functions, no DOM - everything the page shows
// is derived from calculate().
//
// How it works
//  1. Starting from the wanted items, follow the chosen recipe of every item
//     down to items that are obtained (mined, bought, looted, or have no recipe).
//  2. Order the items so that every item is handled after everything that
//     consumes it, and (where possible) after the recipes that produce it as
//     a by-product. Then the full demand of an item is known when it is handled.
//  3. Walk that order: use what the player already has in stock first, then
//     left-overs (by-products of earlier steps), otherwise run the item's
//     recipe as often as needed (whole runs), add its inputs to the demand
//     and its outputs (incl. by-products) to the left-over pool. Stock is
//     never used for the wanted items themselves - those are what the player
//     wants to make.

const EPS = 1e-9;

const add = (map, key, value) => map.set(key, (map.get(key) ?? 0) + value);

// Warnings are language-neutral: a text key plus parameters (item ids, recipe
// codes); the page turns them into text. Duplicates are dropped.
class Warnings {
  constructor() { this.map = new Map(); }
  add(key, params = {}) { this.map.set(`${key}|${JSON.stringify(params)}`, { key, params }); }
  list() { return [...this.map.values()]; }
}

export function buildIndex(db) {
  const items = new Map(db.items.map((i) => [i.id, i]));
  const facilities = new Map(db.facilities.map((f) => [f.id, f]));
  const recipes = new Map(db.recipes.map((r) => [r.id, { ...r, ins: [], outs: [] }]));
  for (const l of db.recipe_lines) {
    const r = recipes.get(l.recipe_id);
    if (r) (l.direction === 'IN' ? r.ins : r.outs).push(l);
  }
  const sorted = [...recipes.values()].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const producers = new Map();
  for (const r of sorted) {
    for (const o of r.outs) {
      if (!producers.has(o.item_id)) producers.set(o.item_id, []);
      const list = producers.get(o.item_id);
      if (!list.includes(r)) list.push(r);
    }
  }
  return { db, items, facilities, recipes, producers };
}

// ---------------------------------------------------------------------------
// Ship, modules, skills → effects
// ---------------------------------------------------------------------------

export function activeEffects(idx, loadout) {
  const { effects } = idx.db;
  const out = [];
  if (loadout.shipId != null) {
    for (const e of effects) if (e.ship_id === loadout.shipId) out.push({ e, times: 1 });
  }
  // only what works as long as the module is fitted; "while switched on"
  // and "on the target" effects are not used yet
  for (const moduleId of Object.values(loadout.modules ?? {}).flat()) {
    if (moduleId == null) continue;
    for (const e of effects) if (e.module_id === moduleId && (e.condition ?? 'always') === 'always') out.push({ e, times: 1 });
  }
  for (const [skillId, level] of Object.entries(loadout.skills ?? {})) {
    if (!(level > 0)) continue;
    for (const e of effects) if (e.skill_id === Number(skillId)) out.push({ e, times: e.per_level ? level : 1 });
  }
  return out;
}

function matches(e, ctx) {
  if (e.target_category != null) return ctx.item?.category === e.target_category;
  if (e.target_item_id != null) return ctx.item?.id === e.target_item_id;
  if (e.target_facility_id != null) return ctx.facility?.id === e.target_facility_id;
  if (e.target_facility_type != null) return ctx.facility?.type === e.target_facility_type;
  return true;
}

// (base + fixed bonuses) × (1 + percent bonuses)
export function applyStat(effects, stat, base, ctx = {}) {
  let fixed = 0;
  let pct = 0;
  for (const { e, times } of effects) {
    if (e.stat_key !== stat || !matches(e, ctx)) continue;
    if (e.operation === 'add') fixed += e.value * times;
    else pct += e.value * times;
  }
  return (base + fixed) * (1 + pct / 100);
}

export function shipStat(idx, shipId, key) {
  const s = idx.db.ship_stats.find((x) => x.ship_id === shipId && x.stat_key === key);
  return s ? s.value : null;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

// routes: { [itemId]: recipeId | 'obtain' } - the user's choices
// prefer: 'auto' | 'ship' | 'station' - where to process when recipes are otherwise equal
export function routeFor(idx, routes, itemId, prefer = 'auto') {
  const options = idx.producers.get(itemId) ?? [];
  const choice = routes[itemId];
  if (choice === 'obtain') return null;
  if (choice != null) {
    const r = options.find((o) => o.id === choice);
    if (r) return r;
  }
  // default: mined items are mined, everything else is crafted if possible …
  if (!options.length || idx.items.get(itemId)?.source === 'Mining') return null;
  // … preferably with a recipe the user picked for another item, so that
  // e.g. choosing the refinery for Silicon also makes Oxygen there …
  const picked = new Set(Object.values(routes));
  const mine = options.find((o) => picked.has(o.id));
  if (mine) return mine;
  // … otherwise with the most "normal" recipe (see defaultRank)
  return [...options].sort((a, b) => compareRank(defaultRank(idx, a, prefer), defaultRank(idx, b, prefer)))[0];
}

// How hard it is to get an item without luck: mined 0, bought 1, salvaged 2,
// looted / unknown 3. A craftable item counts as its easiest recipe's
// hardest input, e.g. Iron from mined ore = 0, Alien Metal Shards (bought,
// or sorted from looted shards) = 1.
const SOURCE_EFFORT = { Mining: 0, Buy: 1, Salvage: 2 };

function inputEffort(idx, itemId, visiting = new Set()) {
  idx.effort ??= new Map();
  if (idx.effort.has(itemId)) return idx.effort.get(itemId);
  const item = idx.items.get(itemId);
  let best = SOURCE_EFFORT[item?.source] ?? 3;
  if (best > 0 && !visiting.has(itemId)) {
    visiting.add(itemId);
    for (const r of idx.producers.get(itemId) ?? []) {
      best = Math.min(best, Math.max(0, ...r.ins.map((l) => inputEffort(idx, l.item_id, visiting))));
    }
    visiting.delete(itemId);
  }
  if (!visiting.size) idx.effort.set(itemId, best); // only cache results not cut short by a loop
  return best;
}

// Default recipe choice, best first:
//  1. inputs you can get reliably (mine / craft) before bought, salvaged, looted ones
//  2. dedicated recipes (few outputs) before dismantling / by-product recipes
//  3. the place the user prefers: on the ship (free) or at a station (better yield)
//  4. cheaper (credits per run)
//  5. recipe ID
function defaultRank(idx, r, prefer = 'auto') {
  const onShip = idx.facilities.get(r.facility_id)?.place === 'Ship';
  return [
    Math.max(0, ...r.ins.map((l) => inputEffort(idx, l.item_id))),
    r.outs.length,
    prefer === 'ship' ? (onShip ? 0 : 1) : prefer === 'station' ? (onShip ? 1 : 0) : 0,
    r.cost_credits ?? 0,
  ];
}

function compareRank(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0; // stable sort keeps recipe-ID order
}

export function outputsPerRun(idx, recipe, effects, warnings = new Warnings()) {
  const facility = idx.facilities.get(recipe.facility_id);
  const out = new Map();
  for (const o of recipe.outs) {
    const item = idx.items.get(o.item_id);
    if (o.amount == null) {
      warnings.add('warn.unknownAmount', { recipe: recipe.code, itemId: o.item_id });
      continue;
    }
    let amount = applyStat(effects, 'processing_yield', o.amount, { item, facility });
    if (o.chance != null) {
      amount *= o.chance / 100;
      warnings.add('warn.dropChance', { recipe: recipe.code, itemId: o.item_id, chance: o.chance });
    }
    add(out, o.item_id, amount);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Main calculation
// ---------------------------------------------------------------------------

// Order the steps so that every step comes after the steps whose outputs it
// uses, and work at the same facility comes together (fewer flights between
// stations). Only recipe loops can make this impossible; then the earliest
// remaining step goes next.
function fewerStops(steps) {
  const needs = steps.map((s) => {
    const ins = new Set(s.ins.map((l) => l.itemId));
    return new Set(steps.map((p, i) => (p !== s && p.outs.some((o) => ins.has(o.itemId)) ? i : -1)).filter((i) => i >= 0));
  });
  const done = new Set();
  const out = [];
  let facility = null;
  while (out.length < steps.length) {
    const open = steps.map((_, i) => i).filter((i) => !done.has(i));
    let ready = open.filter((i) => [...needs[i]].every((p) => done.has(p)));
    if (!ready.length) ready = [open[0]];
    const next = ready.find((i) => steps[i].recipe.facility_id === facility) ?? ready[0];
    done.add(next);
    out.push(steps[next]);
    facility = steps[next].recipe.facility_id;
  }
  return out;
}

// Consecutive steps at the same facility form one stop
function toStops(steps) {
  const stops = [];
  for (const s of steps) {
    const last = stops[stops.length - 1];
    if (last && last.facility?.id === s.facility?.id) last.steps.push(s);
    else stops.push({ facility: s.facility, steps: [s] });
  }
  return stops;
}

// Materials: what comes out of the first processing of gathered raw items
// (steps whose inputs are all mined, salvaged or looted, e.g. ore in the
// smelter), how much of it the plan needs and what is left over. What is not
// needed can be processed further right away.
const GATHERED = new Set(['Mining', 'Salvage', 'Loot']);

function materialsFrom(idx, steps, demand, fromStock, obtain) {
  const made = new Map();
  const from = new Map();
  for (const s of steps) {
    if (!s.ins.length || !s.ins.every((l) => GATHERED.has(idx.items.get(l.itemId)?.source))) continue;
    for (const o of s.outs) {
      add(made, o.itemId, o.qty);
      if (!from.has(o.itemId)) from.set(o.itemId, []);
      from.get(o.itemId).push(s);
    }
  }
  return [...made].map(([itemId, qty]) => {
    // the plan's use of the item, apart from what comes from stock or is obtained otherwise
    const used = (demand.get(itemId) ?? 0) - (fromStock.get(itemId) ?? 0) - (obtain.get(itemId) ?? 0);
    const need = Math.min(qty, Math.max(0, used));
    return {
      itemId,
      made: qty,
      need: need > 1e-6 ? need : 0,
      left: qty - need > 1e-6 ? qty - need : 0,
      steps: from.get(itemId),
      rawIds: [...new Set(from.get(itemId).flatMap((s) => s.ins.map((l) => l.itemId)))],
    };
  });
}

// stock: { [itemId]: amount } - what the player already has
export function calculate(idx, { targets, routes = {}, effects = [], prefer = 'auto', stock = {} }) {
  const warnings = new Warnings();

  // 1. all items involved and their chosen recipe
  const chosen = new Map();
  const stack = targets.map((t) => t.itemId);
  while (stack.length) {
    const id = stack.pop();
    if (chosen.has(id)) continue;
    const r = routeFor(idx, routes, id, prefer);
    chosen.set(id, r);
    if (r) for (const l of r.ins) stack.push(l.item_id);
  }

  // 2. processing order
  const nodes = [...chosen.keys()];
  const consumes = [];
  const byproducts = [];
  for (const a of nodes) {
    const r = chosen.get(a);
    if (!r) continue;
    for (const l of r.ins) if (l.item_id !== a) consumes.push([a, l.item_id]);
    for (const o of r.outs) {
      if (o.item_id !== a && chosen.has(o.item_id) && chosen.get(o.item_id) !== r) byproducts.push([a, o.item_id]);
    }
  }
  const order = [];
  const remaining = new Set(nodes);
  let useByproducts = true;
  while (remaining.size) {
    const edges = useByproducts ? consumes.concat(byproducts) : consumes;
    const blocked = new Set(edges.filter(([a, b]) => remaining.has(a) && remaining.has(b)).map(([, b]) => b));
    const ready = [...remaining].filter((n) => !blocked.has(n));
    if (ready.length) {
      for (const n of ready) {
        order.push(n);
        remaining.delete(n);
      }
    } else if (useByproducts) {
      useByproducts = false;
    } else {
      // items that need each other: obtain one of them instead of crafting it
      const n = [...remaining][0];
      chosen.set(n, null);
      for (let i = consumes.length - 1; i >= 0; i--) if (consumes[i][0] === n) consumes.splice(i, 1);
      warnings.add('warn.loop', { itemId: n });
    }
  }

  // 3. walk the order
  const demand = new Map();
  const wanted = new Map();
  for (const t of targets) {
    add(demand, t.itemId, t.qty);
    add(wanted, t.itemId, t.qty);
  }
  const pool = new Map();
  const stockLeft = new Map(Object.entries(stock).map(([id, q]) => [Number(id), Number(q)]).filter(([, q]) => q > 0));
  const fromStock = new Map();
  const obtain = new Map();
  const runs = new Map();
  const stepOrder = [];
  const perRun = new Map();
  const done = new Set();

  for (const x of order) {
    done.add(x);
    let need = demand.get(x) ?? 0;
    if (need <= EPS) continue;

    // stock first: what the player has is used even when another step makes
    // the item as a by-product (that by-product is then left over). Stock
    // covers what other steps need, not the wanted amount itself.
    const usable = Math.min(stockLeft.get(x) ?? 0, need - Math.min(need, wanted.get(x) ?? 0));
    if (usable > EPS) {
      stockLeft.set(x, stockLeft.get(x) - usable);
      add(fromStock, x, usable);
      need -= usable;
    }
    if (need <= EPS) continue;

    const have = pool.get(x) ?? 0;
    const take = Math.min(have, need);
    if (take > 0) {
      pool.set(x, have - take);
      need -= take;
    }
    if (need <= EPS) continue;

    const r = chosen.get(x);
    if (!r) {
      add(obtain, x, need);
      continue;
    }
    if (!perRun.has(r.id)) perRun.set(r.id, outputsPerRun(idx, r, effects, warnings));
    const outs = perRun.get(r.id);
    const per = outs.get(x) ?? 0;
    if (!(per > EPS)) {
      warnings.add('warn.noAmount', { recipe: r.code, itemId: x });
      add(obtain, x, need);
      continue;
    }
    const n = Math.ceil(need / per - 1e-9);
    if (!runs.has(r.id)) stepOrder.push(r.id);
    add(runs, r.id, n);
    for (const l of r.ins) {
      if (l.amount == null) {
        warnings.add('warn.unknownAmount', { recipe: r.code, itemId: l.item_id });
        continue;
      }
      if (done.has(l.item_id)) {
        // only happens with recipe loops
        add(obtain, l.item_id, l.amount * n);
        continue;
      }
      add(demand, l.item_id, l.amount * n);
    }
    for (const [o, amount] of outs) add(pool, o, amount * n);
    add(pool, x, -need);
  }

  // 4. results
  const steps = fewerStops(stepOrder.reverse().map((id) => {
    const r = idx.recipes.get(id);
    const n = runs.get(id);
    const facility = idx.facilities.get(r.facility_id);
    const seconds = r.duration_s != null ? applyStat(effects, 'processing_time', r.duration_s, { facility }) * n : null;
    return {
      recipe: r,
      facility,
      runs: n,
      forItems: [...chosen].filter(([, rr]) => rr === r).map(([itemId]) => itemId).filter((i) => (demand.get(i) ?? 0) > EPS),
      ins: r.ins.map((l) => ({ itemId: l.item_id, qty: l.amount == null ? null : l.amount * n })),
      outs: [...perRun.get(id)].map(([itemId, a]) => ({ itemId, qty: a * n })),
      credits: (r.cost_credits ?? 0) * n,
      seconds,
    };
  }));

  const surplus = [...pool].filter(([, v]) => v > 1e-6).map(([itemId, qty]) => ({ itemId, qty }));

  return {
    chosen,
    obtain: [...obtain].map(([itemId, qty]) => ({ itemId, qty })),
    fromStock: [...fromStock].map(([itemId, qty]) => ({ itemId, qty })),
    materials: materialsFrom(idx, steps, demand, fromStock, obtain),
    steps,
    stops: toStops(steps),
    surplus,
    warnings: warnings.list(),
    totals: {
      credits: steps.reduce((s, x) => s + x.credits, 0),
      seconds: steps.some((x) => x.seconds == null) ? null : steps.reduce((s, x) => s + x.seconds, 0),
    },
  };
}
