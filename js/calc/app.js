import { h } from '../dom.js';
import { db, load, findByName } from '../data.js';
import { buildIndex, activeEffects, applyStat, shipStat, calculate } from './engine.js';

const STORE_KEY = 'orbital-fabricator:calc:v1';
const root = document.getElementById('calc');
let idx;
let state = { targets: [], routes: {}, shipId: null, modules: {}, skills: {} };
const els = {};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const fmt = (n) => (n == null ? '?' : Number(n.toFixed(2)).toLocaleString('en-US', { maximumFractionDigits: 2 }));
const itemName = (id) => idx.items.get(id)?.name ?? `#${id}`;

function fmtTime(seconds) {
  if (seconds == null) return null;
  const s = Math.round(seconds);
  const d = Math.floor(s / 86400);
  const hrs = Math.floor((s % 86400) / 3600);
  const min = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [d && `${d} d`, hrs && `${hrs} h`, min && `${min} min`, !d && !hrs && sec && `${sec} s`].filter(Boolean).join(' ') || '0 s';
}

function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s) state = { ...state, ...s };
  } catch {
    /* ignore broken storage */
  }
  // drop references to things that no longer exist
  state.targets = state.targets.filter((t) => idx.items.has(t.itemId));
  if (state.shipId != null && !db.ships.some((s) => s.id === state.shipId)) state.shipId = null;
}

function update() {
  save();
  renderResults();
}

// ---------------------------------------------------------------------------
// left side: what to build, ship
// ---------------------------------------------------------------------------
function renderTargets() {
  const input = h('input', { type: 'text', list: 'dl-items', placeholder: 'Item, e.g. Silicon', class: 'ref' });
  const qty = h('input', { type: 'text', inputmode: 'numeric', value: '1', class: 'num qty' });
  const msg = h('p', { class: 'error small' });
  const addTarget = (e) => {
    e.preventDefault();
    msg.textContent = '';
    const item = findByName('items', input.value);
    const n = Number(String(qty.value).replace(',', '.'));
    if (!item) {
      msg.textContent = input.value.trim() ? `"${input.value.trim()}" is not a known item.` : 'Choose an item.';
      return;
    }
    if (!(n > 0)) {
      msg.textContent = 'Enter an amount greater than 0.';
      return;
    }
    const existing = state.targets.find((t) => t.itemId === item.id);
    if (existing) existing.qty += n;
    else state.targets.push({ itemId: item.id, qty: n });
    input.value = '';
    qty.value = '1';
    input.focus();
    renderTargetList();
    update();
  };
  els.targetList = h('div', { class: 'targets' });
  els.targets.replaceChildren(
    h('h2', {}, 'What do you want to make?'),
    h('form', { class: 'add-row', onsubmit: addTarget }, input, qty, h('button', { type: 'submit', class: 'primary' }, 'Add')),
    msg,
    els.targetList,
  );
  renderTargetList();
}

function renderTargetList() {
  if (!state.targets.length) {
    els.targetList.replaceChildren(h('p', { class: 'muted small' }, 'Nothing selected yet.'));
    return;
  }
  els.targetList.replaceChildren(...state.targets.map((t) => h('div', { class: 'target-row' },
    h('span', { class: 'grow' }, itemName(t.itemId)),
    h('input', {
      type: 'text',
      inputmode: 'numeric',
      class: 'num qty',
      value: String(t.qty),
      onchange: (e) => {
        const n = Number(String(e.target.value).replace(',', '.'));
        if (n > 0) t.qty = n;
        e.target.value = String(t.qty);
        update();
      },
    }),
    h('button', {
      class: 'ghost small',
      title: 'Remove',
      onclick: () => {
        state.targets = state.targets.filter((x) => x !== t);
        renderTargetList();
        update();
      },
    }, '✕'))));
}

function moduleOptions(slotType) {
  return db.modules.filter((m) => m.slot_type === slotType).sort((a, b) => a.name.localeCompare(b.name));
}

