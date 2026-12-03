// Description of every editable table: list columns, form fields and
// child tables edited together with the parent (e.g. recipe lines).
//
// Field types: text, textarea, number, select, ref (link to another table
// by name), checkbox, target (effect target, spans 4 columns).
import { db, nameOf, byId } from '../data.js';

const names = (table) => () => db[table].map((r) => r.name);
const nextSort = (table) => () => Math.max(0, ...db[table].map((r) => r.sort ?? 0)) + 1;
// German display name, shown on the German page instead of the English name
const nameDe = { f: 'name_de', label: 'German name', type: 'text', hint: 'Shown when the page is set to German. Empty = English name is shown.' };

const signed = (v) => (v >= 0 ? `+${v}` : `${v}`);

export function nextRecipeCode() {
  const n = Math.max(0, ...db.recipes.map((r) => parseInt(String(r.code).replace(/\D/g, ''), 10) || 0));
  return `R${String(n + 1).padStart(3, '0')}`;
}

// ---------- summaries for list columns ----------
const linesOf = (recipeId) => db.recipe_lines.filter((l) => l.recipe_id === recipeId);
const fmtLine = (l) => `${l.amount ?? '?'}× ${nameOf('items', l.item_id)}${l.chance != null ? ` (${l.chance} %)` : ''}`;
export const lineSummary = (recipeId, dir) =>
  linesOf(recipeId).filter((l) => l.direction === dir).map(fmtLine).join(', ');

function statLabel(key) {
  const s = db.stats.find((x) => x.key === key);
  return s ? s.name : key;
}

function targetLabel(e) {
  if (e.target_category) return `category ${e.target_category}`;
  if (e.target_item_id) return nameOf('items', e.target_item_id);
  if (e.target_facility_id) return nameOf('facilities', e.target_facility_id);
  if (e.target_facility_type) return `${e.target_facility_type} facilities`;
  return '';
}

export function effectText(e) {
  const val = e.operation === 'percent' ? `${signed(e.value)} %` : signed(e.value);
  const target = targetLabel(e);
  return `${statLabel(e.stat_key)} ${val}${e.per_level ? ' per level' : ''}${target ? ` (${target})` : ''}`;
}

const effectsSummary = (fk, id) => db.effects.filter((e) => e[fk] === id).map(effectText).join(', ');

export function effectSource(e) {
  if (e.ship_id) return { view: 'ships', id: e.ship_id, text: `Ship ${nameOf('ships', e.ship_id)}` };
  if (e.module_id) return { view: 'modules', id: e.module_id, text: `Module ${nameOf('modules', e.module_id)}` };
  return { view: 'skills', id: e.skill_id, text: `Skill ${nameOf('skills', e.skill_id)}` };
}

// ---------- shared child config: effects ----------
function effectsChild(fk, label, perLevel = false) {
  return {
    table: 'effects',
    fk,
    key: ['id'],
    label,
    help: '"+ %" multiplies the stat (e.g. +15 % mining yield), "+ fixed" adds to it (e.g. +500 cargo). Use negative values for penalties.',
    fields: [
      {
        f: 'stat_key', label: 'Stat', type: 'select', required: true,
        options: () => db.stats.map((s) => ({ value: s.key, label: s.unit ? `${s.name} (${s.unit})` : s.name })),
      },
      {
        f: 'operation', label: 'Type', type: 'select', required: true, default: 'percent',
        options: () => [{ value: 'percent', label: '+ %' }, { value: 'add', label: '+ fixed' }],
      },
      { f: 'value', label: 'Value', type: 'number', required: true },
      ...(perLevel ? [{ f: 'per_level', label: 'Per level', type: 'checkbox', default: true }] : []),
      { f: 'target', label: 'Applies to', type: 'target' },
      { f: 'note', label: 'Note', type: 'text' },
    ],
    add: [{ label: '+ Effect' }],
  };
}

// ---------- lookup lists ----------
function lookup(table, label, singular, info) {
  return {
    table, label, singular, info,
    key: ['name'],
    reload: 'all', // renaming cascades into other tables
    title: (r) => r.name,
    sortKey: (r) => [r.sort, r.name],
    columns: [
      { label: 'Name', get: (r) => r.name },
      { label: 'Sort', get: (r) => r.sort, class: 'num' },
    ],
    fields: [
      { f: 'name', label: 'Name', type: 'text', required: true },
      nameDe,
      { f: 'sort', label: 'Sort order', type: 'number', required: true, int: true, default: nextSort(table), hint: 'Lower numbers appear first in dropdowns.' },
    ],
  };
}

