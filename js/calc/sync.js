// Account sync (only with the optional Discord login).
//   player_settings   ship, modules, skills, preferences, recipe choices
//   player_storages   the player's own storages
//   player_ships      saved ships and fittings with their modules (and which are switched off)
//   player_inventory  stock: one row per storage and item
// Only rows that changed since the last upload are sent.
import { supabase } from '../supabase.js';
import { currentUser } from '../account.js';
import { setAccountStatus } from '../account-ui.js';
import { t } from '../i18n.js';
import { state, app, STORE_KEY } from './shared.js';

const SYNCED = ['shipId', 'modules', 'skills', 'prefer', 'routes', 'useStock', 'stockOff'];

const TABLES = {
  player_storages: {
    rows: () => state.storages.map((s, i) => ({ id: s.id, kind: s.kind, name: s.name, note: s.note || null, sort: i })),
    key: (r) => r.id,
  },
  player_ships: {
    rows: () => state.ships.map((s, i) => ({
      id: s.id, ship_id: s.shipId, name: s.name, note: s.note || null, modules: s.modules ?? {}, module_off: s.off ?? {}, as_storage: !!s.asStorage, sort: i,
    })),
    key: (r) => r.id,
  },
  player_inventory: {
    rows: () => Object.entries(state.stock).flatMap(([storage, items]) => Object.entries(items)
      .map(([id, qty]) => ({ storage, item_id: Number(id), qty }))),
    key: (r) => `${r.storage}|${r.item_id}`,
  },
};

const sync = { last: null, timer: null, status: '', busy: false };

const settingsPart = () => JSON.stringify(Object.fromEntries(SYNCED.map((k) => [k, state[k]])));
const snapshot = (name) => new Map(TABLES[name].rows().map((r) => [TABLES[name].key(r), JSON.stringify(r)]));

function current() {
  return {
    settings: settingsPart(),
    ...Object.fromEntries(Object.keys(TABLES).map((n) => [n, snapshot(n)])),
  };
}

const sameMap = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

function unsynced() {
  if (!sync.last) return false;
  const now = current();
  return now.settings !== sync.last.settings || Object.keys(TABLES).some((n) => !sameMap(now[n], sync.last[n]));
}

export function setSyncStatus(status = sync.status) {
  sync.status = status;
  setAccountStatus(status ? t(`account.sync.${status}`) : '', status === 'error');
}

export function scheduleSync() {
  if (!currentUser() || !sync.last) return; // not logged in / not loaded yet
  if (!unsynced()) return;
  clearTimeout(sync.timer);
  setSyncStatus('saving');
  sync.timer = setTimeout(pushAll, 1200);
}

async function pushAll() {
  const user = currentUser();
  if (!user || !sync.last) return;
  if (sync.busy) {
    sync.timer = setTimeout(pushAll, 600);
    return;
  }
  sync.busy = true;
  const now = current();
  const errors = [];
  const stamp = new Date().toISOString();
  try {
    if (now.settings !== sync.last.settings) {
      const { error } = await supabase.from('player_settings')
        .upsert({ user_id: user.id, calc: JSON.parse(now.settings), updated_at: stamp });
      if (error) errors.push(error);
      else sync.last.settings = now.settings;
    }
    for (const name of Object.keys(TABLES)) {
      const before = sync.last[name];
      const after = now[name];
      const changed = [...after].filter(([k, v]) => before.get(k) !== v)
        .map(([, v]) => ({ ...JSON.parse(v), user_id: user.id, updated_at: stamp }));
      const removed = [...before.keys()].filter((k) => !after.has(k));
      let ok = true;
      if (changed.length) {
        const { error } = await supabase.from(name).upsert(changed);
        if (error) {
          errors.push(error);
          ok = false;
        }
      }
      if (removed.length) {
        const results = name === 'player_inventory'
          ? await Promise.all(groupByStorage(removed).map(([storage, ids]) => supabase.from(name).delete()
            .eq('user_id', user.id).eq('storage', storage).in('item_id', ids)))
          : [await supabase.from(name).delete().eq('user_id', user.id).in('id', removed)];
        for (const { error } of results) {
          if (error) {
            errors.push(error);
            ok = false;
          }
        }
      }
      if (ok) sync.last[name] = after;
    }
  } finally {
    sync.busy = false;
  }
  if (currentUser()?.id !== user.id) return;
  if (errors.length) {
    console.warn('sync failed', errors);
    setSyncStatus('error');
  } else if (unsynced()) scheduleSync();
  else setSyncStatus('saved');
}

