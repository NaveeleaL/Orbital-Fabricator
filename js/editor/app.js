import { supabase } from '../supabase.js';
import { h, toast } from '../dom.js';
import { db, load, nameOf, imageUrl, itemPicture, IMAGE_BUCKET } from '../data.js';
import { ENTITIES, NAV, TABLE_LABELS, buildEntities } from './entities.js';
import { t, locale, onLangChange, languageSelect, translatePage } from '../i18n.js';
import { displayName } from '../account.js';
import { loginButton } from '../account-ui.js';
import {
  TARGET_KINDS, toRawAll, defaultsRaw, buildPayload, diff, keyObj, keyStr, friendlyError,
} from './form.js';

const root = document.getElementById('app');
const state = { user: null, editor: null, view: 'items', form: null, dirty: false, search: {} };
const els = {};

// {what} / {whatLower} parameters for texts like "+ New item"
const what = (ent) => ({ what: ent.singular, whatLower: ent.singular.toLowerCase() });

// =====================================================================
// Auth
// =====================================================================
async function start() {
  translatePage();
  onLangChange(relabel);
  const { data: { session } } = await supabase.auth.getSession();
  if (session) await enter(session.user);
  else showLogin();
}

supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') {
    state.editor = null;
    state.form = null;
    state.dirty = false;
    showLogin();
  }
});

function showLogin(message = '') {
  state.screen = 'login';
  const email = h('input', { type: 'email', required: true, autocomplete: 'username', placeholder: t('ed.login.email') });
  const pw = h('input', { type: 'password', required: true, autocomplete: 'current-password', placeholder: t('ed.login.password') });
  const btn = h('button', { type: 'submit', class: 'primary' }, t('ed.login.submit'));
  const err = h('p', { class: 'error' }, message);
  const form = h('form', {
    class: 'card login',
    onsubmit: async (e) => {
      e.preventDefault();
      btn.disabled = true;
      err.textContent = '';
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
      btn.disabled = false;
      if (error) {
        err.textContent = error.message === 'Invalid login credentials' ? t('ed.login.wrong') : error.message;
        return;
      }
      await enter(data.user);
    },
  },
  h('div', { class: 'login-head' }, h('h1', {}, 'Orbital Fabricator'), languageSelect()),
  h('p', { class: 'muted' }, t('ed.login.subtitle')),
  email, pw, btn, err,
  h('p', { class: 'muted small login-or' }, t('ed.login.or')),
  loginButton(),
  h('p', { class: 'muted small' }, h('a', { href: './' }, t('ed.login.back'))));
  root.replaceChildren(h('div', { class: 'center' }, form));
  email.focus();
}

async function enter(user) {
  state.user = user;
  root.replaceChildren(h('div', { class: 'center muted' }, t('ed.loading')));
  const { data: editor, error } = await supabase.from('editors').select('*').eq('user_id', user.id).maybeSingle();
  if (error) return showLogin(friendlyError(error));
  if (!editor) {
    state.screen = 'norights';
    root.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'card' },
      h('h2', {}, t('ed.noRights.title')),
      h('p', {}, t('ed.noRights.text', { email: user.email ?? displayName(user) })),
      h('p', { class: 'muted small' }, t('ed.noRights.player')),
      h('div', { class: 'account-actions' },
        h('a', { class: 'button', href: './' }, t('ed.login.back')),
        h('button', { onclick: logout }, t('ed.logout'))))));
    return;
  }
  await openEditor(editor);
}

async function openEditor(editor) {
  state.editor = editor;
  state.screen = 'editor';
  try {
    await load();
  } catch (e) {
    root.replaceChildren(h('div', { class: 'center error' }, t('ed.loadError', { error: friendlyError(e) })));
    return;
  }
  renderShell();
  const [view, id] = parseHash();
  go(view ?? 'items', id, true);
}

async function logout() {
  if (!confirmLeave()) return;
  state.dirty = false;
  await supabase.auth.signOut();
}