const RENAME_INFO = 'Renaming a value updates every entry that uses it.';

export const ENTITIES = {
  items: {
    table: 'items', label: 'Items', singular: 'Item',
    key: ['id'],
    title: (r) => r.name,
    sortKey: (r) => r.name,
    columns: [
      { label: 'Name', get: (r) => r.name },
      { label: 'German', get: (r) => r.name_de ?? '' },
      { label: 'Category', get: (r) => r.category },
      { label: 'Source', get: (r) => r.source ?? '' },
      { label: 'Location', get: (r) => r.location ?? '' },
    ],
    fields: [
      { f: 'name', label: 'Name', type: 'text', required: true, hint: 'Exact in-game name (English).' },
      nameDe,
      { f: 'category', label: 'Category', type: 'select', required: true, options: names('item_categories') },
      { f: 'source', label: 'Source', type: 'select', options: names('item_sources'), empty: '— craftable only —', hint: 'How to get it without crafting. Mining = base material.' },
      { f: 'location', label: 'Location', type: 'text', hint: 'Where it is mined or found.' },
      { f: 'volume', label: 'Volume (m³ per unit)', type: 'number', min: 0 },
      { f: 'note', label: 'Note', type: 'textarea' },
    ],
    usage: (item) => [
      {
        label: 'Produced by',
        links: db.recipe_lines.filter((l) => l.item_id === item.id && l.direction === 'OUT').map((l) => recipeLink(l.recipe_id)),
      },
      {
        label: 'Used in',
        links: db.recipe_lines.filter((l) => l.item_id === item.id && l.direction === 'IN').map((l) => recipeLink(l.recipe_id)),
      },
      {
        label: 'Effects targeting this item',
        links: db.effects.filter((e) => e.target_item_id === item.id).map(effectSource),
      },
    ],
    deleteWarning: (item) =>
      db.effects.some((e) => e.target_item_id === item.id) ? 'Effects that target this item will be deleted too.' : '',
  },

  recipes: {
    table: 'recipes', label: 'Recipes', singular: 'Recipe',
    key: ['id'],
    title: (r) => r.code,
    sortKey: (r) => r.code,
    columns: [
      { label: 'ID', get: (r) => r.code },
      { label: 'Facility', get: (r) => nameOf('facilities', r.facility_id) },
      { label: 'Inputs', get: (r) => lineSummary(r.id, 'IN'), class: 'wrap' },
      { label: 'Outputs', get: (r) => lineSummary(r.id, 'OUT'), class: 'wrap' },
    ],
    fields: [
      { f: 'code', label: 'Recipe ID', type: 'text', required: true, default: nextRecipeCode },
      { f: 'facility_id', label: 'Facility', type: 'ref', table: 'facilities', required: true },
      { f: 'cost_credits', label: 'Cost (credits per run)', type: 'number', min: 0, hint: 'Fee the facility charges, if any.' },
      { f: 'duration_s', label: 'Duration (seconds per run)', type: 'number', min: 0 },
      { f: 'requirement', label: 'Requirement', type: 'text', hint: 'Blueprint, skill, reputation …' },
      { f: 'note', label: 'Note', type: 'textarea' },
    ],
    children: [
      {
        table: 'recipe_lines', fk: 'recipe_id', key: ['id'],
        label: 'Inputs & outputs (per ONE run, as shown in game)',
        help: 'Amounts exactly as the recipe shows them at this facility, without skill/upgrade bonuses. Unknown amount? Enter ?. Drop chance only for outputs that drop randomly (e.g. from scrap), empty = always.',
        sortKey: (l) => [l.direction === 'IN' ? 0 : 1, l.id],
        rowClass: (raw) => (raw.direction === 'IN' ? 'row-in' : 'row-out'),
        unique: ['direction', 'item_id'],
        uniqueMsg: 'the same item is listed twice as input or twice as output.',
        fields: [
          { f: 'direction', label: 'Direction', type: 'select', required: true, options: () => [{ value: 'IN', label: 'IN' }, { value: 'OUT', label: 'OUT' }] },
          { f: 'item_id', label: 'Item', type: 'ref', table: 'items', required: true },
          { f: 'amount', label: 'Amount', type: 'number', required: true, allowUnknown: true, positive: true },
          { f: 'chance', label: 'Drop chance %', type: 'number', positive: true, max: 100 },
        ],
        add: [
          { label: '+ Input', defaults: { direction: 'IN' } },
          { label: '+ Output', defaults: { direction: 'OUT' } },
        ],
      },
    ],
    onCopy: (raw) => { raw.code = nextRecipeCode(); },
    validate: (payload, children, errors) => {
      const lines = children.find((c) => c.c.table === 'recipe_lines').rows.map((x) => x.payload);
      if (!lines.some((l) => l.direction === 'IN')) errors.push('A recipe needs at least one input.');
      if (!lines.some((l) => l.direction === 'OUT')) errors.push('A recipe needs at least one output.');
      lines.forEach((l, i) => {
        if (l.direction === 'IN' && l.chance != null) errors.push(`Row ${i + 1}: drop chance is only allowed for outputs.`);
      });
    },
    deleteWarning: (r) => `Its ${linesOf(r.id).length} input/output lines are deleted too.`,
  },

  facilities: {
    table: 'facilities', label: 'Facilities', singular: 'Facility',
    key: ['id'],
    title: (r) => r.name,
    sortKey: (r) => r.name,
    columns: [
      { label: 'Name', get: (r) => r.name },
      { label: 'Type', get: (r) => r.type },
      { label: 'Place', get: (r) => r.place },
      { label: 'Locations', get: (r) => r.locations ?? '', class: 'wrap' },
    ],
    fields: [
      { f: 'name', label: 'Name', type: 'text', required: true },
      nameDe,
      { f: 'type', label: 'Type', type: 'select', required: true, options: names('facility_types') },
      { f: 'place', label: 'Place', type: 'select', required: true, options: names('facility_places') },
      { f: 'locations', label: 'Locations', type: 'text', hint: 'Stations / systems, separate with ;' },
      { f: 'note', label: 'Note', type: 'textarea' },
    ],
    usage: (fac) => [
      { label: 'Recipes at this facility', links: db.recipes.filter((r) => r.facility_id === fac.id).map((r) => recipeLink(r.id)) },
      { label: 'Effects targeting this facility', links: db.effects.filter((e) => e.target_facility_id === fac.id).map(effectSource) },
    ],
  },

  ships: {
    table: 'ships', label: 'Ships', singular: 'Ship',
    key: ['id'],
    title: (r) => r.name,
    sortKey: (r) => r.name,
    columns: [
      { label: 'Name', get: (r) => r.name },
      { label: 'Class', get: (r) => r.ship_class ?? '' },
      {
        label: 'Base stats', class: 'wrap',
        get: (r) => db.ship_stats.filter((s) => s.ship_id === r.id).map((s) => `${statLabel(s.stat_key)} ${s.value}`).join(', '),
      },
    ],
    fields: [
      { f: 'name', label: 'Name', type: 'text', required: true },
      nameDe,
      { f: 'ship_class', label: 'Class', type: 'text' },
      { f: 'note', label: 'Note', type: 'textarea' },
    ],
    children: [
      {
        table: 'ship_stats', fk: 'ship_id', key: ['ship_id', 'stat_key'],
        label: 'Base stats',
        unique: ['stat_key'], uniqueMsg: 'this stat is listed twice.',
        fields: [
          { f: 'stat_key', label: 'Stat', type: 'select', required: true, options: () => db.stats.map((s) => ({ value: s.key, label: s.unit ? `${s.name} (${s.unit})` : s.name })) },
          { f: 'value', label: 'Value', type: 'number', required: true },
        ],
        add: [{ label: '+ Stat' }],
      },
      {
        table: 'ship_slots', fk: 'ship_id', key: ['ship_id', 'slot_type'],
        label: 'Module slots',
        help: 'Slot types are managed under Lists → Slot types.',
        unique: ['slot_type'], uniqueMsg: 'this slot type is listed twice.',
        fields: [
          { f: 'slot_type', label: 'Slot type', type: 'select', required: true, options: names('slot_types') },
          { f: 'count', label: 'Count', type: 'number', required: true, int: true, min: 0 },
        ],
        add: [{ label: '+ Slot type' }],
      },
      effectsChild('ship_id', 'Ship bonuses'),
    ],
    deleteWarning: () => 'Its stats, slots and bonuses are deleted too.',
  },

  modules: {
    table: 'modules', label: 'Modules', singular: 'Module',
    key: ['id'],
    title: (r) => r.name,
    sortKey: (r) => r.name,
    columns: [
      { label: 'Name', get: (r) => r.name },
      { label: 'Slot', get: (r) => r.slot_type ?? '' },
      { label: 'Effects', get: (r) => effectsSummary('module_id', r.id), class: 'wrap' },
    ],
    fields: [
      { f: 'name', label: 'Name', type: 'text', required: true },
      nameDe,
      { f: 'slot_type', label: 'Slot type', type: 'select', options: names('slot_types') },
      { f: 'note', label: 'Note', type: 'textarea' },
    ],
    children: [effectsChild('module_id', 'Effects')],
    deleteWarning: () => 'Its effects are deleted too.',
  },

  skills: {
    table: 'skills', label: 'Skills', singular: 'Skill',
    key: ['id'],
    title: (r) => r.name,
    sortKey: (r) => r.name,
    columns: [
      { label: 'Name', get: (r) => r.name },
      { label: 'Max level', get: (r) => r.max_level ?? '', class: 'num' },
      { label: 'Effects', get: (r) => effectsSummary('skill_id', r.id), class: 'wrap' },
    ],
    fields: [
      { f: 'name', label: 'Name', type: 'text', required: true },
      nameDe,
      { f: 'max_level', label: 'Max level', type: 'number', int: true, min: 1 },
      { f: 'note', label: 'Note', type: 'textarea' },
    ],
    children: [effectsChild('skill_id', 'Effects', true)],
    deleteWarning: () => 'Its effects are deleted too.',
  },

  item_categories: lookup('item_categories', 'Item categories', 'Category', RENAME_INFO),
  item_sources: lookup('item_sources', 'Item sources', 'Source', RENAME_INFO),
  facility_types: lookup('facility_types', 'Facility types', 'Facility type', RENAME_INFO),
  facility_places: lookup('facility_places', 'Places', 'Place', RENAME_INFO),
  slot_types: lookup('slot_types', 'Slot types', 'Slot type', RENAME_INFO),

  stats: {
    table: 'stats', label: 'Stats', singular: 'Stat',
    info: 'Values that ships have and modules / skills modify. The key is used internally by the calculator – only rename it if you know what you are doing.',
    key: ['key'],
    reload: 'all',
    title: (r) => r.name,
    sortKey: (r) => [r.sort, r.name],
    columns: [
      { label: 'Name', get: (r) => r.name },
      { label: 'Unit', get: (r) => r.unit ?? '' },
      { label: 'Key', get: (r) => r.key, class: 'mono' },
    ],
    fields: [
      { f: 'name', label: 'Name', type: 'text', required: true },
      nameDe,
      { f: 'key', label: 'Key', type: 'text', required: true, pattern: /^[a-z][a-z0-9_]*$/, patternHelp: 'only lowercase letters, digits and _ (e.g. cargo_capacity).' },
      { f: 'unit', label: 'Unit', type: 'text' },
      { f: 'description', label: 'Description', type: 'textarea' },
      { f: 'sort', label: 'Sort order', type: 'number', required: true, int: true, default: nextSort('stats') },
    ],
  },
};

function recipeLink(recipeId) {
  const r = byId('recipes', recipeId);
  return {
    view: 'recipes',
    id: recipeId,
    text: r ? `${r.code} · ${nameOf('facilities', r.facility_id)} · ${lineSummary(r.id, 'IN')} → ${lineSummary(r.id, 'OUT')}` : `#${recipeId}`,
  };
}

export const NAV = [
  { title: 'Crafting', views: ['items', 'recipes', 'facilities'] },
  { title: 'Equipment', views: ['ships', 'modules', 'skills'] },
  { title: 'Lists', views: ['item_categories', 'item_sources', 'facility_types', 'facility_places', 'slot_types', 'stats'] },
  { title: 'History', views: ['changelog'] },
];

export const TABLE_LABELS = {
  ...Object.fromEntries(Object.entries(ENTITIES).map(([k, e]) => [k, e.singular])),
  recipe_lines: 'Recipe line',
  ship_stats: 'Ship stat',
  ship_slots: 'Ship slot',
  effects: 'Effect',
};
