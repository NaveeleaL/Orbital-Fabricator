// Interface translations. The texts live in js/lang/<code>.js; English is
// the fallback for anything a language does not translate (yet).
//
// Game data has its own translations in the database: a row's `name_de`
// column is shown instead of `name` when German is selected (see tName).
import en from './lang/en.js';
import de from './lang/de.js';

export const LANGS = { en: 'English', de: 'Deutsch' };
const STRINGS = { en, de };
const LOCALES = { en: 'en-US', de: 'de-DE' };
const STORE_KEY = 'orbital-fabricator:lang';
const listeners = [];

function detect() {
  const fromUrl = new URLSearchParams(location.search).get('lang');
  if (fromUrl && LANGS[fromUrl]) return fromUrl;
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved && LANGS[saved]) return saved;
  } catch {
    /* storage blocked */
  }
  const browser = (navigator.languages ?? [navigator.language]).map((l) => String(l).slice(0, 2).toLowerCase());
  return browser.find((l) => LANGS[l]) ?? 'en';
}

let lang = detect();

export const getLang = () => lang;
export const locale = () => LOCALES[lang];

export function setLang(code) {
  if (!LANGS[code] || code === lang) return;
  lang = code;
  try {
    localStorage.setItem(STORE_KEY, code);
  } catch {
    /* storage blocked */
  }
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', code);
    history.replaceState(null, '', url);
  }
  translatePage();
  for (const fn of listeners) fn(code);
}

export const onLangChange = (fn) => listeners.push(fn);

// t('trips', { n: 3 }) → "3 trips". A key ending in "_one" is used when n === 1.
export function t(key, params = {}) {
  const pick = (dict) => (params.n === 1 && dict[`${key}_one`] != null ? dict[`${key}_one`] : dict[key]);
  const s = pick(STRINGS[lang]) ?? pick(en) ?? key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (params[k] != null ? String(params[k]) : m));
}

// Display name of a game-data row (item, facility, ship, module, list value …)
export function tName(row) {
  if (!row) return '';
  if (lang === 'de' && row.name_de && String(row.name_de).trim()) return row.name_de;
  return row.name;
}

// Static texts in the HTML: <span data-i18n="key">, data-i18n-title, data-i18n-placeholder
export function translatePage(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-content]')) el.content = t(el.dataset.i18nContent);
  if (document.body?.dataset.i18nDoctitle) document.title = t(document.body.dataset.i18nDoctitle);
}

// <select> for the top bar
export function languageSelect() {
  const sel = document.createElement('select');
  sel.className = 'lang-select';
  sel.setAttribute('aria-label', 'Language / Sprache');
  for (const [code, label] of Object.entries(LANGS)) sel.add(new Option(label, code));
  sel.value = lang;
  sel.addEventListener('change', () => setLang(sel.value));
  onLangChange((code) => { sel.value = code; });
  return sel;
}
