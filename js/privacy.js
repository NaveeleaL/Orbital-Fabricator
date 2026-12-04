// Privacy page: shows the text in the chosen language, plus the account menu
// so players can log out or delete their account from here as well.
import { getLang, onLangChange, languageSelect, translatePage } from './i18n.js';
import { startAccountUi } from './account-ui.js';

function show() {
  const lang = getLang();
  const articles = [...document.querySelectorAll('article[data-lang]')];
  const match = articles.some((a) => a.dataset.lang === lang) ? lang : 'en';
  for (const a of articles) a.hidden = a.dataset.lang !== match;
}

document.getElementById('lang')?.replaceChildren(languageSelect());
translatePage();
show();
onLangChange(show);
startAccountUi(document.getElementById('account'));
