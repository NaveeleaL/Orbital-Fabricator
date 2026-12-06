// Optional player login with Discord, shared by all pages.
// The calculator works fully without it; logging in only stores the
// player's own settings in their account.
import { supabase } from './supabase.js';

let current = null;
const listeners = new Set();

// The display name a player chooses (player_profiles). Others only see it on
// fittings the player has published.
//   undefined = not known (not loaded yet, not logged in, or loading failed)
//   null      = logged in, no display name chosen yet
//   { display_name }
let profile;
const profileListeners = new Set();

export const currentUser = () => current;
export const currentProfile = () => profile;

// cb(user | null) - called now and on every login / logout
export function onUser(cb) {
  listeners.add(cb);
  cb(current);
  return () => listeners.delete(cb);
}

// cb(profile) - called now and whenever the display name is loaded or changed
export function onProfile(cb) {
  profileListeners.add(cb);
  cb(profile);
  return () => profileListeners.delete(cb);
}

function setProfile(value) {
  profile = value;
  for (const cb of profileListeners) cb(profile);
}

async function loadProfile(user) {
  const { data, error } = await supabase.from('player_profiles').select('display_name').eq('user_id', user.id).maybeSingle();
  if (current?.id !== user.id) return;
  if (error) {
    console.warn('loading the display name failed', error);
    return;
  }
  setProfile(data ?? null);
}

function setUser(user) {
  if ((user?.id ?? null) === (current?.id ?? null)) {
    current = user;
    return;
  }
  current = user;
  setProfile(undefined);
  for (const cb of listeners) cb(current);
  if (user) loadProfile(user);
}

// saves the display name (first time or changed); throws the database error,
// e.g. code 23505 when another player already uses the name
export async function saveDisplayName(name) {
  const user = current;
  if (!user) throw new Error('not logged in');
  if (profile?.display_name === name) return;
  const update = () => supabase.from('player_profiles').update({ display_name: name }).eq('user_id', user.id);
  let { error } = profile ? await update() : await supabase.from('player_profiles').insert({ display_name: name });
  // the name was there after all (loading it had failed)
  if (error?.code === '23505' && error.message?.includes('pkey')) ({ error } = await update());
  if (error) throw error;
  if (current?.id === user.id) setProfile({ display_name: name });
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
