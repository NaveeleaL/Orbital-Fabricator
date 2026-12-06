// Login button / account menu for the top bar (optional Discord login).
import { h, toast } from './dom.js';
import { t, onLangChange } from './i18n.js';
import {
  initAccount, onUser, onProfile, currentUser, currentProfile, saveDisplayName, loginWithDiscord, logout, deleteAccount, displayName, avatarUrl,
} from './account.js';

export const PRIVACY_URL = 'privacy.html';
const LATER_KEY = 'orbital-fabricator:name-later:'; // + user id: "Later" was clicked in this browser

let statusEl = null;
let status = { text: '', error: false };

// a short line in the account menu, e.g. "Settings saved in your account"
export function setAccountStatus(text, error = false) {
  status = { text, error };
  paintStatus();
}

function paintStatus() {
  if (!statusEl) return;
  statusEl.textContent = status.text;
  statusEl.className = `small ${status.error ? 'error' : 'muted'}`;
  statusEl.hidden = !status.text;
}

// mounts the account control into `slot` and keeps it up to date.
// askName: after the first login, ask the player to choose a display name
export async function startAccountUi(slot, { askName = false } = {}) {
  showRedirectError();
  await initAccount();
  const render = () => slot.replaceChildren(currentUser() ? accountMenu(currentUser()) : loginButton(t('account.loginShort')));
  onUser(render);
  onProfile((profile) => {
    render();
    if (askName && profile === null) askForName();
  });
  onLangChange(render);
}

// ---------------------------------------------------------------------------
// display name
// ---------------------------------------------------------------------------
export const cleanName = (text) => String(text).replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim();
export const validName = (name) => [...name].length >= 2 && [...name].length <= 32;

// the Discord name as a suggestion (never the e-mail address)
export function suggestedName(user) {
  const name = displayName(user);
  return name.includes('@') || name === '?' ? '' : [...cleanName(name)].slice(0, 32).join('');
}

// a readable message for a problem with the display name, null for other errors
export function nameProblem(e) {
  const text = `${e?.message ?? ''} ${e?.details ?? ''}`;
  if (e?.code === '23505' && text.includes('display_name')) return t('account.nameTaken');
  if (e?.code === '23514' && text.includes('display_name')) return t('account.nameInvalid');
  return null;
}

// the player's display name, or the Discord name while none is chosen
export const shownName = (user) => currentProfile()?.display_name || displayName(user);

function askForName() {
  const user = currentUser();
  if (!user || localStorage.getItem(LATER_KEY + user.id) || document.querySelector('dialog.name-dialog')) return;
  displayNameDialog(true);
}

// first = right after the first login (with "Later"), otherwise "change"
export function displayNameDialog(first = false) {
  const user = currentUser();
  if (!user) return;
  const input = h('input', { type: 'text', maxlength: 40, autocomplete: 'off', value: currentProfile()?.display_name ?? suggestedName(user) });
  const err = h('p', { class: 'error small' });
  const save = h('button', { type: 'submit', class: 'primary' }, t('account.save'));
  const cancel = h('button', { type: 'button' }, t(first ? 'account.later' : 'account.cancel'));
  const form = h('form', { class: 'name-form' },
    h('h2', {}, t(first ? 'account.nameFirstTitle' : 'account.nameTitle')),
    first ? h('p', {}, t('account.nameFirstText')) : null,
    h('label', { class: 'name-field' }, h('span', { class: 'muted small' }, t('account.displayName')), input),
    h('p', { class: 'muted small' }, t('account.nameHelp')),
    err,
    h('div', { class: 'account-actions' }, cancel, save));
  const dlg = h('dialog', { class: 'dialog name-dialog' }, form);
  cancel.onclick = () => {
    if (first) localStorage.setItem(LATER_KEY + user.id, '1');
    dlg.close();
  };
  dlg.addEventListener('cancel', () => {
    if (first) localStorage.setItem(LATER_KEY + user.id, '1');
  });
  dlg.addEventListener('close', () => dlg.remove());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const name = cleanName(input.value);
    if (!validName(name)) {
      err.textContent = t('account.nameInvalid');
      input.focus();
      return;
    }
    save.disabled = true;
    try {
      await saveDisplayName(name);
      dlg.close();
      toast(t('account.nameSaved', { name }));
    } catch (x) {
      err.textContent = nameProblem(x) ?? t('account.nameFailed', { error: x.message ?? x });
      save.disabled = false;
    }
  });
  document.body.append(dlg);
  dlg.showModal();
  input.focus();
  input.select();
}

