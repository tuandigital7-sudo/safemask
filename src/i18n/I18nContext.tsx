import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Language } from '../types';
import { getLanguageMeta, normalizeLanguageCode } from './languages';
import { translations } from './translations';

const LANG_KEY = 'safemask_lang_v1';

interface I18nContextValue {
  lang: Language;
  isRtl: boolean;
  setLang: (lang: Language) => void;
  t: (key: string) => string;
}

function detectInitialLang(): Language {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = normalizeLanguageCode(params.get('lang'));
    if (fromQuery) return fromQuery;

    const saved = normalizeLanguageCode(localStorage.getItem(LANG_KEY));
    if (saved) return saved;

    const browserLang = normalizeLanguageCode(navigator.language);
    if (browserLang) return browserLang;

    return 'en';
  } catch {
    return 'en';
  }
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  isRtl: false,
  setLang: () => {},
  t: (k) => k,
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(detectInitialLang);
  const meta = getLanguageMeta(lang);
  const isRtl = meta.dir === 'rtl';

  const applyDomDirection = (code: Language) => {
    try {
      const m = getLanguageMeta(code);
      document.documentElement.lang = code;
      document.documentElement.dir = m.dir;
    } catch {
      // ignore SSR/test edge
    }
  };

  const setLang = (next: Language) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // ignore
    }
    applyDomDirection(next);
  };

  useEffect(() => {
    applyDomDirection(lang);
  }, [lang]);

  const t = (key: string): string => {
    return translations[lang]?.[key] ?? translations.en[key] ?? key;
  };

  return (
    <I18nContext.Provider value={{ lang, isRtl, setLang, t }}>{children}</I18nContext.Provider>
  );
};

export function useI18n() {
  return useContext(I18nContext);
}
