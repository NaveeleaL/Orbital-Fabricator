import { h } from '../dom.js';
import { db, load } from '../data.js';
import { t, tName, locale, onLangChange, languageSelect, translatePage } from '../i18n.js';
import { buildIndex, activeEffects, applyStat, shipStat, calculate } from './engine.js';

const STORE_KEY = 'orbital-fabricator:calc:v1';
const root = document.getElementById('calc');
let idx;
let state = { targets: [], routes: {}, shipId: null, modules: {}, skills: {} };
const els = {};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const fmt = (n) => (n == null ? '?' : Number(n.toFixed(2)).toLocaleString(locale(), { maximumFractionDigits: 2 }));
const itemName = (id) => (idx.items.has(id) ? tName(idx.items.get(id)) : `#${id}`);
const byName = (a, b) => tName(a).localeCompare(tName(b), locale());
// recipes: the recipe ID is the English name, name_de the German one
const recipeName = (r) => (r ? tName({ name: r.code, name_de: r.name_de }) : '?');
const recipeByCode = (code) => [...idx.recipes.values()].find((r) => r.code === code);
const lookupName = (table, value) => tName(db[table].find((r) => r.name === value) ?? { name: value });

// items can be searched by their English and their translated name
function findItem(text) {
  const s = String(text).trim().toLowerCase();
  if (!s) return null;
  return db.items.find((i) => tName(i).toLowerCase() === s)
    ?? db.items.find((i) => i.name.toLowerCase() === s || String(i.name_de ?? '').trim().toLowerCase() === s)
    ?? null;
}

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
  state.targets = state.targets.filter((x) => idx.items.has(x.itemId));
  if (state.shipId != null && !db.ships.some((s) => s.id === state.shipId)) state.shipId = null;
}

function update() {
  save();
  renderResults();
}

// ---------------------------------------------------------------------------
// left side: what to build, ship
// ---------------------------------------------------------------------------
function renderDatalist() {
  els.datalist.replaceChildren(...[...db.items].sort(byName).map((i) => h('option', { value: tName(i) })));
}

function renderTargets() {
  const input = h('input', { type: 'text', list: 'dl-items', placeholder: t('targets.placeholder'), class: 'ref' });
  const qty = h('input', { type: 'text', inputmode: 'numeric', value: '1', class: 'num qty' });
  const msg = h('p', { class: 'error small' });
  const addTarget = (e) => {
    e.preventDefault();
    msg.textContent = '';
    const item = findItem(input.value);
    const n = Number(String(qty.value).replace(',', '.'));
    if (!item) {
      msg.textContent = input.value.trim() ? t('targets.unknownItem', { name: input.value.trim() }) : t('targets.chooseItem');
      return;
    }
    if (!(n > 0)) {
      msg.textContent = t('targets.badAmount');
      return;
    }
    const existing = state.targets.find((x) => x.itemId === item.id);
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
    h('h2', {}, t('targets.title')),
    h('form', { class: 'add-row', onsubmit: addTarget }, input, qty, h('button', { type: 'submit', class: 'primary' }, t('targets.add'))),
    msg,
    els.targetList,
  );
  renderTargetList();
}

function renderTargetList() {
  if (!state.targets.length) {
    els.targetList.replaceChildren(h('p', { class: 'muted small' }, t('targets.none')));
    return;
  }
  els.targetList.replaceChildren(...state.targets.map((x) => h('div', { class: 'target-row' },
    h('span', { class: 'grow' }, itemName(x.itemId)),
    h('input', {
      type: 'text',
      inputmode: 'numeric',
      class: 'num qty',
      value: String(x.qty),
      onchange: (e) => {
        const n = Number(String(e.target.value).replace(',', '.'));
        if (n > 0) x.qty = n;
        e.target.value = String(x.qty);
        update();
      },
    }),
    h('button', {
      class: 'ghost small',
      title: t('targets.remove'),
      onclick: () => {
        state.targets = state.targets.filter((y) => y !== x);
        renderTargetList();
        update();
      },
    }, '✕'))));
}

function moduleOptions(slotType) {
  return db.modules.filter((m) => m.slot_type === slotType).sort(byName);
}

