// Description of every editable table: list columns, form fields and
// child tables edited together with the parent (e.g. recipe lines).
//
// Field types: text, textarea, number, select, ref (link to another table
// by name), checkbox, target (effect target, spans 4 columns).
//
// The texts depend on the interface language, so the descriptions are
// rebuilt by buildEntities() whenever the language changes. Game data in the
// editor always uses the canonical English names.
import { db, nameOf, byId, itemPicture } from '../data.js';
import { t } from '../i18n.js';

const names = (table) => () => db[table].map((r) => r.name);
const nextSort = (table) => () => Math.max(0, ...db[table].map((r) => r.sort ?? 0)) + 1;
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
  if (e.target_category) return t('ed.target.categoryText', { name: e.target_category });
  if (e.target_item_id) return nameOf('items', e.target_item_id);
  if (e.target_facility_id) return nameOf('facilities', e.target_facility_id);
  if (e.target_facility_type) return t('ed.target.facilityTypeText', { name: e.target_facility_type });
  return '';
}

export function effectText(e) {
  const val = e.operation === 'percent' ? `${signed(e.value)} %` : signed(e.value);
  const target = targetLabel(e);
  const cond = e.condition && e.condition !== 'always' ? ` ${t(`ed.cond.${e.condition}Text`)}` : '';
  return `${statLabel(e.stat_key)} ${val}${e.per_level ? ` ${t('ed.effect.perLevel')}` : ''}${cond}${target ? ` (${target})` : ''}`;
}

const SIZES = () => ['S', 'M', 'L'].map((s) => ({ value: s, label: s }));

const effectsSummary = (fk, id) => db.effects.filter((e) => e[fk] === id).map(effectText).join(', ');

export function effectSource(e) {
  if (e.ship_id) return { view: 'ships', id: e.ship_id, text: t('ed.src.ship', { name: nameOf('ships', e.ship_id) }) };
  if (e.module_id) return { view: 'modules', id: e.module_id, text: t('ed.src.module', { name: nameOf('modules', e.module_id) }) };
  return { view: 'skills', id: e.skill_id, text: t('ed.src.skill', { name: nameOf('skills', e.skill_id) }) };
}

function recipeLink(recipeId) {
  const r = byId('recipes', recipeId);
  return {
    view: 'recipes',
    id: recipeId,
    text: r ? `${r.code} · ${nameOf('facilities', r.facility_id)} · ${lineSummary(r.id, 'IN')} → ${lineSummary(r.id, 'OUT')}` : `#${recipeId}`,
  };
}

const statOptions = () => db.stats.map((s) => ({ value: s.key, label: s.unit ? `${s.name} (${s.unit})` : s.name }));

// ---------------------------------------------------------------------------
// The descriptions (rebuilt per language)
// ---------------------------------------------------------------------------
export let ENTITIES;
export let NAV;
export let TABLE_LABELS;