// =====================================================================
// Shell, navigation
// =====================================================================
function renderShell() {
  els.nav = h('nav', { class: 'sidebar' });
  els.main = h('main', { class: 'main' });
  els.lists = h('div', { hidden: true });
  const header = h('header', { class: 'topbar' },
    h('a', { href: './', class: 'brand' }, 'Orbital Fabricator'),
    h('span', { class: 'tag' }, t('ed.tag')),
    h('span', { class: 'spacer' }),
    h('span', { class: 'muted' }, state.editor.display_name || state.user.email),
    languageSelect(),
    h('button', { class: 'ghost', onclick: logout }, t('ed.logout')));
  root.replaceChildren(header, h('div', { class: 'layout' }, els.nav, els.main), els.lists);
  renderDatalists();
  renderNav();
}

// language switched: redraw everything, keep unsaved form input
function relabel() {
  buildEntities();
  if (state.screen === 'login') {
    showLogin();
    return;
  }
  if (state.screen === 'norights') {
    enter(state.user);
    return;
  }
  if (state.screen !== 'editor') return;
  renderShell();
  if (state.view === 'changelog') {
    renderChangelog();
    return;
  }
  const ent = ENTITIES[state.view];
  renderEntityView(ent);
  if (state.form) {
    state.form.ent = ent;
    renderForm();
    renderRows(ent);
  }
}

function renderNav() {
  els.nav.replaceChildren(...NAV.map((group) => h('div', { class: 'nav-group' },
    h('div', { class: 'nav-title' }, group.title),
    ...group.views.map((v) => h('button', {
      class: `nav-item${v === state.view ? ' active' : ''}`,
      onclick: () => go(v),
    },
    v === 'changelog' ? t('ed.log.title') : ENTITIES[v].label,
    ENTITIES[v] ? h('span', { class: 'count' }, String(db[ENTITIES[v].table].length)) : null)))));
}

// <datalist>s power the type-to-search inputs for items and facilities
function renderDatalists() {
  els.lists.replaceChildren(...['items', 'facilities'].map((table) =>
    h('datalist', { id: `dl-${table}` }, ...db[table].map((r) => h('option', { value: r.name })))));
}

function parseHash() {
  const [view, id] = location.hash.slice(1).split('/');
  return [view || null, id != null ? decodeURIComponent(id) : null];
}

function setHash(view, keyText) {
  history.replaceState(null, '', `#${view}${keyText != null ? `/${encodeURIComponent(keyText)}` : ''}`);
}

function confirmLeave() {
  return !state.dirty || confirm(t('ed.unsaved'));
}

function go(view, id = null, force = false) {
  if (!force && !confirmLeave()) return;
  state.dirty = false;
  state.form = null;
  state.view = view;
  setHash(view, id);
  renderNav();
  if (view === 'changelog') {
    renderChangelog();
    return;
  }
  const ent = ENTITIES[view];
  if (!ent) {
    go('items', null, true);
    return;
  }
  renderEntityView(ent);
  if (id != null) {
    const row = db[ent.table].find((r) => keyStr(ent.key, r) === String(id));
    if (row) openForm(ent, row);
  }
}

// =====================================================================
// List
// =====================================================================
function cmp(a, b) {
  if (Array.isArray(a)) {
    for (let i = 0; i < a.length; i++) {
      const c = cmp(a[i], b[i]);
      if (c) return c;
    }
    return 0;
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });
}

