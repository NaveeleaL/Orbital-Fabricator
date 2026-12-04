// State and small helpers shared by the calculator, stock and ships tabs.
import { h, toast } from '../dom.js';
import { db, imageUrl, picturePath } from '../data.js';
import { t, tName, locale } from '../i18n.js';

export const STORE_KEY = 'orbital-fabricator:calc:v1';

// Everything the player sets up. Saved in the browser; with a login also in
// the account (see sync.js).
//   stock     { [storageKey]: { [itemId]: amount } }
//             storageKey: "loc:<storage_locations.id>", "own:<id>", "ship:<id>"
//   storages  the player's own storages  [{ id, kind: 'station'|'ship', name, note }]
//   ships     the player's ships and fittings [{ id, shipId, name, note, modules, off, asStorage }]
//             modules { [slotType]: [moduleId|null] }, off the same shape: true = switched off
//             asStorage true = a real ship (cargo counts as storage), false = a fitting
//   stockOff  { [storageKey]: true } storages not used for plans
//   fitterId  the ship open in the fitter
export const state = {
  targets: [],
  routes: {},
  shipId: null,
  modules: {},
  skills: {},
  prefer: 'auto',
  useStock: true,
  stock: {},
  storages: [],
  ships: [],
  stockOff: {},
  fitterId: null,
  hideEmpty: false,
  lastTarget: null,
  done: { plan: '', steps: [] },
};

// idx is set once the game data is loaded
export const ctx = { idx: null };

// set by app.js: changed() saves and redraws what depends on the state,
// renderAll() redraws the page, show(tab) switches the tab
export const app = { changed: () => {}, renderAll: () => {}, show: () => {}, clean: () => {} };

export const newId = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  }));

export const fmt = (n) => (n == null ? '?' : Number(Number(n).toFixed(2)).toLocaleString(locale(), { maximumFractionDigits: 2 }));
export const itemName = (id) => (ctx.idx.items.has(id) ? tName(ctx.idx.items.get(id)) : `#${id}`);
export const byName = (a, b) => tName(a).localeCompare(tName(b), locale());
export const lookupName = (table, value) => tName(db[table].find((r) => r.name === value) ?? { name: value });
export const locationOf = (item) => tName({ name: item?.location ?? '', name_de: item?.location_de });

// items can be searched by their English and their translated name
export function findItem(text) {
  const s = String(text).trim().toLowerCase();
  if (!s) return null;
  return db.items.find((i) => tName(i).toLowerCase() === s)
    ?? db.items.find((i) => i.name.toLowerCase() === s || String(i.name_de ?? '').trim().toLowerCase() === s)
    ?? null;
}

// "1.200" / "1,200" / "1 200" are thousands, "2,5" is a decimal
export function parseAmount(text) {
  const s = String(text).trim().replace(/\s/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));
  return s ? Number(s.replace(',', '.')) : NaN;
}

// Picture of an item / module / ship. Without a picture: a tile
// with the initials, tinted by category so similar things look alike.
function hue(text) {
  let x = 0;
  for (const ch of String(text ?? '')) x = (x * 31 + ch.codePointAt(0)) % 360;
  return x;
}

export function icon(row, size = 'm') {
  if (!row) return h('span', { class: `icon icon-${size} icon-empty` }, '?');
  const name = tName(row);
  const path = picturePath(row);
  if (path) return h('img', { class: `icon icon-${size}`, src: imageUrl(path), alt: '', title: name, loading: 'lazy' });
  const initials = name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return h('span', { class: `icon icon-${size} icon-text`, style: `--h:${hue(row.category ?? row.type ?? row.slot_type ?? '')}`, title: name }, initials);
}

// amount + picture + name, e.g. in the steps
export function chip(itemId, qty) {
  const item = ctx.idx.items.get(itemId);
  return h('span', { class: 'chip' }, icon(item, 's'), h('b', {}, fmt(qty)), ' ', itemName(itemId));
}

export async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast(t('share.failed'), 'error');
  }
}

// a small modal dialog (removed again when it closes)
export function dialog(...children) {
  const dlg = h('dialog', { class: 'dialog' }, ...children);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

// slots of a ship type, in the order of the slot types
export function shipSlots(shipId) {
  const slotSort = (type) => db.slot_types.find((x) => x.name === type)?.sort ?? 99;
  return db.ship_slots
    .filter((s) => s.ship_id === shipId && s.count > 0)
    .sort((a, b) => slotSort(a.slot_type) - slotSort(b.slot_type));
}

// modules that fit a slot: same slot type and, if both have one, same size
export const moduleOptions = (slotType, size = null) => db.modules
  .filter((m) => m.slot_type === slotType && (!size || !m.size || m.size === size))
  .sort(byName);

// module selects for every slot of a ship type; fitted = { [slotType]: [moduleId|null, ...] }
export function slotSelects(shipId, fitted, onChange) {
  return shipSlots(shipId).map((slot) => {
    const list = (fitted[slot.slot_type] ??= []);
    list.length = slot.count;
    const options = moduleOptions(slot.slot_type, slot.size);
    for (let i = 0; i < list.length; i++) {
      if (list[i] === undefined || (list[i] != null && !options.some((m) => m.id === list[i]))) list[i] = null;
    }
    return h('div', { class: 'slot-group' },
      h('h3', {}, t('ship.slots', { slot: lookupName('slot_types', slot.slot_type), n: slot.count }), slot.size ? ` · ${slot.size}` : ''),
      ...Array.from({ length: slot.count }, (_, i) => h('select', {
        value: list[i] != null ? String(list[i]) : '',
        onchange: (e) => {
          list[i] = e.target.value ? Number(e.target.value) : null;
          onChange();
        },
      }, h('option', { value: '' }, t('ship.emptySlot')), ...options.map((m) => h('option', { value: String(m.id) }, tName(m))))));
  });
}