function renderShip() {
  const ships = [...db.ships].sort(byName);
  const shipSelect = h('select', {
    value: state.shipId != null ? String(state.shipId) : '',
    onchange: (e) => {
      state.shipId = e.target.value ? Number(e.target.value) : null;
      state.modules = {};
      renderShip();
      update();
    },
  }, h('option', { value: '' }, t('ship.none')), ...ships.map((s) => h('option', { value: String(s.id) }, tName(s))));

  const parts = [h('h2', {}, t('ship.title')), shipSelect];

  if (state.shipId != null) {
    const cargo = shipStat(idx, state.shipId, 'cargo_capacity');
    if (cargo != null) parts.push(h('p', { class: 'muted small' }, t('ship.baseCargo', { value: fmt(cargo) })));
    const slotSort = (type) => db.slot_types.find((x) => x.name === type)?.sort ?? 99;
    const slots = db.ship_slots
      .filter((s) => s.ship_id === state.shipId && s.count > 0)
      .sort((a, b) => slotSort(a.slot_type) - slotSort(b.slot_type));
    for (const slot of slots) {
      const fitted = (state.modules[slot.slot_type] ??= []);
      fitted.length = slot.count;
      const options = moduleOptions(slot.slot_type);
      parts.push(h('div', { class: 'slot-group' },
        h('h3', {}, t('ship.slots', { slot: lookupName('slot_types', slot.slot_type), n: slot.count })),
        ...Array.from({ length: slot.count }, (_, i) => h('select', {
          value: fitted[i] != null ? String(fitted[i]) : '',
          onchange: (e) => {
            fitted[i] = e.target.value ? Number(e.target.value) : null;
            update();
          },
        }, h('option', { value: '' }, t('ship.emptySlot')), ...options.map((m) => h('option', { value: String(m.id) }, tName(m)))))));
    }
    parts.push(h('p', { class: 'muted small' }, t('ship.effectsNote')));
  }

  if (db.skills.length) {
    parts.push(h('h2', {}, t('skills.title')));
    for (const s of [...db.skills].sort(byName)) {
      parts.push(h('label', { class: 'skill-row' },
        h('span', { class: 'grow' }, tName(s)),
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

function warningText({ key, params }) {
  return t(key, { ...params, recipe: params.recipe != null ? (recipeByCode(params.recipe) ? recipeName(recipeByCode(params.recipe)) : params.recipe) : undefined, item: params.itemId != null ? itemName(params.itemId) : undefined, chance: params.chance != null ? fmt(params.chance) : undefined });
}

function renderResults() {
  if (!state.targets.length) {
    els.results.replaceChildren(h('div', { class: 'empty' },
      h('h2', {}, 'Orbital Fabricator'),
      h('p', { class: 'muted' }, t('intro.text')),
      h('p', { class: 'muted small' }, t('intro.stats', { items: db.items.length, recipes: db.recipes.length }))));
    return;
  }

  const effects = activeEffects(idx, loadout());
  const result = calculate(idx, { targets: state.targets, routes: state.routes, effects });

  els.results.replaceChildren(...[
    result.warnings.length ? h('div', { class: 'warnings' }, h('ul', {}, ...result.warnings.map((w) => h('li', {}, warningText(w))))) : null,
    renderObtain(result, effects),
    renderSteps(result),
    renderRoutes(result),
    renderSurplus(result),
  ].filter(Boolean));
}

function sourceLabel(item) {
  if (!item?.source) return t('source.none');
  return lookupName('item_sources', item.source);
}

function renderObtain(result, effects) {
  const rows = [...result.obtain].sort((a, b) => {
    const ia = idx.items.get(a.itemId);
    const ib = idx.items.get(b.itemId);
    const rank = (i) => (i?.source === 'Mining' ? 0 : i?.source ? 1 : 2);
    return rank(ia) - rank(ib) || byName(ia, ib);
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
    h('h2', {}, t('gather.title')),
    h('table', { class: 'data' },
      h('thead', {}, h('tr', {},
        h('th', {}, t('col.item')), h('th', { class: 'num' }, t('col.amount')), h('th', {}, t('col.how')),
        h('th', {}, t('col.where')), h('th', { class: 'num' }, t('col.volume')))),
      h('tbody', {}, ...rows.map((r) => {
        const item = idx.items.get(r.itemId);
        return h('tr', {},
          h('td', {}, tName(item)),
          h('td', { class: 'num' }, fmt(r.qty)),
          h('td', {}, h('span', { class: `badge src-${(item.source ?? 'none').toLowerCase()}` }, sourceLabel(item))),
          h('td', { class: 'muted small' }, tName({ name: item.location ?? '', name_de: item.location_de })),
          h('td', { class: 'num muted' }, item.volume != null ? `${fmt(item.volume * r.qty)} m³` : '?'));
      }))),
  ];

  if (!mined.length) return h('section', { class: 'block' }, ...parts);
  const facts = [[t('gather.toMine', { volume: fmt(volume) }), volumeKnown ? '' : ` ${t('gather.someUnknown')}`].join('')];
  if (state.shipId == null) facts.push(t('gather.selectShip'));
  else {
    const base = shipStat(idx, state.shipId, 'cargo_capacity');
    if (base != null) {
      const cargo = applyStat(effects, 'cargo_capacity', base);
      facts.push(t('gather.trips', { cargo: fmt(cargo), n: Math.max(1, Math.ceil(volume / cargo - 1e-9)) }));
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
  return h('p', { class: 'warn small' }, t('craft.needsModule', { module: tName(module) }));
}

function renderSteps(result) {
  if (!result.steps.length) return h('section', { class: 'block' }, h('h2', {}, t('craft.title')), h('p', { class: 'muted' }, t('craft.nothing')));
  const totals = [];
  if (result.totals.credits) totals.push(t('craft.credits', { value: fmt(result.totals.credits) }));
  const time = fmtTime(result.totals.seconds);
  if (time) totals.push(time);

  return h('section', { class: 'block' },
    h('h2', {}, t('craft.title'), totals.length ? h('span', { class: 'muted small' }, ` · ${t('craft.total')} ${totals.join(' · ')}`) : null),
    h('ol', { class: 'steps' }, ...result.steps.map((s) => h('li', {},
      h('div', { class: 'step-head' },
        h('b', {}, s.facility ? tName(s.facility) : '?'),
        h('span', { class: 'muted small' }, [s.facility?.place && lookupName('facility_places', s.facility.place), s.facility?.locations !== s.facility?.place && s.facility?.locations].filter(Boolean).join(' · ')),
        h('span', { class: 'spacer' }),
        h('span', { class: 'runs' }, `${s.runs}× ${recipeName(s.recipe)}`)),
      h('div', { class: 'io' }, h('span', { class: 'io-in' }, t('craft.in')), h('span', {}, ...lineList(s.ins))),
      h('div', { class: 'io' }, h('span', { class: 'io-out' }, t('craft.out')), h('span', {}, ...lineList(s.outs))),
      (s.credits || s.seconds != null)
        ? h('div', { class: 'muted small' }, [s.credits ? t('craft.credits', { value: fmt(s.credits) }) : null, fmtTime(s.seconds)].filter(Boolean).join(' · '))
        : null,
      shipModuleWarning(s.facility)))));
}

function renderRoutes(result) {
  const items = [...result.chosen.keys()].filter((id) => (idx.producers.get(id) ?? []).length > 0);
  if (!items.length) return null;
  items.sort((a, b) => itemName(a).localeCompare(itemName(b), locale()));
  return h('section', { class: 'block' },
    h('h2', {}, t('routes.title')),
    h('p', { class: 'muted small' }, t('routes.help')),
    h('div', { class: 'routes' }, ...items.map((id) => {
      const item = idx.items.get(id);
      const current = result.chosen.get(id);
      const options = idx.producers.get(id).map((r) => {
        const fac = idx.facilities.get(r.facility_id);
        const out = r.outs.find((o) => o.item_id === id);
        const cost = r.cost_credits ? `, ${fmt(r.cost_credits)} cr` : '';
        return h('option', { value: String(r.id) }, `${recipeName(r)} · ${fac ? tName(fac) : '?'} (${t('routes.perRun', { amount: fmt(out?.amount) })}${cost})`);
      });
      return h('label', { class: 'route-row' },
        h('span', {}, tName(item)),
        h('select', {
          value: current ? String(current.id) : 'obtain',
          onchange: (e) => {
            state.routes[id] = e.target.value === 'obtain' ? 'obtain' : Number(e.target.value);
            update();
          },
        }, ...options, h('option', { value: 'obtain' },
          item.source ? t('routes.obtain', { source: lookupName('item_sources', item.source) }) : t('routes.obtainPlain'))));
    })));
}

function renderSurplus(result) {
  if (!result.surplus.length) return null;
  return h('section', { class: 'block' },
    h('h2', {}, t('surplus.title')),
    h('p', { class: 'muted small' }, t('surplus.help')),
    h('p', {}, ...lineList([...result.surplus].sort((a, b) => itemName(a.itemId).localeCompare(itemName(b.itemId), locale())))));
}

// ---------------------------------------------------------------------------
// start
// ---------------------------------------------------------------------------
function renderAll() {
  renderDatalist();
  renderTargets();
  renderShip();
  renderResults();
}

async function start() {
  document.getElementById('lang')?.replaceChildren(languageSelect());
  translatePage();
  try {
    await load();
  } catch (e) {
    root.replaceChildren(h('p', { class: 'error center' }, t('page.loadError', { error: e.message ?? e })));
    return;
  }
  idx = buildIndex(db);
  restore();
  els.datalist = h('datalist', { id: 'dl-items' });
  els.targets = h('section', { class: 'panel' });
  els.ship = h('section', { class: 'panel' });
  els.results = h('div', { class: 'results' });
  root.replaceChildren(els.datalist, h('aside', { class: 'side' }, els.targets, els.ship), els.results);
  renderAll();
  onLangChange(renderAll);
}

start();