function renderEntityView(ent) {
  els.count = h('span', { class: 'muted' });
  els.tbody = h('tbody');
  els.form = h('section', { class: 'form-pane' },
    h('div', { class: 'empty muted' }, t('ed.selectHint', what(ent))));
  const search = h('input', {
    type: 'search',
    placeholder: t('ed.search'),
    value: state.search[ent.table] ?? '',
    oninput: (e) => {
      state.search[ent.table] = e.target.value;
      renderRows(ent);
    },
  });
  const list = h('section', { class: 'list-pane' },
    h('div', { class: 'toolbar' },
      h('h2', {}, ent.label), els.count, h('span', { class: 'spacer' }),
      h('button', { class: 'primary', onclick: () => { if (confirmLeave()) openForm(ent, null); } }, t('ed.new', what(ent)))),
    search,
    ent.info ? h('p', { class: 'muted small' }, ent.info) : null,
    h('div', { class: 'table-wrap' },
      h('table', { class: 'list' },
        h('thead', {}, h('tr', {}, ...ent.columns.map((c) => h('th', {}, c.label)))),
        els.tbody)));
  els.main.replaceChildren(list, els.form);
  renderRows(ent);
}

function renderRows(ent) {
  const q = (state.search[ent.table] ?? '').trim().toLowerCase();
  const all = [...db[ent.table]].sort((a, b) => cmp(ent.sortKey(a), ent.sortKey(b)));
  const rows = q ? all.filter((r) => ent.columns.some((c) => String(c.get(r) ?? '').toLowerCase().includes(q))) : all;
  const selected = state.form?.orig ? keyStr(ent.key, state.form.orig) : null;
  els.count.textContent = q ? `${rows.length} / ${all.length}` : String(all.length);
  if (!rows.length) {
    els.tbody.replaceChildren(h('tr', {}, h('td', { colspan: ent.columns.length, class: 'muted' }, q ? t('ed.noMatches') : t('ed.nothingYet'))));
    return;
  }
  els.tbody.replaceChildren(...rows.map((r) => h('tr', {
    class: keyStr(ent.key, r) === selected ? 'selected' : null,
    onclick: () => { if (confirmLeave()) openForm(ent, r); },
  }, ...ent.columns.map((c) => h('td', { class: c.class ?? null }, String(c.get(r) ?? ''))))));
}

// =====================================================================
// Form
// =====================================================================
function openForm(ent, row, copyFrom = null) {
  const src = row ?? copyFrom;
  const form = {
    ent,
    orig: row,
    raw: src ? toRawAll(ent.fields, src) : defaultsRaw(ent.fields),
    children: {},
    childOrig: {},
    errors: [],
  };
  if (copyFrom) ent.onCopy?.(form.raw);
  for (const c of ent.children ?? []) {
    const rows = src ? db[c.table].filter((r) => r[c.fk] === src.id) : [];
    if (c.sortKey) rows.sort((a, b) => cmp(c.sortKey(a), c.sortKey(b)));
    form.childOrig[c.table] = row ? [...rows] : [];
    form.children[c.table] = rows.map((r) => ({ raw: toRawAll(c.fields, r), orig: row ? r : null }));
  }
  state.form = form;
  state.dirty = !!copyFrom;
  setHash(state.view, row ? keyStr(ent.key, row) : null);
  renderForm();
  renderRows(ent);
}

function closeForm() {
  if (!confirmLeave()) return;
  const { ent } = state.form;
  state.dirty = false;
  state.form = null;
  setHash(state.view, null);
  renderEntityView(ent);
}

function renderForm() {
  const f = state.form;
  const { ent } = f;
  const title = f.orig ? ent.title(f.orig) : t('ed.newTitle', what(ent));
  els.saveBtn = h('button', { class: 'primary', onclick: save, title: 'Ctrl+S' }, t('ed.save'));
  els.form.replaceChildren(...[
    h('div', { class: 'form-head' },
      h('h2', {}, title),
      h('button', { class: 'ghost', title: t('ed.close'), onclick: closeForm }, '✕')),
    f.errors.length ? h('div', { class: 'errors' }, h('ul', {}, ...f.errors.map((e) => h('li', {}, e)))) : null,
    h('div', { class: 'fields' }, ...ent.fields.map((fd) => h(fd.type === 'image' ? 'div' : 'label', { class: `field${fd.type === 'textarea' ? ' wide' : ''}` },
      h('span', {}, fd.label, fd.required ? h('b', { class: 'req' }, ' *') : null),
      fieldInput(fd, f.raw),
      fd.hint ? h('small', { class: 'muted' }, fd.hint) : null))),
    ...(ent.children ?? []).map(renderChildSection),
    h('div', { class: 'actions' },
      els.saveBtn,
      f.orig ? h('button', { onclick: () => { if (confirmLeave()) openForm(ent, null, f.orig); } }, t('ed.duplicate')) : null,
      h('span', { class: 'spacer' }),
      f.orig ? h('button', { class: 'danger', onclick: remove }, t('ed.delete')) : null),
    f.orig && ent.usage ? renderUsage(ent.usage(f.orig)) : null,
  ].filter(Boolean));
}

