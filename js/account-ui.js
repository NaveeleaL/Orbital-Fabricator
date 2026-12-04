// Login button / account menu for the top bar (optional Discord login).
import { h, toast } from './dom.js';
import { t, onLangChange } from './i18n.js';
import { initAccount, onUser, currentUser, loginWithDiscord, logout, deleteAccount, displayName, avatarUrl } from './account.js';

export const PRIVACY_URL = 'privacy.html';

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

// mounts the account control into `slot` and keeps it up to date
export async function startAccountUi(slot) {
  showRedirectError();
  await initAccount();
  const render = () => slot.replaceChildren(currentUser() ? accountMenu(currentUser()) : loginButton(t('account.loginShort')));
  onUser(render);
  onLangChange(render);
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
  const name = displayName(user);
  return url
    ? h('img', { class: 'avatar', src: url, alt: '', referrerpolicy: 'no-referrer' })
    : h('span', { class: 'avatar avatar-text' }, name.slice(0, 1).toUpperCase());
}

let closeMenu = null;

function accountMenu(user) {
  const name = displayName(user);
  statusEl = h('p', { class: 'small muted' });
  paintStatus();
  const menu = h('div', { class: 'account-menu', hidden: true },
    h('p', {}, t('account.loggedInAs', { name })),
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