export function loginButton(label = t('account.login')) {
  return h('button', {
    type: 'button',
    class: 'discord-login',
    title: t('account.optionalHint'),
    onclick: async (e) => {
      e.currentTarget.disabled = true;
      const { error } = await loginWithDiscord();
      if (error) {
        e.currentTarget.disabled = false;
        toast(t('account.loginFailed', { error: error.message }), 'error');
      }
    },
  }, label);
}

function avatar(user) {
  const url = avatarUrl(user);
  const name = shownName(user);
  return url
    ? h('img', { class: 'avatar', src: url, alt: '', referrerpolicy: 'no-referrer' })
    : h('span', { class: 'avatar avatar-text' }, name.slice(0, 1).toUpperCase());
}

let closeMenu = null;

function accountMenu(user) {
  const name = shownName(user);
  const profile = currentProfile();
  statusEl = h('p', { class: 'small muted' });
  paintStatus();
  const menu = h('div', { class: 'account-menu', hidden: true },
    h('p', {}, t('account.loggedInAs', { name: displayName(user) })),
    // undefined: display names are not available (e.g. not loaded)
    profile !== undefined
      ? h('div', { class: 'account-name-row' },
        h('span', { class: 'small' }, profile ? [t('account.displayName'), ': ', h('b', {}, profile.display_name)] : h('span', { class: 'muted' }, t('account.noName'))),
        h('button', { type: 'button', class: 'small', onclick: () => { menu.hidden = true; displayNameDialog(); } }, t(profile ? 'account.changeName' : 'account.chooseName')))
      : null,
    statusEl,
    h('a', { href: PRIVACY_URL, class: 'small' }, t('account.privacy')),
    h('div', { class: 'account-actions' },
      h('button', {
        type: 'button',
        onclick: async () => {
          await logout();
          toast(t('account.loggedOut'));
        },
      }, t('account.logout')),
      h('button', { type: 'button', class: 'danger', onclick: () => { menu.hidden = true; confirmDelete(); } }, t('account.delete'))));
  const btn = h('button', {
    type: 'button',
    class: 'account-btn',
    'aria-haspopup': 'true',
    onclick: (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    },
  }, avatar(user), h('span', { class: 'account-name' }, name));
  const wrap = h('div', { class: 'account' }, btn, menu);
  if (closeMenu) document.removeEventListener('click', closeMenu);
  closeMenu = (e) => {
    if (!wrap.contains(e.target)) menu.hidden = true;
  };
  document.addEventListener('click', closeMenu);
  return wrap;
}

function confirmDelete() {
  const err = h('p', { class: 'error small' });
  const yes = h('button', { type: 'button', class: 'danger' }, t('account.deleteConfirm'));
  const no = h('button', { type: 'button' }, t('account.cancel'));
  const dlg = h('dialog', { class: 'dialog' },
    h('h2', {}, t('account.deleteTitle')),
    h('p', {}, t('account.deleteText')),
    err,
    h('div', { class: 'account-actions' }, no, yes));
  no.onclick = () => dlg.close();
  dlg.addEventListener('close', () => dlg.remove());
  yes.onclick = async () => {
    yes.disabled = true;
    no.disabled = true;
    try {
      await deleteAccount();
      dlg.close();
      toast(t('account.deleted'));
    } catch (e) {
      err.textContent = t('account.deleteFailed', { error: e.message ?? e });
      yes.disabled = false;
      no.disabled = false;
    }
  };
  document.body.append(dlg);
  dlg.showModal();
}

// Discord / Supabase send errors back in the address (e.g. "access_denied")
function showRedirectError() {
  const q = new URLSearchParams(location.search);
  const hq = new URLSearchParams(location.hash.slice(1));
  const msg = q.get('error_description') ?? hq.get('error_description') ?? q.get('error') ?? hq.get('error');
  if (!msg) return;
  for (const k of ['error', 'error_code', 'error_description']) q.delete(k);
  history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : ''));
  setTimeout(() => toast(t('account.loginFailed', { error: msg }), 'error'), 300);
}