function normOptions(list) {
  return list.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
}

function selectInput(options, value, onChange, emptyLabel = '-') {
  const opts = normOptions(options);
  if (value && !opts.some((o) => o.value === value)) opts.push({ value, label: t('ed.missing', { value }) });
  return h('select', { value, onchange: (e) => onChange(e.target.value) },
    h('option', { value: '' }, emptyLabel),
    ...opts.map((o) => h('option', { value: o.value }, o.label)));
}

function fieldInput(fd, obj) {
  const set = (v) => {
    obj[fd.f] = v;
    state.dirty = true;
  };
  const v = obj[fd.f];
  switch (fd.type) {
    case 'textarea':
      return h('textarea', { rows: 3, value: v, oninput: (e) => set(e.target.value) });
    case 'checkbox':
      return h('input', { type: 'checkbox', checked: v, onchange: (e) => set(e.target.checked) });
    case 'select':
      return selectInput(fd.options(), v, set, fd.empty);
    case 'ref':
      return h('input', { type: 'text', class: 'ref', list: `dl-${fd.table}`, value: v, placeholder: t('ed.typeToSearch'), oninput: (e) => set(e.target.value) });
    case 'number':
      return h('input', { type: 'text', class: 'num', inputmode: 'decimal', value: v, placeholder: fd.allowUnknown ? '?' : null, oninput: (e) => set(e.target.value) });
    case 'target':
      return targetInput(fd, obj);
    case 'image':
      return imageInput(fd, obj);
    default:
      return h('input', { type: 'text', value: v, oninput: (e) => set(e.target.value) });
  }
}

// Picture: uploaded to Storage right away, the path is saved with the entry
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const IMAGE_MAX_BYTES = 1024 * 1024;

function imageInput(fd, obj) {
  const wrap = h('div', { class: 'image-field' });
  const draw = (message = '', busy = false) => {
    const path = obj[fd.f];
    const inherited = !path && fd.folder !== 'items' ? itemPicture(obj.name) : null;
    const file = h('input', {
      type: 'file',
      accept: Object.keys(IMAGE_TYPES).join(','),
      hidden: true,
      onchange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        if (!IMAGE_TYPES[f.type]) return draw(t('ed.img.badType'));
        if (f.size > IMAGE_MAX_BYTES) return draw(t('ed.img.tooBig'));
        draw('', true);
        const name = `${fd.folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${IMAGE_TYPES[f.type]}`;
        const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(name, f, { contentType: f.type, cacheControl: '31536000' });
        if (error) return draw(friendlyError(error));
        obj[fd.f] = name;
        state.dirty = true;
        draw();
      },
    });
    wrap.replaceChildren(
      path || inherited ? h('img', { class: `image-preview${inherited ? ' inherited' : ''}`, src: imageUrl(path || inherited), alt: '' }) : h('div', { class: 'image-preview empty' }, '?'),
      h('div', { class: 'image-actions' },
        h('button', { type: 'button', class: 'small', disabled: busy, onclick: () => file.click() }, busy ? t('ed.img.uploading') : path ? t('ed.img.replace') : t('ed.img.upload')),
        path ? h('button', { type: 'button', class: 'small ghost', disabled: busy, onclick: () => { obj[fd.f] = ''; state.dirty = true; draw(); } }, t('ed.img.remove')) : null,
        h('small', { class: message ? 'error' : 'muted' }, message || (inherited ? t('ed.img.fromItem') : t('ed.img.hint')))),
      file);
  };
  draw();
  return wrap;
}