function renderShip() {
  const ships = [...db.ships].sort((a, b) => a.name.localeCompare(b.name));
  const shipSelect = h('select', {
    value: state.shipId != null ? String(state.shipId) : '',
    onchange: (e) => {
      state.shipId = e.target.value ? Number(e.target.value) : null;
      state.modules = {};
      renderShip();
      update();
    },
  }, h('option', { value: '' }, '— no ship selected —'), ...ships.map((s) => h('option', { value: String(s.id) }, s.name)));

  const parts = [h('h2', {}, 'Your ship'), shipSelect];

  if (state.shipId != null) {
    const cargo = shipStat(idx, state.shipId, 'cargo_capacity');
    if (cargo != null) parts.push(h('p', { class: 'muted small' }, `Base cargo hold: ${fmt(cargo)} m³`));
    const slotSort = (t) => db.slot_types.find((x) => x.name === t)?.sort ?? 99;
    const slots = db.ship_slots
      .filter((s) => s.ship_id === state.shipId && s.count > 0)
      .sort((a, b) => slotSort(a.slot_type) - slotSort(b.slot_type));
    for (const slot of slots) {
      const fitted = (state.modules[slot.slot_type] ??= []);
      fitted.length = slot.count;
      const options = moduleOptions(slot.slot_type);
      parts.push(h('div', { class: 'slot-group' },
        h('h3', {}, `${slot.slot_type} slots (${slot.count})`),
        ...Array.from({ length: slot.count }, (_, i) => h('select', {
          value: fitted[i] != null ? String(fitted[i]) : '',
          onchange: (e) => {
            fitted[i] = e.target.value ? Number(e.target.value) : null;
            update();
          },
        }, h('option', { value: '' }, '— empty —'), ...options.map((m) => h('option', { value: String(m.id) }, m.name))))));
    }
    parts.push(h('p', { class: 'muted small' }, 'Only modules with entered effects change the result.'));
  }

  if (db.skills.length) {
    parts.push(h('h2', {}, 'Your skills'));
    for (const s of [...db.skills].sort((a, b) => a.name.localeCompare(b.name))) {
      parts.push(h('label', { class: 'skill-row' },
        h('span', { class: 'grow' }, s.name),
        h('input', {
          type: 'number', min: 0, max: s.max_level ?? undefined, class: 'num qty',
          value: String(state.skills[s.id] ?? 0),
          onchange: (e) => {
            state.skills[s.id] = Math.max(0, Number(e.target.value) || 0);
            update();
          },
        })));
    }
  }
  els.ship.replaceChildren(...parts);
}

// ---------------------------------------------------------------------------
// right side: results
// ---------------------------------------------------------------------------
function loadout() {
  return { shipId: state.shipId, modules: state.modules, skills: state.skills };
}

function renderResults() {
  if (!state.targets.length) {
    els.results.replaceChildren(h('div', { class: 'empty' },
      h('h2', {}, 'Orbital Fabricator'),
      h('p', { class: 'muted' }, 'Choose on the left what you want to make. You get the materials to mine or buy, every crafting step in order, and where to do it.'),
      h('p', { class: 'muted small' }, `${db.items.length} items · ${db.recipes.length} recipes in the database`)));
    return;
  }

  const effects = activeEffects(idx, loadout());
  const result = calculate(idx, { targets: state.targets, routes: state.routes, effects });

  els.results.replaceChildren(...[
    result.warnings.length ? h('div', { class: 'warnings' }, h('ul', {}, ...result.warnings.map((w) => h('li', {}, w)))) : null,
    renderObtain(result, effects),
    renderSteps(result),
    renderRoutes(result),
    renderSurplus(result),
  ].filter(Boolean));
}

function sourceLabel(item) {
  if (!item?.source) return 'No recipe yet';
  return item.source;
}

function renderObtain(result, effects) {
  const rows = [...result.obtain].sort((a, b) => {
    const ia = idx.items.get(a.itemId);
    const ib = idx.items.get(b.itemId);
    const rank = (i) => (i?.source === 'Mining' ? 0 : i?.source ? 1 : 2);
    return rank(ia) - rank(ib) || ia.name.localeCompare(ib.name);
  });
  // cargo trips only count what you mine and haul yourself
  let volume = 0;
  let volumeKnown = true;
  const mined = rows.filter((r) => idx.items.get(r.itemId)?.source === 'Mining');
  for (const r of mined) {
    const v = idx.items.get(r.itemId)?.volume;
    if (v == null) volumeKnown = false;
    else volume += v * r.qty;
  }

  const parts = [
    h('h2', {}, '1. Gather'),
    h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', { class: 'num' }, 'Amount'), h('th', {}, 'How'), h('th', {}, 'Where'), h('th', { class: 'num' }, 'Volume'))),
      h('tbody', {}, ...rows.map((r) => {
        const item = idx.items.get(r.itemId);
        return h('tr', {},
          h('td', {}, item.name),
          h('td', { class: 'num' }, fmt(r.qty)),
          h('td', {}, h('span', { class: `badge src-${(item.source ?? 'none').toLowerCase()}` }, sourceLabel(item))),
          h('td', { class: 'muted small' }, item.location ?? ''),
          h('td', { class: 'num muted' }, item.volume != null ? `${fmt(item.volume * r.qty)} m³` : '?'));
      }))),
  ];

  if (!mined.length) return h('section', { class: 'block' }, ...parts);
  const facts = [`To mine: ${fmt(volume)} m³${volumeKnown ? '' : ' (some volumes unknown)'}`];
  if (state.shipId == null) facts.push('select your ship to see the number of trips');
  else {
    const base = shipStat(idx, state.shipId, 'cargo_capacity');
    if (base != null) {
      const cargo = applyStat(effects, 'cargo_capacity', base);
      facts.push(`Cargo hold: ${fmt(cargo)} m³ → ${Math.max(1, Math.ceil(volume / cargo - 1e-9))} trip(s)`);
    }
  }
  parts.push(h('p', { class: 'muted small' }, facts.join(' · ')));
  return h('section', { class: 'block' }, ...parts);
}

