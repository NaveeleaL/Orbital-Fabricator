// Public fittings: fittings that players have published, as a grid of cards.
// Everyone can look at them (also without login) and copy one into their own
// fittings. Publishing needs the Discord login and a display name
// (player_profiles). The display name is stored once per account, so a new
// name shows up on all of the player's public fittings at once.
//   #public        the overview
//   #public/<id>   one fitting with all its values (a link to share)
// A public fitting is a copy: changes to the player's own fitting only show
// up after "Update publication" in the fitter.
import { h, toast } from '../dom.js';
import { db, imageUrl, picturePath } from '../data.js';
import { supabase } from '../supabase.js';
import { currentUser, onUser, displayName } from '../account.js';
import { loginButton } from '../account-ui.js';
import { t, tName, locale } from '../i18n.js';
import {
  state, ctx, app, byName, icon, newId, dialog, copy, shipSlots,
} from './shared.js';
import { stockOf } from './stock.js';
import { fitView } from './fitter.js';
import { openInFitter } from './ships.js';

const FIELDS = 'id, user_id, source_id, ship_id, name, description, modules, module_off, cargo, created_at, updated_at, author:player_profiles(display_name)';
const PAGE = 1000;
const REFRESH = 60 * 1000; // the overview is loaded again when it is older than this

const pub = {
  list: null,         // all public fittings, newest first (null = not loaded yet)
  loading: null,      // promise while loading
  error: null,
  loadedAt: 0,
  profile: undefined, // own display name: undefined = not loaded, null = none yet, { display_name }
  editor: false,      // editors can remove any public fitting
  open: null,         // id of the fitting shown (#public/<id>)
  query: '',
  shipType: '',
  author: null,       // user id: only this player's fittings
};

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const shipType = (id) => db.ships.find((s) => s.id === id) ?? null;
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const linkTo = (p) => `${location.origin}${location.pathname}#public/${p.id}`;

export const setPublicOpen = (id) => { pub.open = id || null; };
export const publicOpen = () => pub.open;

