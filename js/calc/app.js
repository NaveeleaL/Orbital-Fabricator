import { h, toast } from '../dom.js';
import { db, load } from '../data.js';
import { currentUser, onUser, loginWithDiscord } from '../account.js';
import { startAccountUi } from '../account-ui.js';
import { t, tName, locale, onLangChange, languageSelect, translatePage } from '../i18n.js';
import { buildIndex, activeEffects, applyStat, shipStat, calculate } from './engine.js';
import {
  state, ctx, app, STORE_KEY, fmt, itemName, byName, lookupName, locationOf, findItem, icon, chip, copy, dialog, newId, slotSelects,
} from './shared.js';
import {
  storages, knownKeys, combinedStock, allocate, takeFromStock, putIntoStock, storageName, renderStockSummary, renderStockTab,
} from './stock.js';
import { renderShipsTab, activeShip, useShip, saveCalcShip } from './ships.js';
import { renderFitterTab } from './fitter.js';
import { renderPublicTab, initPublic, setPublicOpen, publicOpen } from './public.js';
import { scheduleSync, setSyncStatus, userChanged } from './sync.js';

const root = document.getElementById('calc');
let idx;
const els = {};
let view = 'calc';

// recipes: the recipe ID is the English name, name_de the German one
const recipeName = (r) => (r ? tName({ name: r.code, name_de: r.name_de }) : '?');
const recipeByCode = (code) => [...idx.recipes.values()].find((r) => r.code === code);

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
  scheduleSync();
}

const num = (x) => Number(x);
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

// drop references to things that no longer exist
function cleanState() {
  state.targets = (state.targets ?? []).filter((x) => idx.items.has(x.itemId));
  if (state.shipId != null && !db.ships.some((s) => s.id === state.shipId)) state.shipId = null;
  state.storages = (state.storages ?? []).filter((s) => s?.id && s.name)
    .map((s) => ({ id: s.id, kind: s.kind === 'ship' ? 'ship' : 'station', name: String(s.name).slice(0, 80), note: String(s.note ?? '').slice(0, 500) }));
  state.ships = (state.ships ?? []).filter((s) => s?.id && s.name).map((s) => ({
    id: s.id,
    shipId: db.ships.some((x) => x.id === s.shipId) ? s.shipId : null,
    name: String(s.name).slice(0, 80),
    note: String(s.note ?? '').slice(0, 500),
    modules: isObj(s.modules) ? s.modules : {},
    off: isObj(s.off) ? s.off : {},
    asStorage: s.asStorage !== false,
  }));
  if (!state.ships.some((s) => s.id === state.fitterId)) state.fitterId = state.ships[0]?.id ?? null;
  const keys = knownKeys();
  const stock = {};
  for (const [key, items] of Object.entries(isObj(state.stock) ? state.stock : {})) {
    if (!keys.has(key) || !isObj(items)) continue;
    const box = Object.fromEntries(Object.entries(items).map(([id, q]) => [num(id), num(q)]).filter(([id, q]) => idx.items.has(id) && q > 0));
    if (Object.keys(box).length) stock[key] = box;
  }
  state.stock = stock;
  state.stockOff = Object.fromEntries(Object.keys(isObj(state.stockOff) ? state.stockOff : {}).filter((k) => keys.has(k)).map((k) => [k, true]));
}

function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s) Object.assign(state, s);
  } catch {
    /* ignore broken storage */
  }
  // first stock version (never released): one amount per item, no storages
  const flat = Object.entries(isObj(state.stock) ? state.stock : {}).filter(([, v]) => !isObj(v));
  if (flat.length) {
    const id = newId();
    state.storages = [...(state.storages ?? []), { id, kind: 'station', name: t('stock.oldName'), note: '' }];
    state.stock = { [`own:${id}`]: Object.fromEntries(flat) };
  }
  readSharedPlan();
  cleanState();
}

function update() {
  save();
  renderTabs();
  if (view === 'calc') {
    renderStockSummary(els.stock);
    renderShip();
    renderResults();
  }
}