function groupByStorage(keys) {
  const groups = new Map();
  for (const k of keys) {
    const [storage, id] = k.split('|');
    if (!groups.has(storage)) groups.set(storage, []);
    groups.get(storage).push(Number(id));
  }
  return [...groups];
}

async function pullAccount(user) {
  sync.last = null;
  setSyncStatus('loading');
  const [settings, storages, ships, inventory] = await Promise.all([
    supabase.from('player_settings').select('calc').eq('user_id', user.id).maybeSingle(),
    supabase.from('player_storages').select('id, kind, name, note, sort').eq('user_id', user.id).order('sort'),
    supabase.from('player_ships').select('id, ship_id, name, note, modules, module_off, as_storage, sort').eq('user_id', user.id).order('sort'),
    supabase.from('player_inventory').select('storage, item_id, qty').eq('user_id', user.id),
  ]);
  if (currentUser()?.id !== user.id) return;
  if ([settings, storages, ships, inventory].some((r) => r.error)) {
    console.warn('loading the account failed', [settings, storages, ships, inventory].map((r) => r.error).filter(Boolean));
    setSyncStatus('error');
    return;
  }
  // The account wins over this browser. On the first login the account
  // takes over what is set up in this browser.
  const empty = { settings: '', ...Object.fromEntries(Object.keys(TABLES).map((n) => [n, new Map()])) };
  const calc = settings.data?.calc;
  if (calc && Object.keys(calc).length) {
    for (const k of SYNCED) if (k in calc) state[k] = calc[k];
    state.stockOff ??= {};
  }
  const hasData = storages.data.length || ships.data.length || inventory.data.length;
  if (hasData) {
    state.storages = storages.data.map((r) => ({ id: r.id, kind: r.kind, name: r.name, note: r.note ?? '' }));
    state.ships = ships.data.map((r) => ({
      id: r.id, shipId: r.ship_id, name: r.name, note: r.note ?? '', modules: r.modules ?? {}, off: r.module_off ?? {}, asStorage: r.as_storage,
    }));
    state.stock = {};
    for (const r of inventory.data) (state.stock[r.storage] ??= {})[r.item_id] = Number(r.qty);
  }
  app.clean();
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
  // what the account holds now (before cleaning) is the starting point
  sync.last = {
    settings: calc && Object.keys(calc).length ? JSON.stringify(Object.fromEntries(SYNCED.map((k) => [k, calc[k] ?? null]))) : '',
    ...(hasData
      ? {
        player_storages: rowsMap('player_storages', storages.data.map((r) => ({ id: r.id, kind: r.kind, name: r.name, note: r.note, sort: r.sort }))),
        player_ships: rowsMap('player_ships', ships.data.map((r) => ({
          id: r.id, ship_id: r.ship_id, name: r.name, note: r.note, modules: r.modules ?? {}, module_off: r.module_off ?? {}, as_storage: r.as_storage, sort: r.sort,
        }))),
        player_inventory: rowsMap('player_inventory', inventory.data.map((r) => ({ storage: r.storage, item_id: r.item_id, qty: Number(r.qty) }))),
      }
      : Object.fromEntries(Object.keys(TABLES).map((n) => [n, empty[n]]))),
  };
  app.renderAll();
  if (unsynced()) scheduleSync();
  else setSyncStatus('saved');
}

const rowsMap = (name, rows) => new Map(rows.map((r) => [TABLES[name].key(r), JSON.stringify(r)]));

export function userChanged(user) {
  clearTimeout(sync.timer);
  sync.last = null;
  setSyncStatus('');
  app.renderAll();
  if (user) pullAccount(user);
}