export function buildEntities() {
  // German display name, shown on the German page instead of the English name
  const nameDe = { f: 'name_de', label: t('ed.f.nameDe'), type: 'text', hint: t('ed.f.nameDeHint') };
  const nameField = { f: 'name', label: t('ed.f.name'), type: 'text', required: true };
  const noteField = { f: 'note', label: t('ed.f.note'), type: 'textarea' };
  const nameCol = { label: t('ed.f.name'), get: (r) => r.name };
  const imageField = (folder) => ({ f: 'image_path', label: t('ed.f.image'), type: 'image', folder });
  const imageCol = { label: t('ed.f.imageCol'), get: (r) => (r.image_path ? '✓' : itemPicture(r.name) ? t('ed.img.fromItemCol') : ''), class: 'col-pic' };
  const labels = (plural, singular) => ({ label: t(`ed.${plural}`), singular: t(`ed.${singular}`) });

  const effectsChild = (fk, label, { perLevel = false, condition = false } = {}) => ({
    table: 'effects',
    fk,
    key: ['id'],
    label,
    help: condition ? `${t('ed.effects.help')} ${t('ed.effects.condHelp')}` : t('ed.effects.help'),
    fields: [
      { f: 'stat_key', label: t('ed.f.stat'), type: 'select', required: true, options: statOptions },
      {
        f: 'operation', label: t('ed.f.type'), type: 'select', required: true, default: 'percent',
        options: () => [{ value: 'percent', label: t('ed.op.percent') }, { value: 'add', label: t('ed.op.add') }],
      },
      { f: 'value', label: t('ed.f.value'), type: 'number', required: true },
      ...(perLevel ? [{ f: 'per_level', label: t('ed.f.perLevel'), type: 'checkbox', default: true }] : []),
      ...(condition
        ? [{
          f: 'condition', label: t('ed.f.condition'), type: 'select', required: true, default: 'always',
          options: () => ['always', 'active', 'target'].map((c) => ({ value: c, label: t(`ed.cond.${c}`) })),
        }]
        : []),
      { f: 'target', label: t('ed.f.appliesTo'), type: 'target' },
      { f: 'note', label: t('ed.f.note'), type: 'text' },
    ],
    add: [{ label: t('ed.effects.add') }],
  });

  const lookup = (table, singular) => ({
    table, ...labels(table, singular), info: t('ed.renameInfo'),
    key: ['name'],
    reload: 'all', // renaming cascades into other tables
    title: (r) => r.name,
    sortKey: (r) => [r.sort, r.name],
    columns: [
      nameCol,
      { label: t('ed.f.german'), get: (r) => r.name_de ?? '' },
      { label: t('ed.f.sort'), get: (r) => r.sort, class: 'num' },
    ],
    fields: [
      nameField,
      nameDe,
      { f: 'sort', label: t('ed.f.sortOrder'), type: 'number', required: true, int: true, default: nextSort(table), hint: t('ed.f.sortHint') },
    ],
  });

  ENTITIES = {
    items: {
      table: 'items', ...labels('items', 'item'),
      key: ['id'],
      title: (r) => r.name,
      sortKey: (r) => r.name,
      columns: [
        nameCol,
        { label: t('ed.f.german'), get: (r) => r.name_de ?? '' },
        imageCol,
        { label: t('ed.f.category'), get: (r) => r.category },
        { label: t('ed.f.source'), get: (r) => r.source ?? '' },
        { label: t('ed.f.location'), get: (r) => r.location ?? '' },
      ],
      fields: [
        { ...nameField, hint: t('ed.f.nameItemHint') },
        nameDe,
        imageField('items'),
        { f: 'category', label: t('ed.f.category'), type: 'select', required: true, options: names('item_categories') },
        { f: 'source', label: t('ed.f.source'), type: 'select', options: names('item_sources'), empty: t('ed.f.sourceEmpty'), hint: t('ed.f.sourceHint') },
        { f: 'location', label: t('ed.f.location'), type: 'text', hint: t('ed.f.locationHint') },
        { f: 'location_de', label: t('ed.f.locationDe'), type: 'text', hint: t('ed.f.locationDeHint') },
        { f: 'volume', label: t('ed.f.volume'), type: 'number', min: 0 },
        noteField,
      ],
      usage: (item) => [
        {
          label: t('ed.usage.producedBy'),
          links: db.recipe_lines.filter((l) => l.item_id === item.id && l.direction === 'OUT').map((l) => recipeLink(l.recipe_id)),
        },
        {
          label: t('ed.usage.usedIn'),
          links: db.recipe_lines.filter((l) => l.item_id === item.id && l.direction === 'IN').map((l) => recipeLink(l.recipe_id)),
        },
        {
          label: t('ed.usage.effectsItem'),
          links: db.effects.filter((e) => e.target_item_id === item.id).map(effectSource),
        },
      ],
      deleteWarning: (item) =>
        (db.effects.some((e) => e.target_item_id === item.id) ? t('ed.item.deleteWarn') : ''),
    },

    recipes: {
      table: 'recipes', ...labels('recipes', 'recipe'),
      key: ['id'],
      title: (r) => r.code,
      sortKey: (r) => r.code,
      columns: [
        { label: t('ed.f.id'), get: (r) => r.code },
        { label: t('ed.f.german'), get: (r) => r.name_de ?? '' },
        { label: t('ed.f.facility'), get: (r) => nameOf('facilities', r.facility_id) },
        { label: t('ed.f.inputs'), get: (r) => lineSummary(r.id, 'IN'), class: 'wrap' },
        { label: t('ed.f.outputs'), get: (r) => lineSummary(r.id, 'OUT'), class: 'wrap' },
      ],
      fields: [
        { f: 'code', label: t('ed.f.recipeId'), type: 'text', required: true, default: nextRecipeCode, hint: t('ed.f.recipeIdHint') },
        { ...nameDe, hint: t('ed.f.recipeNameDeHint') },
        { f: 'facility_id', label: t('ed.f.facility'), type: 'ref', table: 'facilities', required: true },
        { f: 'cost_credits', label: t('ed.f.cost'), type: 'number', min: 0, hint: t('ed.f.costHint') },
        { f: 'duration_s', label: t('ed.f.duration'), type: 'number', min: 0 },
        { f: 'requirement', label: t('ed.f.requirement'), type: 'text', hint: t('ed.f.requirementHint') },
        noteField,
      ],
      children: [
        {
          table: 'recipe_lines', fk: 'recipe_id', key: ['id'],
          label: t('ed.lines.label'),
          help: t('ed.lines.help'),
          sortKey: (l) => [l.direction === 'IN' ? 0 : 1, l.id],
          rowClass: (raw) => (raw.direction === 'IN' ? 'row-in' : 'row-out'),
          unique: ['direction', 'item_id'],
          uniqueMsg: t('ed.lines.unique'),
          fields: [
            { f: 'direction', label: t('ed.f.direction'), type: 'select', required: true, options: () => [{ value: 'IN', label: 'IN' }, { value: 'OUT', label: 'OUT' }] },
            { f: 'item_id', label: t('ed.f.item'), type: 'ref', table: 'items', required: true },
            { f: 'amount', label: t('ed.f.amount'), type: 'number', required: true, allowUnknown: true, positive: true },
            { f: 'chance', label: t('ed.f.chance'), type: 'number', positive: true, max: 100 },
          ],
          add: [
            { label: t('ed.lines.addIn'), defaults: { direction: 'IN' } },
            { label: t('ed.lines.addOut'), defaults: { direction: 'OUT' } },
          ],
        },
      ],
      onCopy: (raw) => { raw.code = nextRecipeCode(); },
      validate: (payload, children, errors) => {
        const lines = children.find((c) => c.c.table === 'recipe_lines').rows.map((x) => x.payload);
        if (!lines.some((l) => l.direction === 'IN')) errors.push(t('ed.recipe.needIn'));
        if (!lines.some((l) => l.direction === 'OUT')) errors.push(t('ed.recipe.needOut'));
        lines.forEach((l, i) => {
          if (l.direction === 'IN' && l.chance != null) errors.push(t('ed.recipe.chanceOnlyOut', { n: i + 1 }));
        });
      },
      deleteWarning: (r) => t('ed.recipe.deleteWarn', { n: linesOf(r.id).length }),
    },

    facilities: {
      table: 'facilities', ...labels('facilities', 'facility'),
      key: ['id'],
      title: (r) => r.name,
      sortKey: (r) => r.name,
      columns: [
        nameCol,
        { label: t('ed.f.type'), get: (r) => r.type },
        { label: t('ed.f.place'), get: (r) => r.place },
        { label: t('ed.f.locations'), get: (r) => r.locations ?? '', class: 'wrap' },
      ],
      fields: [
        nameField,
        nameDe,
        { f: 'type', label: t('ed.f.type'), type: 'select', required: true, options: names('facility_types') },
        { f: 'place', label: t('ed.f.place'), type: 'select', required: true, options: names('facility_places') },
        { f: 'locations', label: t('ed.f.locations'), type: 'text', hint: t('ed.f.locationsHint') },
        noteField,
      ],
      usage: (fac) => [
        { label: t('ed.usage.recipesHere'), links: db.recipes.filter((r) => r.facility_id === fac.id).map((r) => recipeLink(r.id)) },
        { label: t('ed.usage.effectsFacility'), links: db.effects.filter((e) => e.target_facility_id === fac.id).map(effectSource) },
      ],
    },

    ships: {
      table: 'ships', ...labels('ships', 'ship'),
      key: ['id'],
      title: (r) => r.name,
      sortKey: (r) => r.name,
      columns: [
        nameCol,
        { label: t('ed.f.class'), get: (r) => r.ship_class ?? '' },
        {
          label: t('ed.f.baseStats'), class: 'wrap',
          get: (r) => db.ship_stats.filter((s) => s.ship_id === r.id).map((s) => `${statLabel(s.stat_key)} ${s.value}`).join(', '),
        },
      ],
      fields: [
        nameField,
        nameDe,
        imageField('ships'),
        { f: 'ship_class', label: t('ed.f.class'), type: 'text' },
        { f: 'base_price', label: t('ed.f.basePrice'), type: 'number', min: 0 },
        noteField,
      ],
      children: [
        {
          table: 'ship_stats', fk: 'ship_id', key: ['ship_id', 'stat_key'],
          label: t('ed.f.baseStats'),
          unique: ['stat_key'], uniqueMsg: t('ed.ship.statsUnique'),
          fields: [
            { f: 'stat_key', label: t('ed.f.stat'), type: 'select', required: true, options: statOptions },
            { f: 'value', label: t('ed.f.value'), type: 'number', required: true },
          ],
          add: [{ label: t('ed.ship.addStat') }],
        },
        {
          table: 'ship_slots', fk: 'ship_id', key: ['ship_id', 'slot_type'],
          label: t('ed.ship.slots'),
          help: t('ed.ship.slotsHelp'),
          unique: ['slot_type'], uniqueMsg: t('ed.ship.slotsUnique'),
          fields: [
            { f: 'slot_type', label: t('ed.f.slotType'), type: 'select', required: true, options: names('slot_types') },
            { f: 'count', label: t('ed.f.count'), type: 'number', required: true, int: true, min: 0 },
            { f: 'size', label: t('ed.f.size'), type: 'select', options: SIZES },
          ],
          add: [{ label: t('ed.ship.addSlot') }],
        },
        effectsChild('ship_id', t('ed.ship.bonuses')),
      ],
      deleteWarning: () => t('ed.ship.deleteWarn'),
    },

    modules: {
      table: 'modules', ...labels('modules', 'module'),
      key: ['id'],
      title: (r) => r.name,
      sortKey: (r) => r.name,
      columns: [
        nameCol,
        imageCol,
        { label: t('ed.f.slot'), get: (r) => [r.slot_type, r.size].filter(Boolean).join(' · ') },
        { label: t('ed.f.cpu'), get: (r) => r.cpu ?? '', class: 'num' },
        { label: t('ed.f.powerGrid'), get: (r) => r.power_grid ?? '', class: 'num' },
        { label: t('ed.f.powerKw'), get: (r) => (r.power_kw != null ? `${r.power_kw}${r.power_mode === 'constant' ? ` (${t('ed.power.constantShort')})` : ''}` : ''), class: 'num' },
        {
          label: t('ed.f.effects'), class: 'wrap',
          get: (r) => [
            ...db.module_stats.filter((s) => s.module_id === r.id).map((s) => `${statLabel(s.stat_key)} ${s.value}`),
            effectsSummary('module_id', r.id),
          ].filter(Boolean).join(', '),
        },
      ],
      fields: [
        nameField,
        nameDe,
        imageField('modules'),
        { f: 'slot_type', label: t('ed.f.slotType'), type: 'select', options: names('slot_types') },
        { f: 'size', label: t('ed.f.size'), type: 'select', options: SIZES, hint: t('ed.f.sizeHint') },
        { f: 'cpu', label: t('ed.f.cpu'), type: 'number', min: 0, hint: t('ed.f.cpuHint') },
        { f: 'power_grid', label: t('ed.f.powerGrid'), type: 'number', min: 0, hint: t('ed.f.powerGridHint') },
        { f: 'power_kw', label: t('ed.f.powerKw'), type: 'number', min: 0, hint: t('ed.f.powerKwHint') },
        {
          f: 'power_mode', label: t('ed.f.powerMode'), type: 'select',
          options: () => [{ value: 'active', label: t('ed.power.active') }, { value: 'constant', label: t('ed.power.constant') }],
        },
        {
          f: 'damage_type', label: t('ed.f.damageType'), type: 'select',
          options: () => ['Ion', 'Ballistic', 'Antimatter'].map((d) => ({ value: d, label: t(`ed.dmg.${d}`) })),
        },
        { f: 'base_price', label: t('ed.f.basePrice'), type: 'number', min: 0 },
        { f: 'volume', label: t('ed.f.moduleVolume'), type: 'number', min: 0 },
        { f: 'mass_kg', label: t('ed.f.mass'), type: 'number', min: 0 },
        noteField,
      ],
      children: [
        {
          table: 'module_stats', fk: 'module_id', key: ['module_id', 'stat_key'],
          label: t('ed.module.stats'),
          help: t('ed.module.statsHelp'),
          unique: ['stat_key'], uniqueMsg: t('ed.ship.statsUnique'),
          fields: [
            { f: 'stat_key', label: t('ed.f.stat'), type: 'select', required: true, options: statOptions },
            { f: 'value', label: t('ed.f.value'), type: 'number', required: true },
          ],
          add: [{ label: t('ed.ship.addStat') }],
        },
        effectsChild('module_id', t('ed.module.effects'), { condition: true }),
      ],
      deleteWarning: () => t('ed.effects.deleteWarn'),
    },

    skills: {
      table: 'skills', ...labels('skills', 'skill'),
      key: ['id'],
      title: (r) => r.name,
      sortKey: (r) => r.name,
      columns: [
        nameCol,
        { label: t('ed.f.maxLevel'), get: (r) => r.max_level ?? '', class: 'num' },
        { label: t('ed.f.effects'), get: (r) => effectsSummary('skill_id', r.id), class: 'wrap' },
      ],
      fields: [
        nameField,
        nameDe,
        { f: 'max_level', label: t('ed.f.maxLevel'), type: 'number', int: true, min: 1 },
        noteField,
      ],
      children: [effectsChild('skill_id', t('ed.f.effects'), { perLevel: true })],
      deleteWarning: () => t('ed.effects.deleteWarn'),
    },

    storage_locations: {
      table: 'storage_locations', ...labels('storage_locations', 'storage_location'),
      info: t('ed.storageInfo'),
      key: ['id'],
      title: (r) => r.name,
      sortKey: (r) => [r.sort, r.name],
      columns: [
        nameCol,
        { label: t('ed.f.german'), get: (r) => r.name_de ?? '' },
        { label: t('ed.f.system'), get: (r) => r.system ?? '' },
        { label: t('ed.f.sort'), get: (r) => r.sort, class: 'num' },
      ],
      fields: [
        nameField,
        nameDe,
        { f: 'system', label: t('ed.f.system'), type: 'text', hint: t('ed.f.systemHint') },
        { f: 'sort', label: t('ed.f.sortOrder'), type: 'number', required: true, int: true, default: nextSort('storage_locations'), hint: t('ed.f.sortHint') },
        noteField,
      ],
    },

    item_categories: lookup('item_categories', 'item_category'),
    item_sources: lookup('item_sources', 'item_source'),
    facility_types: lookup('facility_types', 'facility_type'),
    facility_places: lookup('facility_places', 'facility_place'),
    slot_types: lookup('slot_types', 'slot_type'),

    stats: {
      table: 'stats', ...labels('stats', 'stat'),
      info: t('ed.statsInfo'),
      key: ['key'],
      reload: 'all',
      title: (r) => r.name,
      sortKey: (r) => [r.sort, r.name],
      columns: [
        nameCol,
        { label: t('ed.f.unit'), get: (r) => r.unit ?? '' },
        { label: t('ed.f.key'), get: (r) => r.key, class: 'mono' },
      ],
      fields: [
        nameField,
        nameDe,
        { f: 'key', label: t('ed.f.key'), type: 'text', required: true, pattern: /^[a-z][a-z0-9_]*$/, patternHelp: t('ed.f.keyHelp') },
        { f: 'unit', label: t('ed.f.unit'), type: 'text' },
        { f: 'description', label: t('ed.f.description'), type: 'textarea' },
        { f: 'sort', label: t('ed.f.sortOrder'), type: 'number', required: true, int: true, default: nextSort('stats') },
      ],
    },
  };

  NAV = [
    { title: t('ed.nav.crafting'), views: ['items', 'recipes', 'facilities', 'storage_locations'] },
    { title: t('ed.nav.equipment'), views: ['ships', 'modules', 'skills'] },
    { title: t('ed.nav.lists'), views: ['item_categories', 'item_sources', 'facility_types', 'facility_places', 'slot_types', 'stats'] },
    { title: t('ed.nav.history'), views: ['changelog'] },
  ];

  TABLE_LABELS = {
    ...Object.fromEntries(Object.entries(ENTITIES).map(([k, e]) => [k, e.singular])),
    recipe_lines: t('ed.recipe_line'),
    ship_stats: t('ed.ship_stat'),
    ship_slots: t('ed.ship_slot'),
    module_stats: t('ed.module_stat'),
    effects: t('ed.effect'),
    public_fittings: t('ed.public_fitting'),
  };
}

buildEntities();
