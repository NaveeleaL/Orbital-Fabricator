import { h, toast } from '../dom.js';
import { supabase } from '../supabase.js';
import { db, load, imageUrl, picturePath } from '../data.js';
import { currentUser, onUser, loginWithDiscord } from '../account.js';
import { startAccountUi, setAccountStatus } from '../account-ui.js';
import { t, tName, locale, onLangChange, languageSelect, translatePage } from '../i18n.js';
import { buildIndex, activeEffects, applyStat, shipStat, calculate } from './engine.js';

const STORE_KEY = 'orbital-fabricator:calc:v1';
const root = document.getElementById('calc');
let idx;
let state = { targets: [], routes: {}, shipId: null, modules: {}, skills: {}, prefer: 'auto', stock: {}, useStock: true, done: { plan: '', steps: [] } };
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
const locationOf = (item) => tName({ name: item?.location ?? '', name_de: item?.location_de });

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

// Picture of an item / module / ship. Without a picture: a tile
// with the initials, tinted by category so similar things look alike.
function hue(text) {
  let x = 0;
  for (const ch of String(text ?? '')) x = (x * 31 + ch.codePointAt(0)) % 360;
  return x;
}

function icon(row, size = 'm') {
  if (!row) return h('span', { class: `icon icon-${size} icon-empty` }, '?');
  const name = tName(row);
  const path = picturePath(row);
  if (path) return h('img', { class: `icon icon-${size}`, src: imageUrl(path), alt: '', title: name, loading: 'lazy' });
  const initials = name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return h('span', { class: `icon icon-${size} icon-text`, style: `--h:${hue(row.category ?? row.type ?? row.slot_type ?? '')}`, title: name }, initials);
}

// amount + picture + name, e.g. in the steps
function chip(itemId, qty) {
  const item = idx.items.get(itemId);
  return h('span', { class: 'chip' }, icon(item, 's'), h('b', {}, fmt(qty)), ' ', itemName(itemId));
}

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast(t('share.failed'), 'error');
  }
}

function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
  scheduleSync();
}

// drop references to things that no longer exist
function cleanState() {
  state.targets = state.targets.filter((x) => idx.items.has(x.itemId));
  if (state.shipId != null && !db.ships.some((s) => s.id === state.shipId)) state.shipId = null;
  state.stock = Object.fromEntries(Object.entries(state.stock ?? {})
    .map(([id, q]) => [Number(id), Number(q)])
    .filter(([id, q]) => idx.items.has(id) && q > 0));
}

function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s) state = { ...state, ...s };
  } catch {
    /* ignore broken storage */
  }
  readSharedPlan();
  cleanState();
}

// ---------------------------------------------------------------------------
// account sync (only with the optional Discord login): ship, modules,
// skills, preferences and recipe choices go to player_settings, the stock
// to player_inventory (one row per item)
// ---------------------------------------------------------------------------
const SYNCED = ['shipId', 'modules', 'skills', 'prefer', 'routes', 'useStock'];
const sync = { last: null, lastStock: null, timer: null, status: '' };
const syncedPart = () => JSON.stringify(Object.fromEntries(SYNCED.map((k) => [k, state[k]])));
const stockKey = (stock) => JSON.stringify(Object.entries(stock).sort(([a], [b]) => a - b));

function setSyncStatus(status) {
  sync.status = status;
  setAccountStatus(status ? t(`account.sync.${status}`) : '', status === 'error');
}

const unsynced = () => syncedPart() !== sync.last || stockKey(state.stock) !== stockKey(sync.lastStock);

function scheduleSync() {
  if (!currentUser() || sync.last === null || sync.lastStock === null) return; // not logged in / not loaded yet
  if (!unsynced()) return;
  clearTimeout(sync.timer);
  setSyncStatus('saving');
  sync.timer = setTimeout(pushAll, 1200);
}

