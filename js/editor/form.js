// Conversion between database rows and the raw values shown in form inputs,
// plus validation. Raw values are what the user types: strings for text,
// numbers and references (by name), booleans for checkboxes.
import { nameOf, findByName } from '../data.js';
import { t } from '../i18n.js';

// label is a text key (see js/lang)
export const TARGET_KINDS = [
  { kind: '', label: 'ed.target.everything' },
  { kind: 'category', label: 'ed.target.category', col: 'target_category' },
  { kind: 'item', label: 'ed.target.item', col: 'target_item_id', table: 'items' },
  { kind: 'facility', label: 'ed.target.facility', col: 'target_facility_id', table: 'facilities' },
  { kind: 'facility_type', label: 'ed.target.facilityType', col: 'target_facility_type' },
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
    if (field.required) errors.push(t('ed.err.required', { label }));
  };

  switch (field.type) {
    case 'checkbox':
      return { [field.f]: !!raw };

    case 'number': {
      const s = String(raw ?? '').trim();
      if (s === '' || s === '?') {
        if (field.required && !(s === '?' && field.allowUnknown)) errors.push(t('ed.err.required', { label }));
        return { [field.f]: null };
      }
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n)) {
        errors.push(t('ed.err.notNumber', { label, value: s }));
        return {};
      }
      if (field.int && !Number.isInteger(n)) errors.push(t('ed.err.int', { label }));
      if (field.positive && n <= 0) errors.push(t('ed.err.positive', { label }));
      if (field.min != null && n < field.min) errors.push(t('ed.err.min', { label, min: field.min }));
      if (field.max != null && n > field.max) errors.push(t('ed.err.max', { label, max: field.max }));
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
        errors.push(t('ed.err.refMissing', { label, value: s }));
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
        errors.push(t('ed.err.chooseTarget', { label, kind: t(k.label), kindLower: t(k.label).toLowerCase() }));
        return out;
      }
      if (k.table) {
        const r = findByName(k.table, s);
        if (!r) errors.push(t('ed.err.notExist', { label, value: s }));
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
      return t('ed.err.duplicate');
    case '23503':
      return action === 'delete'
        ? t('ed.err.inUse')
        : t('ed.err.refGone');
    case '23514':
      return t('ed.err.check', { message: e.message });
    case '42501':
      return t('ed.err.permission');
    case 'PGRST116':
      return t('ed.err.nothingChanged');
    default:
      return e?.message ?? String(e);
  }
}