function lineList(lines) {
  return lines.map((l, i) => [i ? ', ' : '', h('b', {}, fmt(l.qty)), ' ', itemName(l.itemId)]);
}

function shipModuleWarning(facility) {
  if (facility?.place !== 'Ship') return null;
  const module = db.modules.find((m) => m.name.toLowerCase() === facility.name.toLowerCase());
  if (!module) return null;
  const fitted = Object.values(state.modules).flat();
  if (state.shipId == null || fitted.includes(module.id)) return null;
  return h('p', { class: 'warn small' }, `Needs the module ${module.name} fitted on your ship.`);
}

function renderSteps(result) {
  if (!result.steps.length) return h('section', { class: 'block' }, h('h2', {}, '2. Craft'), h('p', { class: 'muted' }, 'Nothing to craft – everything is obtained directly.'));
  const totals = [];
  if (result.totals.credits) totals.push(`${fmt(result.totals.credits)} credits`);
  const time = fmtTime(result.totals.seconds);
  if (time) totals.push(time);

  return h('section', { class: 'block' },
    h('h2', {}, '2. Craft', totals.length ? h('span', { class: 'muted small' }, ` · total ${totals.join(' · ')}`) : null),
    h('ol', { class: 'steps' }, ...result.steps.map((s) => h('li', {},
      h('div', { class: 'step-head' },
        h('b', {}, s.facility?.name ?? '?'),
        h('span', { class: 'muted small' }, [s.facility?.place, s.facility?.locations].filter(Boolean).join(' · ')),
        h('span', { class: 'spacer' }),
        h('span', { class: 'runs' }, `${s.runs}× ${s.recipe.code}`)),
      h('div', { class: 'io' }, h('span', { class: 'io-in' }, 'In'), h('span', {}, ...lineList(s.ins))),
      h('div', { class: 'io' }, h('span', { class: 'io-out' }, 'Out'), h('span', {}, ...lineList(s.outs))),
      (s.credits || s.seconds != null)
        ? h('div', { class: 'muted small' }, [s.credits ? `${fmt(s.credits)} credits` : null, fmtTime(s.seconds)].filter(Boolean).join(' · '))
        : null,
      shipModuleWarning(s.facility)))));
}

function renderRoutes(result) {
  const items = [...result.chosen.keys()].filter((id) => (idx.producers.get(id) ?? []).length > 0);
  if (!items.length) return null;
  items.sort((a, b) => itemName(a).localeCompare(itemName(b)));
  return h('section', { class: 'block' },
    h('h2', {}, 'Routes'),
    h('p', { class: 'muted small' }, 'Choose how each item is made. Your choice is remembered.'),
    h('div', { class: 'routes' }, ...items.map((id) => {
      const item = idx.items.get(id);
      const current = result.chosen.get(id);
      const options = idx.producers.get(id).map((r) => {
        const fac = idx.facilities.get(r.facility_id);
        const out = r.outs.find((o) => o.item_id === id);
        const cost = r.cost_credits ? `, ${fmt(r.cost_credits)} cr` : '';
        return h('option', { value: String(r.id) }, `${r.code} · ${fac?.name ?? '?'} (${fmt(out?.amount)} per run${cost})`);
      });
      return h('label', { class: 'route-row' },
        h('span', {}, item.name),
        h('select', {
          value: current ? String(current.id) : 'obtain',
          onchange: (e) => {
            state.routes[id] = e.target.value === 'obtain' ? 'obtain' : Number(e.target.value);
            update();
          },
        }, ...options, h('option', { value: 'obtain' }, `Don't craft – ${item.source ? item.source.toLowerCase() : 'obtain'} it`)));
    })));
}

function renderSurplus(result) {
  if (!result.surplus.length) return null;
  return h('section', { class: 'block' },
    h('h2', {}, 'Left over'),
    h('p', { class: 'muted small' }, 'By-products and rounding (recipes only run in whole runs).'),
    h('p', {}, ...lineList([...result.surplus].sort((a, b) => itemName(a.itemId).localeCompare(itemName(b.itemId))))));
}

// ---------------------------------------------------------------------------
// start
// ---------------------------------------------------------------------------
async function start() {
  try {
    await load();
  } catch (e) {
    root.replaceChildren(h('p', { class: 'error center' }, `Could not load data: ${e.message ?? e}`));
    return;
  }
  idx = buildIndex(db);
  restore();
  els.targets = h('section', { class: 'panel' });
  els.ship = h('section', { class: 'panel' });
  els.results = h('div', { class: 'results' });
  root.replaceChildren(
    h('datalist', { id: 'dl-items' }, ...[...db.items].sort((a, b) => a.name.localeCompare(b.name)).map((i) => h('option', { value: i.name }))),
    h('aside', { class: 'side' }, els.targets, els.ship),
    els.results,
  );
  renderTargets();
  renderShip();
  renderResults();
}

start();