async function pushAll() {
  const user = currentUser();
  if (!user) return;
  const settings = syncedPart();
  const stock = { ...state.stock };
  const errors = [];
  if (settings !== sync.last) {
    const { error } = await supabase.from('player_settings')
      .upsert({ user_id: user.id, calc: JSON.parse(settings), updated_at: new Date().toISOString() });
    if (error) errors.push(error);
    else sync.last = settings;
  }
  const changed = Object.entries(stock).filter(([id, q]) => sync.lastStock[id] !== q)
    .map(([id, q]) => ({ user_id: user.id, item_id: Number(id), qty: q, updated_at: new Date().toISOString() }));
  const removed = Object.keys(sync.lastStock).filter((id) => !(id in stock)).map(Number);
  if (changed.length) {
    const { error } = await supabase.from('player_inventory').upsert(changed);
    if (error) errors.push(error);
  }
  if (removed.length) {
    const { error } = await supabase.from('player_inventory').delete().eq('user_id', user.id).in('item_id', removed);
    if (error) errors.push(error);
  }
  if (currentUser()?.id !== user.id) return;
  if (!errors.length) sync.lastStock = stock;
  if (errors.length) setSyncStatus('error');
  else if (unsynced()) scheduleSync();
  else setSyncStatus('saved');
}

async function pullAccount(user) {
  sync.last = null;
  sync.lastStock = null;
  setSyncStatus('loading');
  const [settings, inventory] = await Promise.all([
    supabase.from('player_settings').select('calc').eq('user_id', user.id).maybeSingle(),
    supabase.from('player_inventory').select('item_id, qty').eq('user_id', user.id),
  ]);
  if (currentUser()?.id !== user.id) return;
  if (settings.error || inventory.error) {
    setSyncStatus('error');
    return;
  }
  // the account wins over this browser; on the first login the account
  // takes over what is set up in this browser
  const calc = settings.data?.calc;
  if (calc && Object.keys(calc).length) {
    for (const k of SYNCED) if (k in calc) state[k] = calc[k];
    sync.last = syncedPart();
  } else {
    sync.last = '';
  }
  const rows = inventory.data ?? [];
  if (rows.length) {
    state.stock = Object.fromEntries(rows.map((r) => [r.item_id, Number(r.qty)]));
    sync.lastStock = { ...state.stock };
  } else {
    sync.lastStock = {};
  }
  cleanState();
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
  renderAll();
  if (unsynced()) scheduleSync();
  else setSyncStatus('saved');
}

function userChanged(user) {
  clearTimeout(sync.timer);
  sync.last = null;
  sync.lastStock = null;
  setSyncStatus('');
  renderAccountPanel();
  if (user) pullAccount(user);
}
function update() {
  save();
  renderResults();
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
// stock: what the player already has. Used for ingredients, never for the
// wanted items themselves.
// ---------------------------------------------------------------------------
// "1.200" / "1,200" / "1 200" are thousands, "2,5" is a decimal
function parseAmount(text) {
  const s = String(text).trim().replace(/\s/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));
  return s ? Number(s.replace(',', '.')) : NaN;
}

function setStock(itemId, qty) {
  if (qty > 0) state.stock[itemId] = qty;
  else delete state.stock[itemId];
}

// one item per line: "120 Iron-Nickel Ore", "120x Iron", "Iron;120", "Iron: 120", "Iron<tab>120"
function parseStockList(text) {
  const found = [];
  const unknown = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m = line.match(/^([\d.,\s]+?)\s*[x×]?\s+(.+)$/i);
    let name;
    let qty;
    if (m && /\d/.test(m[1])) {
      [, qty, name] = m;
    } else if ((m = line.match(/^(.+?)\s*[;:\t=]\s*([\d.,\s]+)$/) ?? line.match(/^(.+?)\s+[x×]?\s*([\d.,]+)$/i))) {
      [, name, qty] = m;
    } else {
      unknown.push(line);
      continue;
    }
    const item = findItem(name);
    const n = parseAmount(qty);
    if (item && n >= 0) found.push([item.id, n]);
    else unknown.push(line);
  }
  return { found, unknown };
}