// ---------------------------------------------------------------------------
// loading
// ---------------------------------------------------------------------------
// Rows come from other players: only known modules, items and ship types are
// kept, in the shapes the fitter expects.
function cleanRow(r, known) {
  const modules = {};
  const off = {};
  for (const [slot, list] of Object.entries(isObj(r.modules) ? r.modules : {})) {
    if (Array.isArray(list)) modules[slot] = list.slice(0, 50).map((x) => (known.has(x) ? x : null));
  }
  for (const [slot, list] of Object.entries(isObj(r.module_off) ? r.module_off : {})) {
    if (Array.isArray(list)) off[slot] = list.slice(0, 50).map((x) => x === true);
  }
  const cargo = {};
  for (const [id, q] of Object.entries(isObj(r.cargo) ? r.cargo : {})) {
    const n = Number(q);
    if (ctx.idx.items.has(Number(id)) && Number.isFinite(n) && n > 0) cargo[Number(id)] = n;
  }
  return {
    id: r.id,
    userId: r.user_id,
    sourceId: r.source_id,
    shipId: shipType(r.ship_id) ? r.ship_id : null,
    name: String(r.name ?? ''),
    description: String(r.description ?? ''),
    author: String(r.author?.display_name ?? '?'),
    modules,
    off,
    cargo,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const knownModules = () => new Set(db.modules.map((m) => m.id));

async function fetchPublic() {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('public_fittings').select(FIELDS)
      .order('updated_at', { ascending: false }).range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

function loadPublic() {
  if (pub.loading) return pub.loading;
  pub.error = null;
  pub.loading = fetchPublic()
    .then((rows) => {
      const known = knownModules();
      pub.list = rows.map((r) => cleanRow(r, known));
      pub.loadedAt = Date.now();
    })
    .catch((e) => {
      console.warn('loading public fittings failed', e);
      pub.error = e.message ?? String(e);
    })
    .finally(() => {
      pub.loading = null;
      app.renderAll();
    });
  return pub.loading;
}

function putLocal(row) {
  const p = cleanRow(row, knownModules());
  pub.list = [p, ...(pub.list ?? []).filter((x) => x.id !== p.id)];
  return p;
}

async function loadProfile(user) {
  const { data, error } = await supabase.from('player_profiles').select('display_name').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  if (currentUser()?.id === user.id) pub.profile = data ?? null;
  return data ?? null;
}

function userChangedPublic(user) {
  pub.profile = undefined;
  pub.editor = false;
  if (!user) return;
  Promise.all([
    loadProfile(user).catch(() => undefined),
    supabase.from('editors').select('role').eq('user_id', user.id).maybeSingle(),
  ]).then(([, editor]) => {
    if (currentUser()?.id !== user.id) return;
    pub.editor = !editor.error && !!editor.data;
    app.renderAll();
  });
}

export function initPublic() {
  onUser(userChangedPublic);
}

// ---------------------------------------------------------------------------
// own fittings: snapshot, publication, display name
// ---------------------------------------------------------------------------
const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : isObj(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
    : JSON.stringify(v ?? null));

// what gets published: one entry per slot, switched off only where a module is fitted
function snapshot(ship, withCargo) {
  const modules = {};
  const off = {};
  for (const slot of shipSlots(ship.shipId)) {
    const list = ship.modules?.[slot.slot_type] ?? [];
    const offList = ship.off?.[slot.slot_type] ?? [];
    modules[slot.slot_type] = Array.from({ length: slot.count }, (_, i) => list[i] ?? null);
    off[slot.slot_type] = Array.from({ length: slot.count }, (_, i) => modules[slot.slot_type][i] != null && !!offList[i]);
  }
  const cargo = withCargo
    ? Object.fromEntries(Object.entries(stockOf(`ship:${ship.id}`)).filter(([, q]) => q > 0).map(([id, q]) => [String(id), Number(q)]))
    : {};
  return { ship_id: ship.shipId, name: ship.name, modules, module_off: off, cargo };
}

export const publicationOf = (ship) => {
  const me = currentUser();
  return (me && pub.list?.find((p) => p.userId === me.id && p.sourceId === ship.id)) || null;
};

function isOutdated(ship, p) {
  const now = snapshot(ship, Object.keys(p.cargo).length > 0);
  return stable([now.ship_id, now.name, now.modules, now.module_off, now.cargo]) !== stable([p.shipId, p.name, p.modules, p.off, p.cargo]);
}

// Discord name as a suggestion (never the e-mail address)
function suggestedName(user) {
  const name = displayName(user);
  return name.includes('@') || name === '?' ? '' : cleanName(name).slice(0, 32);
}

const cleanName = (text) => String(text).replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim();
const validName = (name) => [...name].length >= 2 && [...name].length <= 32;

async function saveDisplayName(user, name) {
  if (pub.profile?.display_name === name) return;
  const { error } = pub.profile
    ? await supabase.from('player_profiles').update({ display_name: name }).eq('user_id', user.id)
    : await supabase.from('player_profiles').insert({ display_name: name });
  if (error) throw error;
  pub.profile = { display_name: name };
  for (const p of pub.list ?? []) if (p.userId === user.id) p.author = name;
}

function problem(e) {
  const text = `${e?.message ?? ''} ${e?.details ?? ''}`;
  if (e?.code === '23505' && text.includes('display_name')) return t('pub.nameTaken');
  if (e?.code === '23505' && text.includes('source')) {
    pub.list = null;
    loadPublic();
    return t('pub.alreadyPublic');
  }
  if (e?.code === '23514' && text.includes('display_name')) return t('pub.nameInvalid');
  if (text.includes('too many public fittings')) return t('pub.limit');
  return t('pub.failed', { error: e?.message ?? e });
}

function nameField(input) {
  return h('label', { class: 'field' },
    h('span', { class: 'muted small' }, t('pub.displayName')),
    input,
    h('span', { class: 'muted small' }, t('pub.displayNameHelp')));
}

// ---------------------------------------------------------------------------
// dialogs: login needed, publish / update, display name
// ---------------------------------------------------------------------------
function loginDialog() {
  const dlg = dialog(h('div', { class: 'dialog-form' },
    h('h2', {}, t('pub.dialogTitle')),
    h('p', {}, t('pub.loginNeeded')),
    h('p', { class: 'muted small' }, t('pub.loginFree')),
    h('div', { class: 'dialog-actions' },
      h('a', { href: 'privacy.html', class: 'small' }, t('account.privacy')),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', onclick: () => dlg.close() }, t('account.cancel')),
      loginButton())));
}

async function publishDialog(ship, existing) {
  const user = currentUser();
  if (!user) {
    loginDialog();
    return;
  }
  if (pub.profile === undefined) {
    try {
      await loadProfile(user);
    } catch (e) {
      toast(problem(e), 'error');
      return;
    }
  }
  const cargoCount = Object.keys(stockOf(`ship:${ship.id}`)).length;
  const nameInput = h('input', { type: 'text', maxlength: 40, autocomplete: 'off', value: pub.profile?.display_name ?? suggestedName(user) });
  const desc = h('textarea', { rows: 4, maxlength: 500, placeholder: t('pub.descriptionPlaceholder') });
  desc.value = existing ? existing.description : (ship.note ?? '');
  const withCargo = h('input', { type: 'checkbox', checked: existing ? Object.keys(existing.cargo).length > 0 : !ship.asStorage });
  const err = h('p', { class: 'error small' });
  const submit = h('button', { type: 'submit', class: 'primary' }, t(existing ? 'pub.update' : 'pub.publish'));

  const send = async (e) => {
    e.preventDefault();
    err.textContent = '';
    const name = cleanName(nameInput.value);
    if (!validName(name)) {
      err.textContent = t('pub.nameInvalid');
      nameInput.focus();
      return;
    }
    submit.disabled = true;
    try {
      await saveDisplayName(user, name);
      const row = { source_id: ship.id, ...snapshot(ship, withCargo.checked), description: desc.value.trim().slice(0, 500) || null };
      const { data, error } = existing
        ? await supabase.from('public_fittings').update(row).eq('id', existing.id).select(FIELDS).single()
        : await supabase.from('public_fittings').insert(row).select(FIELDS).single();
      if (error) throw error;
      putLocal(data);
      dlg.close();
      toast(existing ? t('pub.updatedDone') : t('pub.published', { name: ship.name }));
      app.renderAll();
    } catch (x) {
      err.textContent = problem(x);
      submit.disabled = false;
    }
  };

  const dlg = dialog(h('form', { class: 'dialog-form pub-dialog', onsubmit: send },
    h('h2', {}, t(existing ? 'pub.update' : 'pub.dialogTitle')),
    h('p', { class: 'small' }, t('pub.dialogText')),
    h('div', { class: 'pub-dialog-what' }, icon(shipType(ship.shipId), 'm'), h('div', {},
      h('b', {}, ship.name),
      h('div', { class: 'muted small' }, tName(shipType(ship.shipId))))),
    nameField(nameInput),
    h('label', { class: 'field' }, h('span', { class: 'muted small' }, t('pub.description')), desc),
    cargoCount
      ? h('label', { class: 'check-row small' }, withCargo, t('pub.withCargo', { n: cargoCount }))
      : null,
    err,
    h('div', { class: 'dialog-actions' },
      h('a', { href: 'privacy.html', class: 'small' }, t('account.privacy')),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', onclick: () => dlg.close() }, t('account.cancel')),
      submit)));
  (pub.profile ? desc : nameInput).focus();
}

function nameDialog() {
  const user = currentUser();
  if (!user) return;
  const input = h('input', { type: 'text', maxlength: 40, autocomplete: 'off', value: pub.profile?.display_name ?? suggestedName(user) });
  const err = h('p', { class: 'error small' });
  const save = h('button', { type: 'submit', class: 'primary' }, t('pub.save'));
  const dlg = dialog(h('form', {
    class: 'dialog-form pub-dialog',
    onsubmit: async (e) => {
      e.preventDefault();
      const name = cleanName(input.value);
      if (!validName(name)) {
        err.textContent = t('pub.nameInvalid');
        return;
      }
      save.disabled = true;
      try {
        await saveDisplayName(user, name);
        dlg.close();
        toast(t('pub.nameSaved'));
        app.renderAll();
      } catch (x) {
        err.textContent = problem(x);
        save.disabled = false;
      }
    },
  },
  h('h2', {}, t('pub.nameTitle')),
  nameField(input),
  err,
  h('div', { class: 'dialog-actions' }, h('span', { class: 'spacer' }),
    h('button', { type: 'button', onclick: () => dlg.close() }, t('account.cancel')),
    save)));
  input.focus();
}

// ---------------------------------------------------------------------------
// actions
// ---------------------------------------------------------------------------
async function withdraw(p, moderation = false) {
  const question = moderation ? t('pub.moderateConfirm', { name: p.name, author: p.author }) : t('pub.withdrawConfirm', { name: p.name });
  if (!confirm(question)) return;
  const { data, error } = await supabase.from('public_fittings').delete().eq('id', p.id).select('id');
  if (error || !data?.length) {
    toast(t('pub.failed', { error: error?.message ?? t('pub.notAllowed') }), 'error');
    return;
  }
  pub.list = (pub.list ?? []).filter((x) => x.id !== p.id);
  toast(t(moderation ? 'pub.removed' : 'pub.withdrawn'));
  if (pub.open === p.id) location.hash = 'public';
  else app.renderAll();
}

// a public fitting becomes one of the player's own fittings (works without login)
function copyToMine(p) {
  const ship = {
    id: newId(),
    shipId: p.shipId,
    name: p.name.slice(0, 80),
    note: p.description.replace(/\s*\n\s*/g, ' ').slice(0, 500), // the note is one line
    modules: structuredClone(p.modules),
    off: structuredClone(p.off),
    asStorage: false,
  };
  state.ships.push(ship);
  if (Object.keys(p.cargo).length) state.stock[`ship:${ship.id}`] = { ...p.cargo };
  app.changed();
  toast(t('pub.copied', { name: ship.name }));
  openInFitter(ship);
}

function showAuthor(userId) {
  pub.author = userId;
  pub.query = '';
  pub.shipType = '';
  if (pub.open) location.hash = 'public';
  else app.renderAll();
  window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------------------
// fitter: publish / update / withdraw the fitting that is open
// ---------------------------------------------------------------------------
export function publishBar(ship) {
  if (ship.shipId == null) return null;
  const bar = (cls, ...children) => h('div', { class: `pub-bar${cls ? ` ${cls}` : ''}` }, ...children);
  if (!currentUser()) {
    return bar('',
      h('span', { class: 'muted small grow' }, t('pub.barLoggedOut')),
      h('button', { type: 'button', class: 'small', onclick: loginDialog }, t('pub.publish')));
  }
  if (!pub.list) {
    if (!pub.loading && !pub.error) loadPublic();
    return bar('', h('span', { class: 'muted small grow' }, pub.error ? t('pub.loadError', { error: pub.error }) : t('pub.checking')),
      pub.error ? h('button', { type: 'button', class: 'small', onclick: () => loadPublic() }, t('pub.retry')) : null);
  }
  const p = publicationOf(ship);
  if (!p) {
    return bar('',
      h('span', { class: 'muted small grow' }, t('pub.barPrivate')),
      h('button', { type: 'button', class: 'small', onclick: () => publishDialog(ship, null) }, t('pub.publish')));
  }
  const outdated = isOutdated(ship, p);
  return bar(`is-public${outdated ? ' outdated' : ''}`,
    h('span', { class: 'pub-mark' }, t('pub.isPublic')),
    h('span', { class: 'small grow' }, outdated ? t('pub.outdated') : t('pub.upToDate', { name: p.author, date: fmtDate(p.updatedAt) })),
    h('a', { class: 'button small', href: `#public/${p.id}` }, t('pub.view')),
    h('button', { type: 'button', class: `small${outdated ? ' primary' : ''}`, onclick: () => publishDialog(ship, p) }, t('pub.update')),
    h('button', { type: 'button', class: 'small ghost danger', onclick: () => withdraw(p) }, t('pub.withdraw')));
}

// ---------------------------------------------------------------------------
// tab
// ---------------------------------------------------------------------------
export function renderPublicTab(el) {
  const stale = Date.now() - pub.loadedAt > REFRESH;
  if ((!pub.list || stale) && !pub.loading && !pub.error) loadPublic();
  if (!pub.list) {
    el.replaceChildren(head(), h('div', { class: 'empty card-plain' },
      h('div', { class: 'empty-mark' }, '⬢'),
      pub.error
        ? [h('p', { class: 'error' }, t('pub.loadError', { error: pub.error })),
          h('button', { class: 'primary', onclick: () => loadPublic() }, t('pub.retry'))]
        : h('p', { class: 'muted' }, t('pub.loading'))));
    return;
  }
  if (pub.open) {
    const p = pub.list.find((x) => x.id === pub.open);
    if (p) renderDetail(el, p);
    else {
      el.replaceChildren(h('a', { class: 'pub-back', href: '#public' }, t('pub.back')),
        h('div', { class: 'empty card-plain' }, h('div', { class: 'empty-mark' }, '⬢'), h('p', { class: 'muted' }, t('pub.notFound'))));
    }
    return;
  }
  renderList(el);
}

// title, what the tab is for and the player's display name
function head() {
  const me = currentUser();
  let account;
  if (!me) {
    account = h('div', { class: 'pub-account' }, h('span', { class: 'muted small' }, t('pub.loginHint')), loginButton());
  } else if (pub.profile?.display_name) {
    account = h('div', { class: 'pub-account' },
      h('span', { class: 'small' }, t('pub.youPublishAs'), ' ', h('b', {}, pub.profile.display_name)),
      h('button', { type: 'button', class: 'small ghost', onclick: nameDialog }, t('pub.changeName')));
  } else {
    account = h('div', { class: 'pub-account' }, h('span', { class: 'muted small' }, t('pub.publishHint')));
  }
  return h('section', { class: 'panel pub-head' },
    h('h2', {}, t('pub.title')),
    h('p', { class: 'muted small' }, t('pub.help')),
    account);
}

function matches(p, q) {
  if (pub.author && p.userId !== pub.author) return false;
  if (pub.shipType && String(p.shipId) !== pub.shipType) return false;
  if (!q) return true;
  const type = shipType(p.shipId);
  return [p.name, p.author, type?.name, type?.name_de].some((s) => s && String(s).toLowerCase().includes(q));
}

function renderList(el) {
  const me = currentUser();
  const searching = document.activeElement?.classList.contains('pub-search');
  const list = pub.list;

  const counts = new Map();
  for (const p of list) if (p.shipId != null) counts.set(p.shipId, (counts.get(p.shipId) ?? 0) + 1);
  if (pub.shipType && !counts.has(Number(pub.shipType))) pub.shipType = '';
  const types = [...counts.keys()].map(shipType).sort(byName);

  const search = h('input', {
    type: 'search', class: 'pub-search', value: pub.query, placeholder: t('pub.search'), 'aria-label': t('pub.search'),
  });
  const typeSelect = h('select', { class: 'pub-type', value: pub.shipType, 'aria-label': t('pub.allTypes') },
    h('option', { value: '' }, t('pub.allTypes')),
    ...types.map((type) => h('option', { value: String(type.id) }, `${tName(type)} (${counts.get(type.id)})`)));
  const results = h('div', { class: 'pub-results' });

  const draw = () => {
    const q = pub.query.trim().toLowerCase();
    const shown = list.filter((p) => matches(p, q));
    results.replaceChildren(
      h('p', { class: 'muted small pub-count' }, t('pub.count', { n: shown.length })),
      shown.length
        ? h('div', { class: 'pub-cards' }, ...shown.map((p) => card(p, me)))
        : h('div', { class: 'empty card-plain' }, h('p', { class: 'muted' }, t(list.length ? 'pub.noMatch' : 'pub.none'))),
    );
  };
  search.addEventListener('input', () => {
    pub.query = search.value;
    draw();
  });
  typeSelect.addEventListener('change', () => {
    pub.shipType = typeSelect.value;
    draw();
  });

  const authorName = pub.author ? (list.find((p) => p.userId === pub.author)?.author ?? (pub.author === me?.id ? pub.profile?.display_name : null) ?? '?') : null;
  const mineCount = me ? list.filter((p) => p.userId === me.id).length : 0;
  const tools = h('div', { class: 'pub-tools' },
    search,
    typeSelect,
    pub.author
      ? h('span', { class: 'pub-filter' }, t('pub.byAuthor', { name: authorName }),
        h('button', {
          type: 'button',
          class: 'ghost small',
          title: t('pub.clearAuthor'),
          'aria-label': t('pub.clearAuthor'),
          onclick: () => {
            pub.author = null;
            app.renderAll();
          },
        }, '✕'))
      : null,
    !pub.author && mineCount
      ? h('button', { type: 'button', class: 'small', onclick: () => showAuthor(me.id) }, t('pub.mine', { n: mineCount }))
      : null);

  el.replaceChildren(head(), tools, results);
  draw();
  if (searching) {
    search.focus();
    search.setSelectionRange(search.value.length, search.value.length);
  }
}

function card(p, me) {
  const type = shipType(p.shipId);
  const path = type ? picturePath(type) : null;
  return h('article', { class: 'pub-card' },
    h('div', { class: 'pub-pic' },
      path ? h('img', { src: imageUrl(path), alt: '', loading: 'lazy' }) : h('span', { class: 'pub-pic-mark', 'aria-hidden': 'true' }, '⬢')),
    h('h3', { class: 'pub-name' }, h('a', { href: `#public/${p.id}` }, p.name)),
    h('div', { class: 'pub-by small' },
      h('span', { class: 'muted' }, t('pub.by')),
      h('button', { type: 'button', class: 'pub-author', title: t('pub.byAuthor', { name: p.author }), onclick: () => showAuthor(p.userId) }, p.author),
      me && p.userId === me.id ? h('span', { class: 'kind-badge kind-mine' }, t('pub.yours')) : null),
    h('div', { class: 'muted small' }, type ? [tName(type), type.ship_class].filter(Boolean).join(' · ') : t('ship.none')));
}

function renderDetail(el, p) {
  const me = currentUser();
  const type = shipType(p.shipId);
  const mine = !!me && p.userId === me.id;
  const source = mine ? state.ships.find((s) => s.id === p.sourceId) : null;
  // a copy for the read-only view; the fitter window fills in empty slots
  const ship = { id: `public:${p.id}`, shipId: p.shipId, name: p.name, modules: structuredClone(p.modules), off: structuredClone(p.off) };
  const updated = p.updatedAt && p.createdAt && Math.abs(new Date(p.updatedAt) - new Date(p.createdAt)) > 60 * 1000;

  el.replaceChildren(
    h('a', { class: 'pub-back', href: '#public' }, t('pub.back')),
    h('section', { class: 'panel pub-detail-head' },
      h('div', { class: 'ship-top' },
        type ? icon(type, 'l') : h('span', { class: 'icon icon-l icon-empty' }, '?'),
        h('div', { class: 'grow' },
          h('div', { class: 'ship-title' },
            h('b', { class: 'pub-title' }, p.name),
            mine ? h('span', { class: 'kind-badge kind-mine' }, t('pub.yours')) : null),
          h('div', { class: 'pub-by small' },
            h('span', { class: 'muted' }, t('pub.by')),
            h('button', { type: 'button', class: 'pub-author', title: t('pub.byAuthor', { name: p.author }), onclick: () => showAuthor(p.userId) }, p.author),
            h('span', { class: 'muted' }, '·', ' ', type ? [tName(type), type.ship_class].filter(Boolean).join(' · ') : t('ship.none'))),
          h('div', { class: 'muted small' }, t(updated ? 'pub.updatedOn' : 'pub.publishedOn', { date: fmtDate(updated ? p.updatedAt : p.createdAt) })))),
      p.description ? h('p', { class: 'pub-desc' }, p.description) : null,
      h('div', { class: 'ship-actions' },
        h('button', { type: 'button', class: 'small primary', disabled: p.shipId == null, onclick: () => copyToMine(p) }, t('pub.copyToMine')),
        h('button', { type: 'button', class: 'small', onclick: () => copy(linkTo(p), t('pub.linkCopied')) }, t('pub.copyLink')),
        source ? h('button', { type: 'button', class: 'small', onclick: () => openInFitter(source) }, t('pub.openMine')) : null,
        h('span', { class: 'spacer' }),
        mine ? h('button', { type: 'button', class: 'small ghost danger', onclick: () => withdraw(p) }, t('pub.withdraw')) : null,
        !mine && pub.editor ? h('button', { type: 'button', class: 'small ghost danger', onclick: () => withdraw(p, true) }, t('pub.moderate')) : null),
      h('p', { class: 'muted small' }, t('pub.copyHelp'))),
    p.shipId != null ? fitView(ship, p.cargo) : h('p', { class: 'muted' }, t('pub.unknownShip')),
  );
}