// ---------------------------------------------------------------------------
// share link: #plan=<targets>;<routes>;<preference>
//   targets  12x10,15x2     (item id x amount)
//   routes   3-7,9-o        (item id - recipe id, o = obtain)
// ---------------------------------------------------------------------------
function planLink() {
  const targets = state.targets.map((x) => `${x.itemId}x${x.qty}`).join(',');
  const routes = Object.entries(state.routes).map(([i, r]) => `${i}-${r === 'obtain' ? 'o' : r}`).join(',');
  const url = new URL(location.href);
  url.hash = `plan=${targets};${routes};${state.prefer}`;
  return url.toString();
}

function readSharedPlan() {
  const m = location.hash.match(/^#plan=([^;]*);?([^;]*);?(\w*)/);
  if (!m) return;
  const targets = m[1].split(',').map((p) => p.split('x').map(Number)).filter(([id, q]) => id > 0 && q > 0);
  if (!targets.length) return;
  state.targets = targets.map(([itemId, qty]) => ({ itemId, qty }));
  state.routes = Object.fromEntries(m[2].split(',').filter(Boolean).map((p) => {
    const [i, r] = p.split('-');
    return [Number(i), r === 'o' ? 'obtain' : Number(r)];
  }).filter(([i, r]) => i > 0 && (r === 'obtain' || r > 0)));
  if (['auto', 'ship', 'station'].includes(m[3])) state.prefer = m[3];
  history.replaceState(null, '', location.pathname + location.search);
  setTimeout(() => toast(t('share.loaded')), 300);
}

// ---------------------------------------------------------------------------
// left side: what to build, ship, preference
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
    icon(idx.items.get(x.itemId), 's'),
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

// ---------------------------------------------------------------------------
// ship in the calculator: pick a saved ship or set one up here
// ---------------------------------------------------------------------------
function renderShip() {
  const ships = [...db.ships].sort(byName);
  const saved = activeShip();
  const parts = [h('h2', {}, t('ship.title'))];

  if (state.ships.length) {
    parts.push(h('label', { class: 'field' },
      h('span', { class: 'muted small' }, t('ship.saved')),
      h('select', {
        value: saved ? saved.id : '',
        onchange: (e) => {
          const ship = state.ships.find((s) => s.id === e.target.value);
          if (ship) useShip(ship);
        },
      }, h('option', { value: '' }, t('ship.custom')), ...state.ships.map((s) => h('option', { value: s.id }, s.name)))));
  }

  const shipSelect = h('select', {
    value: state.shipId != null ? String(state.shipId) : '',
    onchange: (e) => {
      state.shipId = e.target.value ? Number(e.target.value) : null;
      state.modules = {};
      update();
    },
  }, h('option', { value: '' }, t('ship.none')), ...ships.map((s) => h('option', { value: String(s.id) }, tName(s))));

  const ship = db.ships.find((s) => s.id === state.shipId);
  parts.push(h('div', { class: 'ship-pick' }, ship ? icon(ship, 'm') : null, shipSelect));

  if (state.shipId != null) {
    const cargo = shipStat(idx, state.shipId, 'cargo_capacity');
    if (cargo != null) parts.push(h('p', { class: 'muted small' }, t('ship.baseCargo', { value: fmt(cargo) })));
    parts.push(...slotSelects(state.shipId, state.modules, update));
    parts.push(h('p', { class: 'muted small' }, t('ship.effectsNote')));
    if (!saved) {
      parts.push(h('button', {
        type: 'button',
        class: 'small save-ship',
        onclick: () => {
          const s = saveCalcShip();
          if (s) toast(t('ship.savedAs', { name: s.name }));
        },
      }, t('ship.save')));
    }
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

function renderPrefer() {
  const options = ['auto', 'ship', 'station'];
  els.prefer.replaceChildren(
    h('h2', {}, t('prefer.title')),
    h('div', { class: 'segmented', role: 'radiogroup' }, ...options.map((o) => h('button', {
      type: 'button',
      role: 'radio',
      'aria-checked': String(state.prefer === o),
      class: state.prefer === o ? 'on' : null,
      onclick: () => {
        state.prefer = o;
        renderPrefer();
        update();
      },
    }, t(`prefer.${o}`)))),
    h('p', { class: 'muted small' }, t('prefer.help')));
}

// ---------------------------------------------------------------------------
// right side: results
// ---------------------------------------------------------------------------
function loadout() {
  return { shipId: state.shipId, modules: state.modules, skills: state.skills };
}

function warningText({ key, params }) {
  const recipe = params.recipe != null ? recipeByCode(params.recipe) : null;
  return t(key, {
    ...params,
    recipe: recipe ? recipeName(recipe) : params.recipe,
    item: params.itemId != null ? itemName(params.itemId) : undefined,
    chance: params.chance != null ? fmt(params.chance) : undefined,
  });
}

// what has to be mined (or looted) and carried home, and how many flights that is
function haulFacts(result, effects, source = 'Mining') {
  let volume = 0;
  let known = true;
  for (const o of result.obtain) {
    const item = idx.items.get(o.itemId);
    if (item?.source !== source) continue;
    if (item.volume == null) known = false;
    else volume += item.volume * o.qty;
  }
  const base = state.shipId != null ? shipStat(idx, state.shipId, 'cargo_capacity') : null;
  const cargo = base != null ? applyStat(effects, 'cargo_capacity', base) : null;
  return { volume, known, cargo, trips: cargo ? Math.max(1, Math.ceil(volume / cargo - 1e-9)) : null };
}

// progress belongs to one plan; a different plan starts from zero
const planKey = (result) => result.steps.map((s) => `${s.recipe.id}x${s.runs}`).join(',');

function renderResults() {
  if (!state.targets.length) {
    els.results.replaceChildren(h('div', { class: 'empty card-plain' },
      h('div', { class: 'empty-mark' }, '⚙'),
      h('h2', {}, 'Orbital Fabricator'),
      h('p', { class: 'muted' }, t('intro.text')),
      h('p', { class: 'intro-nologin' }, t('intro.noLogin')),
      h('p', { class: 'muted small' }, t('intro.stats', { items: db.items.length, recipes: db.recipes.length }))));
    return;
  }

  const effects = activeEffects(idx, loadout());
  const result = calculate(idx, { targets: state.targets, routes: state.routes, effects, prefer: state.prefer, stock: combinedStock() });
  const key = planKey(result);
  if (state.done.plan !== key) state.done = { plan: key, steps: [] };
  const mining = haulFacts(result, effects, 'Mining');
  mining.loot = haulFacts(result, effects, 'Loot');

  els.results.replaceChildren(...[
    renderSummary(result, mining),
    result.warnings.length ? h('div', { class: 'warnings' }, h('ul', {}, ...result.warnings.map((w) => h('li', {}, warningText(w))))) : null,
    renderGather(result, mining),
    renderRun(result),
    renderSurplus(result),
    renderRoutes(result),
  ].filter(Boolean));
}

function kpi(label, value, sub = null) {
  return h('div', { class: 'kpi' }, h('span', { class: 'kpi-label' }, label), h('span', { class: 'kpi-value' }, value), sub ? h('span', { class: 'kpi-sub' }, sub) : null);
}

function renderSummary(result, mining) {
  const doneCount = result.steps.filter((s) => state.done.steps.includes(s.recipe.id)).length;
  const total = result.steps.length;
  const time = fmtTime(result.totals.seconds);
  return h('section', { class: 'summary' },
    h('div', { class: 'summary-targets' }, ...state.targets.map((x) => h('div', { class: 'summary-target' },
      icon(idx.items.get(x.itemId), 'l'),
      h('div', {}, h('div', { class: 'summary-qty' }, `${fmt(x.qty)}×`), h('div', { class: 'summary-name' }, itemName(x.itemId)))))),
    h('div', { class: 'kpis' },
      mining.volume > 0
        ? kpi(t('kpi.mine'), `${fmt(mining.volume)} m³`, mining.trips ? t('kpi.trips', { n: mining.trips }) : t('kpi.noShip'))
        : null,
      kpi(t('kpi.steps'), String(total), t('kpi.stops', { n: result.stops.length })),
      kpi(t('kpi.credits'), fmt(result.totals.credits)),
      time ? kpi(t('kpi.time'), time) : null),
    total
      ? h('div', { class: 'progress' },
        h('div', { class: 'progress-bar' }, h('span', { style: `width:${(doneCount / total) * 100}%` })),
        h('span', { class: 'muted small' }, t('progress', { done: doneCount, total })),
        doneCount ? h('button', { class: 'ghost small', onclick: () => { state.done.steps = []; update(); } }, t('progress.reset')) : null)
      : null,
    h('div', { class: 'summary-actions' },
      h('button', { class: 'small', onclick: () => copy(planLink(), t('share.linkDone')) }, '🔗 ', t('share.link')),
      h('button', { class: 'small', onclick: () => copy(planText(result, mining), t('share.listDone')) }, '📋 ', t('share.list')),
      h('span', { class: 'spacer' }),
      h('button', { class: 'small primary', onclick: () => finishPlan(result) }, '✓ ', t('finish.button'))));
}

// ---------------------------------------------------------------------------
// plan done: take the used stock out of the storages, put the results in
// ---------------------------------------------------------------------------
function finishPlan(result) {
  const take = allocate(result.fromStock);
  const all = storages();
  const target = all.find((s) => s.key === state.lastTarget) ?? all.find((s) => s.group !== 'loc') ?? all[0];
  const putIn = h('input', { type: 'checkbox', checked: !!all.length });
  const putSurplus = h('input', { type: 'checkbox', checked: !!all.length && result.surplus.length > 0 });
  const where = h('select', { value: target?.key ?? '' }, ...all.map((s) => h('option', { value: s.key }, s.name)));
  const clear = h('input', { type: 'checkbox', checked: true });
  const lines = (list) => h('ul', { class: 'finish-list' }, ...list.map((l) => h('li', {}, chip(l.itemId, l.qty), l.key ? h('span', { class: 'muted small' }, ` ${storageName(l.key)}`) : null)));

  const dlg = dialog(h('form', {
    method: 'dialog',
    class: 'dialog-form finish',
    onsubmit: (e) => {
      if (e.submitter?.value !== 'apply') return;
      takeFromStock(take);
      let added = 0;
      if (where.value && (putIn.checked || putSurplus.checked)) {
        state.lastTarget = where.value;
        if (putIn.checked) for (const x of state.targets) putIntoStock(where.value, x.itemId, x.qty);
        if (putSurplus.checked) for (const x of result.surplus) putIntoStock(where.value, x.itemId, x.qty);
        added = (putIn.checked ? state.targets.length : 0) + (putSurplus.checked ? result.surplus.length : 0);
      }
      if (clear.checked) {
        state.targets = [];
        state.done = { plan: '', steps: [] };
      }
      save();
      renderAll();
      toast(t('finish.done', { taken: take.length, added }));
    },
  },
  h('h2', {}, t('finish.title')),
  h('p', { class: 'muted small' }, t('finish.help')),
  take.length
    ? [h('h3', {}, t('finish.take')), lines(take)]
    : h('p', { class: 'muted small' }, t('finish.nothingTaken')),
  all.length
    ? [
      h('label', { class: 'check-row' }, putIn, t('finish.putTargets')),
      lines(state.targets.map((x) => ({ itemId: x.itemId, qty: x.qty }))),
      result.surplus.length ? h('label', { class: 'check-row' }, putSurplus, t('finish.putSurplus', { n: result.surplus.length })) : null,
      h('label', { class: 'field' }, h('span', { class: 'muted small' }, t('finish.where')), where),
    ]
    : h('p', { class: 'muted small' }, t('finish.noStorage')),
  h('label', { class: 'check-row' }, clear, t('finish.clear')),
  h('div', { class: 'dialog-actions' },
    h('span', { class: 'spacer' }),
    h('button', { type: 'submit', value: 'cancel', formnovalidate: true }, t('account.cancel')),
    h('button', { type: 'submit', value: 'apply', class: 'primary' }, t('finish.apply')))));
  dlg.querySelector('button.primary')?.focus();
}

function sourceLabel(item) {
  if (!item?.source) return t('source.none');
  return lookupName('item_sources', item.source);
}

const SOURCE_ORDER = ['Mining', 'Salvage', 'Loot', 'Buy'];
const GATHERED_SOURCES = ['Mining', 'Salvage', 'Loot'];

function renderGather(result, mining) {
  const groups = new Map();
  for (const o of result.obtain) {
    const src = idx.items.get(o.itemId)?.source ?? '';
    if (!groups.has(src)) groups.set(src, []);
    groups.get(src).push(o);
  }
  const rank = (s) => (SOURCE_ORDER.includes(s) ? SOURCE_ORDER.indexOf(s) : s ? 50 : 99);
  const sorted = [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
  const cards = sorted.map(([src, rows]) => {
      const first = idx.items.get(rows[0].itemId);
      const haul = src === 'Mining' ? mining : src === 'Loot' ? mining.loot : null;
      const foot = haul && (haul.volume > 0 || !haul.known)
        ? [t(src === 'Loot' ? 'gather.toLoot' : 'gather.toMine', { volume: fmt(haul.volume) }), haul.known ? null : t('gather.someUnknown'),
          haul.trips ? t('gather.trips', { cargo: fmt(haul.cargo), n: haul.trips }) : t('gather.selectShip')].filter(Boolean).join(' · ')
        : null;
      return h('div', { class: `gather-group src-${(src || 'none').toLowerCase()}` },
        h('h3', {}, sourceLabel(first)),
        h('ul', {}, ...rows.sort((a, b) => byName(idx.items.get(a.itemId), idx.items.get(b.itemId))).map((r) => {
          const item = idx.items.get(r.itemId);
          return h('li', {},
            icon(item, 'm'),
            h('div', { class: 'grow' },
              h('div', {}, h('b', {}, fmt(r.qty)), ' ', tName(item)),
              h('div', { class: 'muted small' }, [locationOf(item), item.volume != null ? `${fmt(item.volume * r.qty)} m³` : null].filter(Boolean).join(' · '))));
        })),
        foot ? h('p', { class: 'muted small' }, foot) : null);
  });
  // the materials come right after what is mined, salvaged and looted
  cards.splice(sorted.filter(([src]) => GATHERED_SOURCES.includes(src)).length, 0, renderMaterials(result));

  return h('section', { class: 'block' },
    h('h2', {}, t('gather.title')),
    h('div', { class: 'gather' }, renderFromStock(result), ...cards));
}

// what the gathered raw items turn into (e.g. ore in the smelter): what the
// plan needs of it, and what is left over to process further right away
function renderMaterials(result) {
  const needed = result.materials.filter((m) => m.need > 0).sort((a, b) => byName(idx.items.get(a.itemId), idx.items.get(b.itemId)));
  const left = result.materials.filter((m) => m.left > 0).sort((a, b) => byName(idx.items.get(a.itemId), idx.items.get(b.itemId)));
  if (!needed.length && !left.length) return null;
  return h('div', { class: 'gather-group src-material' },
    h('h3', {}, t('materials.title')),
    needed.length
      ? h('ul', {}, ...needed.map((m) => {
        const item = idx.items.get(m.itemId);
        return h('li', {},
          icon(item, 'm'),
          h('div', { class: 'grow' },
            h('div', {}, h('b', {}, fmt(m.need)), ' ', tName(item)),
            h('div', { class: 'muted small' }, materialOrigin(m))));
      }))
      : null,
    left.length
      ? [h('p', { class: 'small' }, t('materials.left')), h('div', { class: 'chips' }, ...left.map((m) => chip(m.itemId, m.left)))]
      : null);
}

// "from Silicate Rock · Onboard Smelter I"
function materialOrigin(m) {
  const places = [...new Set(m.steps.map((s) => (s.facility ? tName(s.facility) : null)).filter(Boolean))];
  return [t('materials.from', { raw: m.rawIds.map(itemName).join(', ') }), ...places].join(' · ');
}

// what the plan takes from the player's stock
function renderFromStock(result) {
  if (!result.fromStock.length) return null;
  const where = allocate(result.fromStock);
  const total = combinedStock();
  return h('div', { class: 'gather-group src-stock' },
    h('h3', {}, t('stock.fromStock')),
    h('ul', {}, ...[...result.fromStock].sort((a, b) => byName(idx.items.get(a.itemId), idx.items.get(b.itemId))).map((r) => {
      const item = idx.items.get(r.itemId);
      const places = where.filter((w) => w.itemId === r.itemId)
        .map((w) => `${storageName(w.key)}: ${fmt(w.qty)}`);
      return h('li', {},
        icon(item, 'm'),
        h('div', { class: 'grow' },
          h('div', {}, h('b', {}, fmt(r.qty)), ' ', tName(item)),
          h('div', { class: 'muted small' }, [t('stock.ofHave', { have: fmt(total[r.itemId] ?? 0) }), ...places].join(' · '))));
    })),
    h('p', { class: 'muted small' }, t('stock.fromStockHelp')));
}

function shipModuleWarning(facility) {
  if (facility?.place !== 'Ship') return null;
  const module = db.modules.find((m) => m.name.toLowerCase() === facility.name.toLowerCase());
  if (!module) return null;
  const fitted = Object.values(state.modules).flat();
  if (state.shipId == null || fitted.includes(module.id)) return null;
  return h('p', { class: 'warn small' }, t('craft.needsModule', { module: tName(module) }));
}

function stopPlace(facility) {
  if (!facility) return '';
  if (facility.place === 'Ship') return t('stop.ship');
  return [lookupName('facility_places', facility.place), facility.locations !== facility.place && facility.locations].filter(Boolean).join(' · ');
}

function renderRun(result) {
  if (!result.steps.length) return h('section', { class: 'block' }, h('h2', {}, t('craft.title')), h('p', { class: 'muted' }, t('craft.nothing')));
  let n = 0;
  return h('section', { class: 'block' },
    h('h2', {}, t('craft.title')),
    h('p', { class: 'muted small' }, t('craft.help')),
    h('ol', { class: 'run' }, ...result.stops.map((stop, si) => h('li', { class: `stop${stop.facility?.place === 'Ship' ? ' stop-ship' : ''}` },
      h('div', { class: 'stop-head' },
        h('span', { class: 'stop-no' }, String(si + 1)),
        h('div', { class: 'grow' },
          h('div', { class: 'stop-name' }, stop.facility ? tName(stop.facility) : '?'),
          h('div', { class: 'muted small' }, stopPlace(stop.facility)))),
      shipModuleWarning(stop.facility),
      ...stop.steps.map((s) => {
        n += 1;
        const done = state.done.steps.includes(s.recipe.id);
        const main = s.outs.find((o) => s.forItems.includes(o.itemId)) ?? s.outs[0];
        return h('div', { class: `step${done ? ' done' : ''}` },
          h('label', { class: 'step-check', title: t('step.done') },
            h('input', {
              type: 'checkbox',
              checked: done,
              onchange: (e) => {
                state.done.steps = e.target.checked ? [...state.done.steps, s.recipe.id] : state.done.steps.filter((x) => x !== s.recipe.id);
                update();
              },
            }),
            h('span', { class: 'step-no' }, String(n))),
          main ? icon(idx.items.get(main.itemId), 'm') : null,
          h('div', { class: 'step-body' },
            h('div', { class: 'step-title' }, h('b', {}, `${s.runs}×`), ' ', recipeName(s.recipe),
              h('span', { class: 'muted small' }, [s.credits ? t('craft.credits', { value: fmt(s.credits) }) : null, fmtTime(s.seconds)].filter(Boolean).map((x) => ` · ${x}`))),
            h('div', { class: 'flow' },
              h('div', { class: 'flow-in' }, ...s.ins.map((l) => chip(l.itemId, l.qty))),
              h('span', { class: 'flow-arrow' }, '⟶'),
              h('div', { class: 'flow-out' }, ...s.outs.map((l) => chip(l.itemId, l.qty))))));
      })))));
}

function renderSurplus(result) {
  if (!result.surplus.length) return null;
  return h('section', { class: 'block' },
    h('h2', {}, t('surplus.title')),
    h('p', { class: 'muted small' }, t('surplus.help')),
    h('div', { class: 'chips' }, ...[...result.surplus]
      .sort((a, b) => itemName(a.itemId).localeCompare(itemName(b.itemId), locale()))
      .map((l) => chip(l.itemId, l.qty))));
}

function renderRoutes(result) {
  const items = [...result.chosen.keys()].filter((id) => (idx.producers.get(id) ?? []).length > 0);
  if (!items.length) return null;
  items.sort((a, b) => itemName(a).localeCompare(itemName(b), locale()));
  return h('details', { class: 'block routes-block' },
    h('summary', {}, h('h2', {}, t('routes.title')), h('span', { class: 'muted small' }, t('routes.count', { n: items.length }))),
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
        h('span', { class: 'route-item' }, icon(item, 's'), tName(item)),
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

// plain text for chats (e.g. Discord)
function planText(result, mining) {
  const lines = [`**${t('list.header')}**: ${state.targets.map((x) => `${fmt(x.qty)}× ${itemName(x.itemId)}`).join(', ')}`, ''];
  if (result.fromStock.length) {
    lines.push(`__${t('stock.fromStock')}__`);
    for (const o of allocate(result.fromStock)) lines.push(`- ${fmt(o.qty)}× ${itemName(o.itemId)} (${storageName(o.key)})`);
    lines.push('');
  }
  lines.push(`__${t('list.gather')}__`);
  for (const o of result.obtain) {
    const item = idx.items.get(o.itemId);
    lines.push(`- ${fmt(o.qty)}× ${tName(item)} (${[sourceLabel(item), locationOf(item)].filter(Boolean).join(', ')})`);
  }
  if (mining.volume > 0) lines.push(`  ${t('gather.toMine', { volume: fmt(mining.volume) })}${mining.trips ? ` · ${t('kpi.trips', { n: mining.trips })}` : ''}`);
  if (mining.loot.volume > 0) lines.push(`  ${t('gather.toLoot', { volume: fmt(mining.loot.volume) })}${mining.loot.trips ? ` · ${t('kpi.trips', { n: mining.loot.trips })}` : ''}`);
  const needed = result.materials.filter((m) => m.need > 0);
  const left = result.materials.filter((m) => m.left > 0);
  if (needed.length || left.length) {
    lines.push('', `__${t('materials.title')}__`);
    for (const m of needed) lines.push(`- ${fmt(m.need)}× ${itemName(m.itemId)} (${materialOrigin(m)})`);
    if (left.length) lines.push(`  ${t('materials.leftShort')}: ${left.map((m) => `${fmt(m.left)} ${itemName(m.itemId)}`).join(', ')}`);
  }
  if (result.steps.length) {
    lines.push('', `__${t('list.steps')}__`);
    let n = 0;
    result.stops.forEach((stop, si) => {
      lines.push(`${t('stop.n', { n: si + 1 })}: ${stop.facility ? tName(stop.facility) : '?'} (${stopPlace(stop.facility)})`);
      for (const s of stop.steps) lines.push(`  ${(n += 1)}. ${s.runs}× ${recipeName(s.recipe)} → ${s.outs.map((o) => `${fmt(o.qty)} ${itemName(o.itemId)}`).join(', ')}`);
    });
  }
  const totals = [result.totals.credits ? t('craft.credits', { value: fmt(result.totals.credits) }) : null, fmtTime(result.totals.seconds)].filter(Boolean);
  if (totals.length) lines.push('', `${t('list.total')}: ${totals.join(' · ')}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// start
// ---------------------------------------------------------------------------
// sidebar note: the calculator needs no login; the login only adds saving
function renderAccountPanel() {
  if (!els.account) return;
  els.account.hidden = !!currentUser();
  if (currentUser()) return;
  els.account.replaceChildren(
    h('h2', {}, t('account.panelTitle')),
    h('p', {}, h('b', {}, t('account.noLoginNeeded'))),
    h('p', { class: 'muted small' }, t('account.benefit')),
    h('button', {
      type: 'button',
      class: 'discord-login',
      onclick: async (e) => {
        e.currentTarget.disabled = true;
        const { error } = await loginWithDiscord();
        if (error) {
          e.currentTarget.disabled = false;
          toast(t('account.loginFailed', { error: error.message }), 'error');
        }
      },
    }, t('account.login')),
    h('p', { class: 'small' }, h('a', { href: 'privacy.html' }, t('account.privacy'))));
}

// ---------------------------------------------------------------------------
// tabs: calculator (#), stock (#stock), ships (#ships), fitter (#fitter),
// public fittings (#public, one of them: #public/<id>)
// ---------------------------------------------------------------------------
const TABS = ['calc', 'stock', 'ships', 'fitter', 'public'];
const hashTab = () => location.hash.slice(1).split('/')[0];

function renderTabs() {
  const stockCount = new Set(Object.values(state.stock).flatMap((box) => Object.keys(box))).size;
  const badge = { calc: state.targets.length, stock: stockCount, ships: state.ships.length };
  // a shorter name where the tabs are narrow
  const label = (tab) => (tab === 'public'
    ? [h('span', { class: 'tab-long' }, t('tab.public')), h('span', { class: 'tab-short' }, t('tab.publicShort'))]
    : t(`tab.${tab}`));
  els.tabs.replaceChildren(...TABS.map((tab) => h('a', {
    href: tab === 'calc' ? '#' : `#${tab}`,
    class: `tab${view === tab ? ' on' : ''}`,
    'aria-current': view === tab ? 'page' : null,
    onclick: (e) => {
      if (tab !== 'calc') return;
      e.preventDefault();
      showView('calc');
    },
  }, label(tab), badge[tab] ? h('span', { class: 'count' }, String(badge[tab])) : null)));
}

function viewFromHash() {
  const [tab, sub] = location.hash.slice(1).split('/');
  if (tab === 'public') setPublicOpen(sub ? decodeURIComponent(sub) : null);
  return TABS.includes(tab) ? tab : 'calc';
}

function showView(next) {
  if (next === 'public') setPublicOpen(null);
  if (next === 'calc' && TABS.includes(hashTab())) {
    history.pushState(null, '', location.pathname + location.search);
  } else if (next !== 'calc' && location.hash !== `#${next}`) {
    history.pushState(null, '', `#${next}`);
  }
  const changed = view !== next;
  view = next;
  renderAll();
  if (changed) window.scrollTo({ top: 0 });
}

// back / forward and links like #public/<id>
function route() {
  const before = `${view}/${publicOpen()}`;
  const next = viewFromHash();
  if (`${next}/${publicOpen()}` === before) return;
  view = next;
  renderAll();
  window.scrollTo({ top: 0 });
}

function renderAll() {
  renderTabs();
  els.calc.hidden = view !== 'calc';
  els.stockView.hidden = view !== 'stock';
  els.shipsView.hidden = view !== 'ships';
  els.fitterView.hidden = view !== 'fitter';
  els.publicView.hidden = view !== 'public';
  if (view === 'stock') renderStockTab(els.stockView);
  else if (view === 'ships') renderShipsTab(els.shipsView);
  else if (view === 'fitter') renderFitterTab(els.fitterView);
  else if (view === 'public') renderPublicTab(els.publicView);
  else {
    renderAccountPanel();
    renderTargets();
    renderStockSummary(els.stock);
    renderShip();
    renderPrefer();
    renderResults();
  }
}

async function start() {
  document.getElementById('lang')?.replaceChildren(languageSelect());
  translatePage();
  const accountReady = startAccountUi(document.getElementById('account'), { askName: true }).catch(() => {});
  try {
    await load();
  } catch (e) {
    root.replaceChildren(h('p', { class: 'error center' }, t('page.loadError', { error: e.message ?? e })));
    return;
  }
  idx = buildIndex(db);
  ctx.idx = idx;
  Object.assign(app, {
    changed: update,
    renderAll,
    show: showView,
    clean: cleanState,
  });
  restore();
  els.datalist = h('datalist', { id: 'dl-items' });
  els.tabs = h('nav', { class: 'tabs', 'aria-label': t('tab.label') });
  els.targets = h('section', { class: 'panel' });
  els.ship = h('section', { class: 'panel' });
  els.prefer = h('section', { class: 'panel' });
  els.results = h('div', { class: 'results' });
  els.account = h('section', { class: 'panel account-panel' });
  els.stock = h('section', { class: 'panel stock-panel' });
  els.calc = h('div', { class: 'calc' }, h('aside', { class: 'side' }, els.targets, els.stock, els.prefer, els.ship, els.account), els.results);
  els.stockView = h('div', { class: 'tab-view stock-view' });
  els.shipsView = h('div', { class: 'tab-view ships-view' });
  els.fitterView = h('div', { class: 'tab-view fitter-view' });
  els.publicView = h('div', { class: 'tab-view public-view' });
  root.replaceChildren(els.datalist, els.tabs, els.calc, els.stockView, els.shipsView, els.fitterView, els.publicView);
  renderDatalist();
  view = viewFromHash();
  renderAll();
  onLangChange(() => {
    renderDatalist();
    els.tabs.setAttribute('aria-label', t('tab.label'));
    renderAll();
    setSyncStatus();
  });
  await accountReady;
  onUser(userChanged);
  initPublic();
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#plan=')) {
      readSharedPlan();
      save();
      view = 'calc';
      renderAll();
      return;
    }
    route();
  });
  window.addEventListener('popstate', route);
}

start();