function targetInput(fd, obj) {
  const wrap = h('div', { class: 'target' });
  const draw = () => {
    const tv = obj[fd.f];
    const k = TARGET_KINDS.find((x) => x.kind === tv.kind);
    const kind = h('select', {
      value: tv.kind,
      onchange: (e) => {
        obj[fd.f] = { kind: e.target.value, value: '' };
        state.dirty = true;
        draw();
      },
    }, ...TARGET_KINDS.map((x) => h('option', { value: x.kind }, t(x.label))));
    const setVal = (v) => {
      tv.value = v;
      state.dirty = true;
    };
    let val = null;
    if (k?.table) val = h('input', { type: 'text', class: 'ref', list: `dl-${k.table}`, value: tv.value, placeholder: t(k.label), oninput: (e) => setVal(e.target.value) });
    else if (k?.kind === 'category') val = selectInput(db.item_categories.map((r) => r.name), tv.value, setVal);
    else if (k?.kind === 'facility_type') val = selectInput(db.facility_types.map((r) => r.name), tv.value, setVal);
    wrap.replaceChildren(kind, ...(val ? [val] : []));
  };
  draw();
  return wrap;
}

function renderChildSection(c) {
  const rows = state.form.children[c.table];
  const section = h('section', { class: 'children' });
  const draw = () => {
    const body = rows.length
      ? h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, ...c.fields.map((fd) => h('th', {}, fd.label, fd.required ? h('b', { class: 'req' }, ' *') : null)), h('th'))),
        h('tbody', {}, ...rows.map((r, i) => h('tr', { class: c.rowClass?.(r.raw) ?? null },
          ...c.fields.map((fd) => h('td', {}, fieldInput(fd, r.raw))),
          h('td', {}, h('button', {
            class: 'ghost small',
            title: t('ed.removeRow'),
            onclick: () => {
              rows.splice(i, 1);
              state.dirty = true;
              draw();
            },
          }, '✕'))))))
      : h('p', { class: 'muted small' }, t('ed.noEntries'));
    section.replaceChildren(
      h('div', { class: 'children-head' },
        h('h3', {}, c.label),
        h('span', { class: 'spacer' }),
        ...c.add.map((a) => h('button', {
          class: 'small',
          onclick: () => {
            rows.push({ raw: { ...defaultsRaw(c.fields), ...(a.defaults ?? {}) }, orig: null });
            state.dirty = true;
            draw();
            const last = section.querySelector('tbody tr:last-child');
            (last?.querySelector('input.ref') ?? last?.querySelector('input, select'))?.focus();
          },
        }, a.label))),
      ...(c.help ? [h('p', { class: 'muted small' }, c.help)] : []),
      body);
  };
  draw();
  return section;
}

function renderUsage(groups) {
  const shown = groups.filter((g) => g.links.length);
  if (!shown.length) return null;
  return h('section', { class: 'usage' }, ...shown.map((g) => h('div', {},
    h('h3', {}, g.label),
    h('ul', {}, ...g.links.map((l) => h('li', {}, h('a', {
      href: `#${l.view}/${l.id}`,
      onclick: (e) => {
        e.preventDefault();
        go(l.view, String(l.id));
      },
    }, l.text)))))));
}

// =====================================================================
// Save / delete
// =====================================================================
function must({ data, error }) {
  if (error) throw error;
  return data;
}

async function reloadFor(ent) {
  if (ent.reload === 'all') await load();
  else await load([ent.table, ...(ent.children ?? []).map((c) => c.table)]);
  renderDatalists();
  renderNav();
}

