import { useCallback, useEffect, useState } from 'react';
import { api, getTokenExpiresAtMs, setAuthToken } from './services/api';
import type { AuthUser, CategoryMeta, DistrictCoord, PowerNotice } from './types';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { ConsumerPortal } from './components/ConsumerPortal';
import { ToastContainer } from './components/ElectricityVisuals';
import { LandingPage } from './components/LandingPage';
import { Navbar } from './components/Navbar';
import { NoticeDetailModal } from './components/NoticeDetailModal';
import { NoticesPage } from './components/NoticesPage';
import { OfficerDashboard } from './components/OfficerDashboard';
import { HelplineBar, NewsTicker, SafetyAlertBanner } from './components/PowerAlertWidgets';
import { usePreferences } from './context/PreferencesContext';

function parseRouteFromPath(): { view: 'landing' | 'notices'; noticeId: number | null } {
  const path = window.location.pathname;
  const match = path.match(/^\/notices\/(\d+)\/?$/);
  if (match) {
    return { view: 'notices', noticeId: Number(match[1]) };
  }
  if (path === '/notices' || path === '/notices/') {
    return { view: 'notices', noticeId: null };
  }
  return { view: 'landing', noticeId: null };
}

export function App() {
  const initialRoute = parseRouteFromPath();
  const { t, showToast, triggerBulbFlash } = usePreferences();

  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeView, setActiveView] = useState<'landing' | 'notices' | 'portal'>(initialRoute.view);
  const [selectedNoticeId, setSelectedNoticeId] = useState<number | null>(initialRoute.noticeId);
  const [authModal, setAuthModal] = useState<'login' | 'register' | null>(null);

  const [categories, setCategories] = useState<CategoryMeta[]>([]);
  const [districts, setDistricts] = useState<DistrictCoord[]>([]);

  // Public Power Alerts state
  const [safetyAlerts, setSafetyAlerts] = useState<PowerNotice[]>([]);
  const [tickerNotices, setTickerNotices] = useState<PowerNotice[]>([]);
  const [ongoingOutages, setOngoingOutages] = useState<PowerNotice[]>([]);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [streamReconnecting, setStreamReconnecting] = useState(false);

  const loadPowerAlerts = useCallback(async () => {
    try {
      const [safetyRes, noticesRes, outageRes] = await Promise.all([
        api.publicSafetyAlert(),
        api.publicNotices({ timeframe: 'all' }),
        api.publicOutageStatus(),
      ]);
      setSafetyAlerts(safetyRes.alerts);
      const nonPast = noticesRes.notices.filter((n) => !n.isPast);
      setTickerNotices(nonPast.length > 0 ? nonPast : noticesRes.notices.slice(0, 6));
      setOngoingOutages(outageRes.ongoing);
    } catch {
      // Non-blocking public fetch
    }
  }, []);

  // Restore session seamlessly via httpOnly refresh cookie on initial page load / reload
  useEffect(() => {
    let active = true;
    api.restoreSession().then((res) => {
      if (!active || !res) return;
      setAuthToken(res.token, res.expiresIn);
      setUser(res.user);
      if (initialRoute.view === 'landing' && window.location.pathname === '/') {
        setActiveView('portal');
      }
      showToast(t('sessionRestored'), 'info');
    });
    return () => {
      active = false;
    };
  }, []);

  // Silent background token refresh & expiry warning monitor
  useEffect(() => {
    if (!user) return;
    let warned = false;
    const interval = setInterval(async () => {
      const expMs = getTokenExpiresAtMs();
      if (!expMs) return;
      const remainingMs = expMs - Date.now();
      if (remainingMs < 5 * 60 * 1000) {
        try {
          const refreshed = await api.refreshToken();
          setAuthToken(refreshed.token, refreshed.expiresIn);
          warned = false;
        } catch {
          if (!warned) {
            warned = true;
            showToast(t('sessionExpiringSoon'), 'error');
          }
        }
      }
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, [user, showToast, t]);

  useEffect(() => {
    api
      .meta()
      .then((res) => {
        setCategories(res.categories);
        setDistricts(res.districts);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void loadPowerAlerts();
  }, [loadPowerAlerts, refreshSignal]);

  // Real-time SSE listener for power notices & community outage thresholds
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/public/notices/stream');

    const handleUpdate = () => {
      setStreamReconnecting(false);
      setRefreshSignal((s) => s + 1);
    };
    const handleOpen = () => setStreamReconnecting(false);
    const handleError = () => setStreamReconnecting(true);

    source.addEventListener('notice_update', handleUpdate);
    source.addEventListener('open', handleOpen);
    source.addEventListener('error', handleError);
    return () => {
      source.close();
    };
  }, []);

  // Browser back/forward navigation sync
  useEffect(() => {
    const onPopState = () => {
      const next = parseRouteFromPath();
      setActiveView(next.view);
      setSelectedNoticeId(next.noticeId);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigateToLanding(sectionId?: string) {
    window.history.pushState({}, '', '/');
    setActiveView('landing');
    if (sectionId) {
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function navigateToNotices(noticeId?: number) {
    const nextPath = noticeId ? `/notices/${noticeId}` : '/notices';
    window.history.pushState({}, '', nextPath);
    setActiveView('notices');
    setSelectedNoticeId(noticeId ?? null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openNoticeDetail(id: number) {
    setSelectedNoticeId(id);
  }

  function closeNoticeDetail() {
    setSelectedNoticeId(null);
    if (window.location.pathname.startsWith('/notices/')) {
      window.history.replaceState({}, '', '/notices');
    }
  }

  function handleAuthSuccess(loggedInUser: AuthUser) {
    setUser(loggedInUser);
    setAuthModal(null);
    setActiveView('portal');
    triggerBulbFlash();
    showToast(`Signed in as ${loggedInUser.fullName} (${loggedInUser.role})`, 'success');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // Ignore network error during logout cleanup
    }
    setAuthToken(null);
    setUser(null);
    showToast('Signed out cleanly.', 'info');
    navigateToLanding();
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 transition-colors">
      <ToastContainer />

      {streamReconnecting && (
        <div
          role="status"
          className="bg-amber-600 text-white text-[11px] font-medium text-center py-1 px-4"
        >
          Live updates reconnecting automatically…
        </div>
      )}

      {/* Feature 6: Conditional Red Safety Alert Banner */}
      <SafetyAlertBanner alerts={safetyAlerts} onSelectNotice={openNoticeDetail} />

      {/* Feature 1: Slim Scrolling Power News Ticker */}
      {activeView !== 'portal' && (
        <NewsTicker
          notices={tickerNotices}
          onSelectNotice={openNoticeDetail}
          onOpenNoticeBoard={() => navigateToNotices()}
        />
      )}

      {/* Top Navigation */}
      <Navbar
        user={user}
        activeView={activeView}
        onNavigateLanding={navigateToLanding}
        onNavigateNotices={() => navigateToNotices()}
        onOpenAuth={(mode = 'login') => setAuthModal(mode)}
        onGoToPortal={() => {
          if (user) {
            setActiveView('portal');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            setAuthModal('login');
          }
        }}
        onLogout={() => void handleLogout()}
      />

      <main className="flex-1">
        {activeView === 'portal' && user ? (
          user.role === 'consumer' ? (
            <ConsumerPortal user={user} categories={categories} districts={districts} />
          ) : user.role === 'officer' ? (
            <OfficerDashboard
              user={user}
              categories={categories}
              districts={districts}
              onNoticeChanged={() => setRefreshSignal((s) => s + 1)}
            />
          ) : (
            <AdminDashboard
              user={user}
              districts={districts}
              onNoticeChanged={() => setRefreshSignal((s) => s + 1)}
            />
          )
        ) : activeView === 'notices' ? (
          <NoticesPage
            onBackHome={() => navigateToLanding()}
            onSelectNotice={openNoticeDetail}
            refreshSignal={refreshSignal}
          />
        ) : (
          <LandingPage
            user={user}
            ongoingOutages={ongoingOutages}
            refreshSignal={refreshSignal}
            onOpenAuth={(mode = 'login') => setAuthModal(mode)}
            onGoToPortal={() => setActiveView('portal')}
            onSelectNotice={openNoticeDetail}
            onOpenNoticeBoard={() => navigateToNotices()}
          />
        )}
      </main>

      {/* Feature 10: Sticky Compact Helpline Quick Access Bar */}
      <HelplineBar onOpenNoticeBoard={() => navigateToNotices()} />

      {selectedNoticeId !== null && (
        <NoticeDetailModal noticeId={selectedNoticeId} onClose={closeNoticeDetail} />
      )}

      {authModal && (
        <AuthModal
          initialMode={authModal}
          districts={districts}
          onClose={() => setAuthModal(null)}
          onSuccess={handleAuthSuccess}
        />
      )}
    </div>
  );
}

export default App;
