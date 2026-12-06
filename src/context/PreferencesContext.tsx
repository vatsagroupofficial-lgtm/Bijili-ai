import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { formatDigits, LANGUAGE_META, translate, type TranslationKey, type UILanguage } from '../i18n/translations';

export type ToastType = 'success' | 'info' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

interface PreferencesContextValue {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  lang: UILanguage;
  setLang: (next: UILanguage) => void;
  localizeDigits: boolean;
  setLocalizeDigits: (val: boolean) => void;
  t: (key: TranslationKey) => string;
  num: (val: string | number) => string;
  locale: string;
  bulbLit: boolean;
  triggerBulbFlash: () => void;
  toasts: ToastItem[];
  showToast: (message: string, type?: ToastType) => void;
  dismissToast: (id: string) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function readInitialLanguage(): UILanguage {
  try {
    const ls = localStorage.getItem('bijliai_lang');
    if (ls === 'en' || ls === 'hi' || ls === 'or') return ls;
    const match = document.cookie.match(/(?:^|;\s*)bijliai_lang=(en|hi|or)/);
    if (match) return match[1] as UILanguage;
  } catch {
    // Ignore storage error
  }
  return 'en';
}

function readInitialTheme(): 'light' | 'dark' {
  try {
    if (document.documentElement.classList.contains('dark')) return 'dark';
    const saved = localStorage.getItem('bijliai_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore
  }
  return 'light';
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>(readInitialTheme);
  const [lang, setLangState] = useState<UILanguage>(readInitialLanguage);
  const [localizeDigits, setLocalizeDigits] = useState(false);
  const [bulbLit, setBulbLit] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('bijliai_theme', theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setLang = useCallback((next: UILanguage) => {
    setLangState(next);
    try {
      localStorage.setItem('bijliai_lang', next);
      document.cookie = `bijliai_lang=${next}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // Ignore
    }
  }, []);

  const t = useCallback((key: TranslationKey) => translate(lang, key), [lang]);
  const num = useCallback(
    (val: string | number) => formatDigits(val, lang, localizeDigits),
    [lang, localizeDigits]
  );

  const triggerBulbFlash = useCallback(() => {
    setBulbLit(true);
    setTimeout(() => setBulbLit(false), 1800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
      setTimeout(() => {
        dismissToast(id);
      }, 4200);
    },
    [dismissToast]
  );

  return (
    <PreferencesContext.Provider
      value={{
        theme,
        toggleTheme,
        lang,
        setLang,
        localizeDigits,
        setLocalizeDigits,
        t,
        num,
        locale: LANGUAGE_META[lang].locale,
        bulbLit,
        triggerBulbFlash,
        toasts,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used inside PreferencesProvider');
  }
  return ctx;
}
