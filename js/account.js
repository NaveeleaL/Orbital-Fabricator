// Optional player login with Discord, shared by all pages.
// The calculator works fully without it; logging in only stores the
// player's own settings in their account.
import { supabase } from './supabase.js';

let current = null;
const listeners = new Set();

export const currentUser = () => current;

// cb(user | null) – called now and on every login / logout
export function onUser(cb) {
  listeners.add(cb);
  cb(current);
  return () => listeners.delete(cb);
}

function setUser(user) {
  if ((user?.id ?? null) === (current?.id ?? null)) {
    current = user;
    return;
  }
  current = user;
  for (const cb of listeners) cb(current);
}

export async function initAccount() {
  const { data: { session } } = await supabase.auth.getSession();
  setUser(session?.user ?? null);
  supabase.auth.onAuthStateChange((_event, s) => setUser(s?.user ?? null));
}

// back to the page the player is on (without the #… part)
export function loginWithDiscord() {
  return supabase.auth.signInWithOAuth({
    provider: 'discord',
    options: { redirectTo: location.origin + location.pathname, scopes: 'identify email' },
  });
}

export function logout() {
  return supabase.auth.signOut();
}

// deletes the account and all player data in the database
export async function deleteAccount() {
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' });
}

export function displayName(user) {
  const m = user?.user_metadata ?? {};
  return m.custom_claims?.global_name || m.full_name || m.name || m.user_name || user?.email || '?';
}

export function avatarUrl(user) {
  const url = user?.user_metadata?.avatar_url;
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}