async function save() {
  const f = state.form;
  if (!f || els.saveBtn?.disabled) return;
  const { ent } = f;
  const errors = [];
  const payload = buildPayload(ent.fields, f.raw, errors);
  const children = (ent.children ?? []).map((c) => ({
    c,
    rows: f.children[c.table].map((r, i) => ({ r, payload: buildPayload(c.fields, r.raw, errors, t('ed.rowPrefix', { section: c.label.split(' (')[0], n: i + 1 })) })),
  }));
  for (const { c, rows } of children) {
    if (!c.unique) continue;
    const seen = new Set();
    rows.forEach(({ payload: p }, i) => {
      const k = c.unique.map((u) => p[u]).join('|');
      if (seen.has(k)) errors.push(t('ed.row', { n: i + 1, msg: c.uniqueMsg }));
      seen.add(k);
    });
  }
  ent.validate?.(payload, children, errors);
  f.errors = errors;
  if (errors.length) {
    renderForm();
    return;
  }

  els.saveBtn.disabled = true;
  els.saveBtn.textContent = t('ed.saving');
  try {
    // Every step records what is now stored, so a retry after a partial
    // failure continues where it stopped instead of creating duplicates.
    if (!f.orig) {
      f.orig = must(await supabase.from(ent.table).insert(payload).select().single());
    } else {
      const changes = diff(payload, f.orig);
      if (Object.keys(changes).length) {
        f.orig = must(await supabase.from(ent.table).update(changes).match(keyObj(ent.key, f.orig)).select().single());
      }
    }
    for (const { c, rows } of children) await saveChildren(c, f, rows);
    await reloadFor(ent);
    state.dirty = false;
    const fresh = db[ent.table].find((r) => keyStr(ent.key, r) === keyStr(ent.key, f.orig));
    renderEntityView(ent);
    if (fresh) openForm(ent, fresh);
    toast(t('ed.saved'));
  } catch (e) {
    f.errors = [friendlyError(e)];
    renderForm();
  }
}

async function saveChildren(c, f, rows) {
  const parentId = f.orig.id;
  const kept = new Set(rows.filter((x) => x.r.orig).map((x) => keyStr(c.key, x.r.orig)));
  const origRows = f.childOrig[c.table];
  for (const o of [...origRows]) {
    if (kept.has(keyStr(c.key, o))) continue;
    must(await supabase.from(c.table).delete().match(keyObj(c.key, o)));
    origRows.splice(origRows.indexOf(o), 1);
  }
  for (const { r, payload } of rows) {
    const p = { ...payload, [c.fk]: parentId };
    if (!r.orig) {
      r.orig = must(await supabase.from(c.table).insert(p).select().single());
      origRows.push(r.orig);
      continue;
    }
    const changes = diff(p, r.orig);
    if (!Object.keys(changes).length) continue;
    const updated = must(await supabase.from(c.table).update(changes).match(keyObj(c.key, r.orig)).select().single());
    origRows.splice(origRows.indexOf(r.orig), 1, updated);
    r.orig = updated;
  }
}

async function remove() {
  const f = state.form;
  if (!f?.orig) return;
  const { ent } = f;
  const warn = ent.deleteWarning?.(f.orig);
  const msg = `${t('ed.deleteConfirm', { ...what(ent), name: ent.title(f.orig) })}${warn ? `\n\n${warn}` : ''}\n\n${t('ed.deleteLogNote')}`;
  if (!confirm(msg)) return;
  try {
    const deleted = must(await supabase.from(ent.table).delete().match(keyObj(ent.key, f.orig)).select());
    if (!deleted.length) throw { code: 'PGRST116' };
    await reloadFor(ent);
    if (ent.table === 'items') await load(['recipe_lines', 'effects']);
    state.dirty = false;
    state.form = null;
    setHash(state.view, null);
    renderEntityView(ent);
    toast(t('ed.deleted'));
  } catch (e) {
    f.errors = [friendlyError(e, 'delete')];
    renderForm();
  }
}

// =====================================================================
// Change log
// =====================================================================
const FK_TABLES = {
  item_id: 'items', target_item_id: 'items',
  facility_id: 'facilities', target_facility_id: 'facilities',
  recipe_id: 'recipes', ship_id: 'ships', module_id: 'modules', skill_id: 'skills',
};
const HIDDEN_COLS = new Set(['id', 'created_at']);

