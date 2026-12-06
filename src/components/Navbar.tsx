import { useEffect, useState } from 'react';
import { Globe, Moon, Sun } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { LANGUAGE_META, type UILanguage } from '../i18n/translations';
import type { AuthUser } from '../types';
import { BulbLogoIcon } from './ElectricityVisuals';

interface NavbarProps {
  user: AuthUser | null;
  activeView: 'landing' | 'notices' | 'portal';
  onNavigateLanding: (sectionId?: string) => void;
  onNavigateNotices: () => void;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onGoToPortal: () => void;
  onLogout: () => void;
}

export function Navbar({
  user,
  activeView,
  onNavigateLanding,
  onNavigateNotices,
  onOpenAuth,
  onGoToPortal,
  onLogout,
}: NavbarProps) {
  const { theme, toggleTheme, lang, setLang, t, bulbLit } = usePreferences();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-40 bg-white/95 dark:bg-[#0B1220]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 transition-all duration-200 ${
        scrolled ? 'shadow-xs' : ''
      }`}
    >
      <div
        className={`max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8 transition-all duration-200 ${
          scrolled ? 'h-12' : 'h-14'
        }`}
      >
        {/* Zone 1: Wordmark + Bulb icon that lights up on hover/success */}
        <button
          type="button"
          onClick={() => onNavigateLanding()}
          className="group inline-flex items-center gap-2 text-xl font-bold tracking-tight text-slate-950 dark:text-slate-100 font-display whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          <BulbLogoIcon lit={bulbLit} className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <span>{t('brandName')}</span>
        </button>

        {/* Zone 2: 4 concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={onNavigateNotices}
            className={`hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded ${
              activeView === 'notices' ? 'text-blue-600 dark:text-blue-400 font-semibold underline' : ''
            }`}
          >
            {t('navNoticeBoard')}
          </button>
          <button
            type="button"
            onClick={() => onNavigateLanding('outage-check')}
            className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            {t('navAreaSearch')}
          </button>
          <button
            type="button"
            onClick={() => onNavigateLanding('live-activity')}
            className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            {t('navLiveActivity')}
          </button>
          <button
            type="button"
            onClick={() => onNavigateLanding('workflow')}
            className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            {t('navHowItWorks')}
          </button>
        </nav>

        {/* Zone 3: Language switcher, dark/light toggle & primary action */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={onNavigateNotices}
            className="md:hidden text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('navNoticesShort')}
          </button>

          <label className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111A2E] text-xs text-slate-700 dark:text-slate-200">
            <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <select
              aria-label="Select UI Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as UILanguage)}
              className="bg-transparent text-xs font-medium focus:outline-none cursor-pointer"
            >
              {Object.entries(LANGUAGE_META).map(([code, meta]) => (
                <option key={code} value={code} className="bg-white dark:bg-[#111A2E] text-slate-900 dark:text-slate-100">
                  {meta.short}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? t('themeLight') : t('themeDark')}
            title={theme === 'dark' ? t('themeLight') : t('themeDark')}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111A2E] text-slate-700 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-transform active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 transition-transform duration-200 rotate-0" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 transition-transform duration-200 rotate-0" aria-hidden="true" />
            )}
          </button>

          {user ? (
            activeView !== 'portal' ? (
              <button
                type="button"
                onClick={onGoToPortal}
                className="cta-electric px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {t('btnOpenWorkspace')}
              </button>
            ) : (
              <button
                type="button"
                onClick={onLogout}
                className="px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {t('btnSignOut')}
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="cta-electric px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-blue-700 dark:hover:bg-blue-500 transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {t('btnSignIn')}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