function renderStock() {
  const count = Object.keys(state.stock).length;
  const input = h('input', { type: 'text', list: 'dl-items', placeholder: t('targets.placeholder'), class: 'ref' });
  const qty = h('input', { type: 'text', inputmode: 'numeric', placeholder: t('stock.amount'), class: 'num qty' });
  const msg = h('p', { class: 'error small' });
  const addStock = (e) => {
    e.preventDefault();
    msg.textContent = '';
    const item = findItem(input.value);
    const n = parseAmount(qty.value);
    if (!item) {
      msg.textContent = input.value.trim() ? t('targets.unknownItem', { name: input.value.trim() }) : t('targets.chooseItem');
      return;
    }
    if (!(n > 0)) {
      msg.textContent = t('targets.badAmount');
      return;
    }
    setStock(item.id, (state.stock[item.id] ?? 0) + n);
    renderStock();
    update();
    els.stock.querySelector('input.ref')?.focus();
  };

  const filter = h('input', { type: 'search', placeholder: t('stock.filter'), class: 'stock-filter' });
  const list = h('div', { class: 'stock-list' });
  const drawList = () => {
    const f = filter.value.trim().toLowerCase();
    const rows = Object.entries(state.stock)
      .map(([id, q]) => [idx.items.get(Number(id)), q])
      .filter(([item]) => item && (!f || tName(item).toLowerCase().includes(f) || item.name.toLowerCase().includes(f)))
      .sort(([a], [b]) => byName(a, b));
    list.replaceChildren(...rows.map(([item, q]) => h('div', { class: 'target-row' },
      icon(item, 's'),
      h('span', { class: 'grow' }, tName(item)),
      h('input', {
        type: 'text',
        inputmode: 'numeric',
        class: 'num qty',
        value: String(q),
        title: t('stock.amount'),
        onchange: (e) => {
          const n = parseAmount(e.target.value);
          if (n >= 0) setStock(item.id, n);
          update();
          renderStock();
        },
      }),
      h('button', {
        class: 'ghost small',
        title: t('targets.remove'),
        onclick: () => {
          setStock(item.id, 0);
          update();
          renderStock();
        },
      }, '✕'))));
  };
  filter.addEventListener('input', drawList);
  drawList();

  const paste = h('textarea', { rows: 5, placeholder: t('stock.pastePlaceholder') });
  const pasteMsg = h('p', { class: 'small muted result' });
  const pasteBox = h('details', { class: 'stock-paste' },
    h('summary', {}, t('stock.paste')),
    h('p', { class: 'muted small' }, t('stock.pasteHelp')),
    paste,
    h('div', { class: 'add-row' },
      h('button', {
        type: 'button',
        onclick: () => {
          const { found, unknown } = parseStockList(paste.value);
          for (const [id, n] of found) setStock(id, n);
          update();
          renderStock();
          const box = els.stock.querySelector('.stock-paste');
          box.open = true;
          box.querySelector('textarea').value = unknown.join('\n');
          box.querySelector('p.result').textContent = [
            t('stock.pasteDone', { n: found.length }),
            unknown.length ? t('stock.pasteUnknown', { n: unknown.length }) : null,
          ].filter(Boolean).join(' ');
        },
      }, t('stock.pasteApply'))),
    pasteMsg);

  els.stock.replaceChildren(...[
    h('h2', {}, t('stock.title'), count ? h('span', { class: 'count' }, String(count)) : null),
    h('p', { class: 'muted small' }, t('stock.help')),
    h('label', { class: 'check-row' },
      h('input', {
        type: 'checkbox',
        checked: state.useStock,
        onchange: (e) => {
          state.useStock = e.target.checked;
          update();
        },
      }),
      t('stock.use')),
    h('form', { class: 'add-row', onsubmit: addStock }, input, qty, h('button', { type: 'submit', class: 'primary' }, t('targets.add'))),
    msg,
    count > 8 ? filter : null,
    count ? list : h('p', { class: 'muted small' }, t('stock.empty')),
    pasteBox,
    count
      ? h('button', {
        type: 'button',
        class: 'ghost small danger stock-clear',
        onclick: () => {
          if (!confirm(t('stock.clearConfirm'))) return;
          state.stock = {};
          update();
          renderStock();
        },
      }, t('stock.clear'))
      : null,
  ].filter(Boolean));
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

  const ship = db.ships.find((s) => s.id === state.shipId);
  const parts = [h('h2', {}, t('ship.title')), h('div', { class: 'ship-pick' }, ship ? icon(ship, 'm') : null, shipSelect)];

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
      for (let i = 0; i < fitted.length; i++) if (fitted[i] != null && !options.some((m) => m.id === fitted[i])) fitted[i] = null;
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
  const result = calculate(idx, { targets: state.targets, routes: state.routes, effects, prefer: state.prefer, stock: state.useStock ? state.stock : {} });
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
      h('button', { class: 'small', onclick: () => copy(planText(result, mining), t('share.listDone')) }, '📋 ', t('share.list'))));
}

