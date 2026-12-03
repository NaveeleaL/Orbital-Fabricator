// Conversion between database rows and the raw values shown in form inputs,
// plus validation. Raw values are what the user types: strings for text,
// numbers and references (by name), booleans for checkboxes.
import { nameOf, findByName } from '../data.js';

export const TARGET_KINDS = [
  { kind: '', label: '— everything —' },
  { kind: 'category', label: 'Item category', col: 'target_category' },
  { kind: 'item', label: 'Item', col: 'target_item_id', table: 'items' },
  { kind: 'facility', label: 'Facility', col: 'target_facility_id', table: 'facilities' },
  { kind: 'facility_type', label: 'Facility type', col: 'target_facility_type' },
];

export function toRaw(field, row) {
  if (field.type === 'target') {
    for (const k of TARGET_KINDS) {
      if (k.col && row[k.col] != null) {
        return { kind: k.kind, value: k.table ? nameOf(k.table, row[k.col]) : row[k.col] };
      }
    }
    return { kind: '', value: '' };
  }
  const v = row[field.f];
  switch (field.type) {
    case 'checkbox': return !!v;
    case 'ref': return v == null ? '' : nameOf(field.table, v);
    case 'number': return v == null ? '' : String(v);
    default: return v ?? '';
  }
}

export function toRawAll(fields, row) {
  return Object.fromEntries(fields.map((f) => [f.f, toRaw(f, row)]));
}

export function defaultsRaw(fields) {
  const raw = toRawAll(fields, {});
  for (const f of fields) {
    const d = typeof f.default === 'function' ? f.default() : f.default;
    if (d !== undefined) raw[f.f] = f.type === 'number' ? String(d) : d;
  }
  return raw;
}

function fromRaw(field, raw, errors, where) {
  const label = `${where}${field.label}`;
  const missing = () => {
    if (field.required) errors.push(`${label} is required.`);
  };

  switch (field.type) {
    case 'checkbox':
      return { [field.f]: !!raw };

    case 'number': {
      const s = String(raw ?? '').trim();
      if (s === '' || s === '?') {
        if (field.required && !(s === '?' && field.allowUnknown)) errors.push(`${label} is required.`);
        return { [field.f]: null };
      }
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n)) {
        errors.push(`${label}: "${s}" is not a number.`);
        return {};
      }
      if (field.int && !Number.isInteger(n)) errors.push(`${label} must be a whole number.`);
      if (field.positive && n <= 0) errors.push(`${label} must be greater than 0.`);
      if (field.min != null && n < field.min) errors.push(`${label} must be at least ${field.min}.`);
      if (field.max != null && n > field.max) errors.push(`${label} must be at most ${field.max}.`);
      return { [field.f]: n };
    }

    case 'ref': {
      const s = String(raw ?? '').trim();
      if (!s) {
        missing();
        return { [field.f]: null };
      }
      const r = findByName(field.table, s);
      if (!r) {
        errors.push(`${label}: "${s}" does not exist yet. Create it first (exact name).`);
        return {};
      }
      return { [field.f]: r.id };
    }

    case 'target': {
      const out = Object.fromEntries(TARGET_KINDS.filter((k) => k.col).map((k) => [k.col, null]));
      const k = TARGET_KINDS.find((x) => x.kind === (raw?.kind ?? ''));
      if (!k?.col) return out;
      const s = String(raw.value ?? '').trim();
      if (!s) {
        errors.push(`${label}: choose the ${k.label.toLowerCase()}.`);
        return out;
      }
      if (k.table) {
        const r = findByName(k.table, s);
        if (!r) errors.push(`${label}: "${s}" does not exist.`);
        else out[k.col] = r.id;
      } else {
        out[k.col] = s;
      }
      return out;
    }

    default: {
      const s = String(raw ?? '').trim();
      if (!s) {
        missing();
        return { [field.f]: null };
      }
      if (field.pattern && !field.pattern.test(s)) errors.push(`${label}: ${field.patternHelp}`);
      return { [field.f]: s };
    }
  }
}

export function buildPayload(fields, raw, errors, where = '') {
  return Object.assign({}, ...fields.map((f) => fromRaw(f, raw[f.f], errors, where)));
}

// Only the columns whose value differs from the stored row
export function diff(payload, orig) {
  const out = {};
  for (const [k, v] of Object.entries(payload)) {
    if ((orig[k] ?? null) !== (v ?? null)) out[k] = v;
  }
  return out;
}

export const keyObj = (cols, row) => Object.fromEntries(cols.map((c) => [c, row[c]]));
export const keyStr = (cols, row) => cols.map((c) => row[c]).join('|');

export function friendlyError(e, action = 'save') {
  switch (e?.code) {
    case '23505':
      return 'This name / ID already exists.';
    case '23503':
      return action === 'delete'
        ? 'Cannot delete: this entry is still used elsewhere (e.g. in recipes, effects or as a list value). Remove those uses first.'
        : 'A referenced entry does not exist (anymore). Reload the page and try again.';
    case '23514':
      return `A value is not allowed by the database rules (${e.message}).`;
    case '42501':
      return 'You do not have permission to change data.';
    case 'PGRST116':
      return 'Nothing was changed – you may lack permission, or someone deleted the entry meanwhile. Reload the page.';
    default:
      return e?.message ?? String(e);
  }
}
