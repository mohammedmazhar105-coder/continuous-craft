import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { en } from './en.js';
import { hi } from './hi.js';
import { kn } from './kn.js';
import { LANGUAGES, STORAGE_KEY } from './languages.js';

const DICTS = { en, kn, hi };
const DEFAULT_LANG = 'en';

function translate(lang, key) {
  if (typeof key !== 'string') return '';
  const dict = DICTS[lang] || en;
  if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
  if (Object.prototype.hasOwnProperty.call(en, key)) return en[key];
  return key;
}

const I18nContext = createContext({
  lang: DEFAULT_LANG,
  setLang: () => {},
  t: (key) => translate(DEFAULT_LANG, key),
  languages: LANGUAGES,
});

function readStoredLang() {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value && DICTS[value]) return value;
  } catch {
    // Ignore storage errors (private mode, blocked storage).
  }
  return DEFAULT_LANG;
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => (typeof window === 'undefined' ? DEFAULT_LANG : readStoredLang()));

  useEffect(() => {
    const htmlLang = LANGUAGES.find((l) => l.code === lang)?.htmlLang || DEFAULT_LANG;
    document.documentElement.lang = htmlLang;
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors.
    }
  }, [lang]);

  const value = useMemo(() => {
    function t(key) {
      return translate(lang, key);
    }
    function setLang(next) {
      if (DICTS[next]) setLangState(next);
    }
    return { lang, setLang, t, languages: LANGUAGES };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