function sourceLabel(item) {
  if (!item?.source) return t('source.none');
  return lookupName('item_sources', item.source);
}

const SOURCE_ORDER = ['Mining', 'Salvage', 'Loot', 'Buy'];

function renderGather(result, mining) {
  const groups = new Map();
  for (const o of result.obtain) {
    const src = idx.items.get(o.itemId)?.source ?? '';
    if (!groups.has(src)) groups.set(src, []);
    groups.get(src).push(o);
  }
  const rank = (s) => (SOURCE_ORDER.includes(s) ? SOURCE_ORDER.indexOf(s) : s ? 50 : 99);
  const sorted = [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));

  return h('section', { class: 'block' },
    h('h2', {}, t('gather.title')),
    h('div', { class: 'gather' }, renderFromStock(result), ...sorted.map(([src, rows]) => {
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
    })));
}

// what the plan takes from the player's stock
function renderFromStock(result) {
  if (!result.fromStock.length) return null;
  return h('div', { class: 'gather-group src-stock' },
    h('h3', {}, t('stock.fromStock')),
    h('ul', {}, ...[...result.fromStock].sort((a, b) => byName(idx.items.get(a.itemId), idx.items.get(b.itemId))).map((r) => {
      const item = idx.items.get(r.itemId);
      const have = state.stock[r.itemId] ?? 0;
      return h('li', {},
        icon(item, 'm'),
        h('div', { class: 'grow' },
          h('div', {}, h('b', {}, fmt(r.qty)), ' ', tName(item)),
          h('div', { class: 'muted small' }, t('stock.ofHave', { have: fmt(have) }))));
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
    for (const o of result.fromStock) lines.push(`- ${fmt(o.qty)}× ${itemName(o.itemId)}`);
    lines.push('');
  }
  lines.push(`__${t('list.gather')}__`);
  for (const o of result.obtain) {
    const item = idx.items.get(o.itemId);
    lines.push(`- ${fmt(o.qty)}× ${tName(item)} (${[sourceLabel(item), locationOf(item)].filter(Boolean).join(', ')})`);
  }
  if (mining.volume > 0) lines.push(`  ${t('gather.toMine', { volume: fmt(mining.volume) })}${mining.trips ? ` · ${t('kpi.trips', { n: mining.trips })}` : ''}`);
  if (mining.loot.volume > 0) lines.push(`  ${t('gather.toLoot', { volume: fmt(mining.loot.volume) })}${mining.loot.trips ? ` · ${t('kpi.trips', { n: mining.loot.trips })}` : ''}`);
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

function renderAll() {
  renderAccountPanel();
  renderDatalist();
  renderTargets();
  renderStock();
  renderShip();
  renderPrefer();
  renderResults();
}

async function start() {
  document.getElementById('lang')?.replaceChildren(languageSelect());
  translatePage();
  const accountReady = startAccountUi(document.getElementById('account')).catch(() => {});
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
  els.prefer = h('section', { class: 'panel' });
  els.results = h('div', { class: 'results' });
  els.account = h('section', { class: 'panel account-panel' });
  els.stock = h('section', { class: 'panel stock-panel' });
  root.replaceChildren(els.datalist, h('aside', { class: 'side' }, els.targets, els.stock, els.prefer, els.ship, els.account), els.results);
  renderAll();
  onLangChange(() => {
    renderAll();
    setSyncStatus(sync.status);
  });
  await accountReady;
  onUser(userChanged);
  window.addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#plan=')) return;
    readSharedPlan();
    save();
    renderAll();
  });
}

start();