function showValue(col, v) {
  if (v == null) return '-';
  if (FK_TABLES[col]) return nameOf(FK_TABLES[col], v);
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

function logTitle(table, d) {
  if (!d) return '';
  if (d.name) return d.name;
  if (d.code) return d.code;
  if (table === 'recipe_lines') return `${nameOf('recipes', d.recipe_id)}: ${d.direction} ${nameOf('items', d.item_id)}`;
  if (table === 'ship_stats' || table === 'ship_slots') return `${nameOf('ships', d.ship_id)}: ${d.stat_key ?? d.slot_type}`;
  if (table === 'effects') {
    const owner = d.ship_id ? nameOf('ships', d.ship_id) : d.module_id ? nameOf('modules', d.module_id) : nameOf('skills', d.skill_id);
    return `${owner}: ${d.stat_key}`;
  }
  return d.key ?? '';
}

function logDetails(entry) {
  const { action, old_data: o, new_data: n } = entry;
  if (action === 'UPDATE') {
    return Object.keys(n)
      .filter((k) => !HIDDEN_COLS.has(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]))
      .map((k) => h('div', {}, h('span', { class: 'mono' }, k), ': ', h('del', {}, showValue(k, o[k])), ' → ', h('ins', {}, showValue(k, n[k]))));
  }
  const d = n ?? o;
  return Object.keys(d)
    .filter((k) => !HIDDEN_COLS.has(k) && d[k] != null)
    .map((k) => h('div', {}, h('span', { class: 'mono' }, k), ': ', showValue(k, d[k])));
}

async function renderChangelog() {
  els.main.replaceChildren(h('section', { class: 'log-pane' }, h('h2', {}, t('ed.log.title')), h('p', { class: 'muted' }, t('ed.loading'))));
  const [log, editors] = await Promise.all([
    supabase.from('change_log').select('*').order('changed_at', { ascending: false }).limit(300),
    supabase.from('editors').select('user_id, display_name'),
  ]);
  if (state.view !== 'changelog') return;
  if (log.error) {
    els.main.replaceChildren(h('section', { class: 'log-pane' }, h('h2', {}, t('ed.log.title')), h('p', { class: 'error' }, friendlyError(log.error))));
    return;
  }
  const who = new Map((editors.data ?? []).map((e) => [e.user_id, e.display_name]));
  const badge = { INSERT: 'added', UPDATE: 'changed', DELETE: 'deleted' }; // css classes
  els.main.replaceChildren(h('section', { class: 'log-pane' },
    h('h2', {}, t('ed.log.title')),
    h('p', { class: 'muted small' }, t('ed.log.latest')),
    log.data.length
      ? h('table', { class: 'list log' },
        h('thead', {}, h('tr', {}, h('th', {}, t('ed.log.when')), h('th', {}, t('ed.log.who')), h('th', {}, t('ed.log.what')), h('th', {}, t('ed.log.details')))),
        h('tbody', {}, ...log.data.map((e) => h('tr', {},
          h('td', { class: 'nowrap' }, new Date(e.changed_at).toLocaleString(locale())),
          h('td', {}, e.changed_by ? (who.get(e.changed_by) ?? t('ed.log.unknown')) : t('ed.log.system')),
          h('td', {},
            h('span', { class: `badge ${badge[e.action]}` }, t(`ed.log.${e.action}`)), ' ',
            TABLE_LABELS[e.table_name] ?? e.table_name, ' ',
            h('b', {}, logTitle(e.table_name, e.new_data ?? e.old_data))),
          h('td', { class: 'details' }, ...logDetails(e))))))
      : h('p', { class: 'muted' }, t('ed.log.none'))));
}

// =====================================================================
// Global keys
// =====================================================================
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.form) {
    e.preventDefault();
    save();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (state.dirty) e.preventDefault();
});

start();
