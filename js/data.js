// In-memory copy of all game data. The data set is small (hundreds to a few
// thousand rows), so the editor simply loads everything and reloads the
// affected tables after each save.
import { supabase } from './supabase.js';
import { SUPABASE_URL } from './config.js';

// Public address of a picture in the Storage bucket "images"
export const IMAGE_BUCKET = 'images';
export const imageUrl = (path) =>
  (path ? `${SUPABASE_URL}/storage/v1/object/public/${IMAGE_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}` : null);

const PAGE = 1000; // PostgREST returns at most 1000 rows per request

export const TABLE_ORDER = {
  item_categories: ['sort', 'name'],
  item_sources: ['sort', 'name'],
  facility_types: ['sort', 'name'],
  facility_places: ['sort', 'name'],
  slot_types: ['sort', 'name'],
  stats: ['sort', 'key'],
  items: ['id'],
  facilities: ['id'],
  recipes: ['id'],
  recipe_lines: ['id'],
  ships: ['id'],
  ship_stats: ['ship_id', 'stat_key'],
  ship_slots: ['ship_id', 'slot_type'],
  modules: ['id'],
  module_stats: ['module_id', 'stat_key'],
  skills: ['id'],
  effects: ['id'],
  storage_locations: ['sort', 'name'],
};

export const db = Object.fromEntries(Object.keys(TABLE_ORDER).map((t) => [t, []]));
const indexes = {};

export async function fetchAll(table) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select('*').range(from, from + PAGE - 1);
    for (const col of TABLE_ORDER[table] ?? []) q = q.order(col);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

export async function load(tables = Object.keys(TABLE_ORDER)) {
  const results = await Promise.all(tables.map(fetchAll));
  tables.forEach((t, i) => {
    db[t] = results[i];
    delete indexes[t];
  });
  if (tables.includes('items')) delete indexes['items:name'];
}

export function byId(table, id) {
  if (id == null) return null;
  indexes[table] ??= new Map(db[table].map((r) => [r.id, r]));
  return indexes[table].get(id) ?? null;
}

const labelCol = (table) => (table === 'recipes' ? 'code' : 'name');

export function nameOf(table, id) {
  if (id == null) return '';
  const r = byId(table, id);
  return r ? r[labelCol(table)] : `#${id}`;
}

// Picture of a module / ship / facility: its own one, otherwise the picture
// of the item with the same name (modules are crafted as items, so each
// picture only has to be uploaded once).
export function itemPicture(name) {
  if (!name) return null;
  indexes['items:name'] ??= new Map(db.items.filter((r) => r.image_path).map((r) => [r.name.trim().toLowerCase(), r.image_path]));
  return indexes['items:name'].get(String(name).trim().toLowerCase()) ?? null;
}

export const picturePath = (row) => row?.image_path || itemPicture(row?.name);

export function findByName(table, text) {
  const t = String(text).trim().toLowerCase();
  const col = labelCol(table);
  return db[table].find((r) => String(r[col]).toLowerCase() === t) ?? null;
}
