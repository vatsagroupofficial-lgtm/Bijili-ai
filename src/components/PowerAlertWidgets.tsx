import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar,
  Check,
  CloudRain,
  Mail,
  MapPin,
  Megaphone,
  Phone,
  Search,
  ThumbsDown,
  X,
  Zap,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type {
  LocalitySearchResult,
  OutageReportSummary,
  PowerNotice,
  WeatherAdvisoryResponse,
} from '../types';
import { formatCountdown, formatScheduleWindow } from './NoticeDetailModal';
import { NoticeTypeIndicator } from './StatusBadge';

// Feature 6: Conditional Red Safety Alert Banner (dismissible per session)
export function SafetyAlertBanner({
  alerts,
  onSelectNotice,
}: {
  alerts: PowerNotice[];
  onSelectNotice: (id: number) => void;
}) {
  const { t } = usePreferences();
  const [dismissedIds, setDismissedIds] = useState<number[]>(() => {
    try {
      const raw = sessionStorage.getItem('bijliai_dismissed_safety');
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });

  const activeAlert = alerts.find((a) => !dismissedIds.includes(a.id));
  if (!activeAlert) return null;

  function dismissAlert(id: number) {
    const next = [...dismissedIds, id];
    setDismissedIds(next);
    try {
      sessionStorage.setItem('bijliai_dismissed_safety', JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  }

  return (
    <div className="bg-red-700 text-white border-b border-red-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 text-xs sm:text-sm">
        <button
          type="button"
          onClick={() => onSelectNotice(activeAlert.id)}
          className="flex items-start sm:items-center gap-2.5 text-left min-w-0 flex-1 hover:underline cursor-pointer"
        >
          <AlertTriangle className="w-4 h-4 text-amber-200 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          <span className="truncate">
            <strong className="font-semibold">
              {t('safetyPrefix')} — {activeAlert.locality}, {activeAlert.district}:
            </strong>{' '}
            {activeAlert.title}. {t('helplinePrefix')}: {activeAlert.helpline}
          </span>
        </button>
        <button
          type="button"
          onClick={() => dismissAlert(activeAlert.id)}
          aria-label="Dismiss safety alert for this session"
          className="p-1 rounded hover:bg-red-800 transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

// Feature 1: Slim Scrolling News Ticker (dismissible, pause on hover, click opens detail)
export function NewsTicker({
  notices,
  onSelectNotice,
  onOpenNoticeBoard,
}: {
  notices: PowerNotice[];
  onSelectNotice: (id: number) => void;
  onOpenNoticeBoard: () => void;
}) {
  const { t, locale } = usePreferences();
  const [hidden, setHidden] = useState(false);

  if (notices.length === 0 || hidden) return null;

  const getDot = (type: PowerNotice['noticeType']) =>
    type === 'emergency' || type === 'safety'
      ? 'bg-red-500'
      : type === 'planned'
        ? 'bg-amber-400'
        : 'bg-blue-400';

  const getShortLabel = (n: PowerNotice) => {
    const start = new Date(n.startsAt);
    const timeLabel = Number.isNaN(start.getTime())
      ? ''
      : start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    const prefix =
      n.noticeType === 'emergency'
        ? 'Emergency'
        : n.noticeType === 'safety'
          ? 'Safety'
          : n.noticeType === 'planned'
            ? 'Planned'
            : 'General';
    return `${prefix}: ${n.locality} (${timeLabel}) — ${n.title}`;
  };

  return (
    <div className="bg-slate-900 dark:bg-[#070D19] text-slate-100 border-b border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-3 py-1.5">
        <button
          type="button"
          onClick={onOpenNoticeBoard}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-300 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('tickerTitle')}</span>
        </button>

        <div className="hidden sm:block flex-1 overflow-hidden ticker-container">
          <div className="ticker-track items-center gap-8 text-xs">
            {[...notices, ...notices].map((n, idx) => (
              <button
                key={`${n.id}-${idx}`}
                type="button"
                onClick={() => onSelectNotice(n.id)}
                className="inline-flex items-center gap-2 text-slate-200 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <span className={`w-2 h-2 rounded-full ${getDot(n.noticeType)}`} aria-hidden="true" />
                <span>{getShortLabel(n)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="sm:hidden flex-1 space-y-1 min-w-0">
          {notices.slice(0, 2).map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => onSelectNotice(n.id)}
              className="w-full flex items-center gap-2 text-left text-[11px] text-slate-200 truncate cursor-pointer"
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getDot(n.noticeType)}`} aria-hidden="true" />
              <span className="truncate">{getShortLabel(n)}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenNoticeBoard}
          className="text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          {t('tickerAllNotices')}
        </button>
        <button
          type="button"
          onClick={() => setHidden(true)}
          aria-label={t('tickerDismiss')}
          className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

// Feature 2: "Aaj Kya Hoga" Today Notices Panel
export function TodayNoticesPanel({
  onSelectNotice,
  onOpenNoticeBoard,
  refreshSignal,
}: {
  onSelectNotice: (id: number) => void;
  onOpenNoticeBoard: () => void;
  refreshSignal: number;
}) {
  const { t, locale, num } = usePreferences();
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [notices, setNotices] = useState<PowerNotice[]>([]);
  const [loading, setLoading] = useState(true);

  const todayIso = new Date().toISOString().slice(0, 10);
  const tomorrowIso = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const dayAfterIso = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);

  useEffect(() => {
    setLoading(true);
    api
      .publicNoticesToday(selectedDate)
      .then((res) => setNotices(res.notices))
      .catch(() => setNotices([]))
      .finally(() => setLoading(false));
  }, [selectedDate, refreshSignal]);

  const formattedHeadingDate = new Date(`${selectedDate}T00:00:00`).toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="w-full rounded-xl bg-white dark:bg-[#111A2E] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1220] flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">{t('todayKicker')}</p>
          <h2 className="text-sm font-bold text-slate-950 dark:text-white font-mono-num">
            {num(formattedHeadingDate)}
          </h2>
        </div>

        <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800 p-0.5 rounded-lg text-[11px]">
          {[
            { label: t('todayTabToday'), val: todayIso },
            { label: t('todayTabTomorrow'), val: tomorrowIso },
            { label: t('todayTabPlus2'), val: dayAfterIso },
          ].map((d) => (
            <button
              key={d.val}
              type="button"
              onClick={() => setSelectedDate(d.val)}
              className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                selectedDate === d.val
                  ? 'bg-white dark:bg-[#111A2E] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-5 py-2 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-[#111A2E] flex items-center justify-between gap-2 text-xs">
        <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('todayPickDate')}</span>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
            className="text-xs font-mono-num text-slate-800 dark:text-slate-200 bg-transparent border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5"
          />
        </label>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
          {num(notices.length)} {t('todayNoticesCount')}
        </span>
      </div>

      <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1 max-h-[300px] overflow-y-auto">
        {loading ? (
          <div className="p-5 space-y-3 animate-pulse">
            <div className="h-4 w-44 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-4 w-60 bg-slate-100 dark:bg-slate-800/70 rounded" />
            <div className="h-4 w-40 bg-slate-200 dark:bg-slate-800 rounded" />
          </div>
        ) : notices.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('todayEmpty')}
          </div>
        ) : (
          notices.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => onSelectNotice(n.id)}
              className="w-full px-5 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer block"
            >
              <div className="flex items-center justify-between gap-2">
                <NoticeTypeIndicator type={n.noticeType} />
                {n.isOngoing && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
                    {t('liveNow')}
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-slate-950 dark:text-slate-100 mt-1 line-clamp-1">{n.title}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {n.locality}, {n.district}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">
                  {new Date(n.startsAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                  {n.endsAt
                    ? ` – ${new Date(n.endsAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`
                    : ''}
                </span>
                {n.affectedConsumers !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">~{num(n.affectedConsumers.toLocaleString())}</span>
                  </>
                )}
              </div>
            </button>
          ))
        )}
      </div>

      <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1220] flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('todaySource')}</span>
        <button
          type="button"
          onClick={onOpenNoticeBoard}
          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{t('todayFullBoard')}</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

// Feature 4: Real-time Outage Countdown Bar
export function OutageCountdown({
  ongoing,
  onSelectNotice,
}: {
  ongoing: PowerNotice[];
  onSelectNotice: (id: number) => void;
}) {
  const { t, num } = usePreferences();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (ongoing.length === 0) return;
    const interval = setInterval(() => setTick((tVal) => tVal + 1), 1000);
    return () => clearInterval(interval);
  }, [ongoing.length]);

  if (ongoing.length === 0) return null;
  const primary = ongoing[0];
  const initialSec = primary.remainingSeconds ?? 0;
  const remainingSec = Math.max(0, initialSec - tick);

  return (
    <section className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <Zap className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          <div>
            <p className="text-xs sm:text-sm font-semibold text-slate-950 dark:text-amber-100">
              {t('countdownTitle')} {primary.locality}, {primary.district}
            </p>
            <p className="text-xs text-slate-600 dark:text-amber-200/80">{primary.title}</p>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right">
            <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">{t('countdownEst')}</p>
            <p className="text-lg font-bold text-slate-950 dark:text-white font-mono-num">
              {num(formatCountdown(remainingSec))}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectNotice(primary.id)}
            className="px-3 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-100 bg-white dark:bg-[#111A2E] border border-amber-300 dark:border-amber-700 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('countdownViewNotice')}
          </button>
        </div>
      </div>
    </section>
  );
}

// Feature 3, 7 & 9 Combined Section
export function OutageToolsSection({
  onSelectNotice,
  onOpenNoticeBoard,
  refreshSignal,
}: {
  onSelectNotice: (id: number) => void;
  onOpenNoticeBoard: () => void;
  refreshSignal: number;
}) {
  const { t, locale, num, showToast } = usePreferences();
  const [query, setQuery] = useState('Patia');
  const [searchResult, setSearchResult] = useState<LocalitySearchResult | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const [subContact, setSubContact] = useState('');
  const [subChannel, setSubChannel] = useState<'email' | 'sms'>('email');
  const [subDone, setSubDone] = useState('');

  const [voteLocality, setVoteLocality] = useState('Patia');
  const [voteSummary, setVoteSummary] = useState<OutageReportSummary | null>(null);
  const [voteBusy, setVoteBusy] = useState(false);
  const [voteFeedback, setVoteFeedback] = useState('');

  const [weather, setWeather] = useState<WeatherAdvisoryResponse | null>(null);

  useEffect(() => {
    setSearchBusy(true);
    api
      .publicSearchLocality(query)
      .then((res) => setSearchResult(res))
      .catch(() => {})
      .finally(() => setSearchBusy(false));
  }, [query, refreshSignal]);

  useEffect(() => {
    api
      .publicOutageReportsSummary(voteLocality)
      .then((res) => setVoteSummary(res))
      .catch(() => {});
  }, [voteLocality, refreshSignal]);

  useEffect(() => {
    api
      .publicWeatherAdvisory()
      .then((res) => setWeather(res))
      .catch(() => {});
  }, []);

  async function handleSubscribe(e: React.FormEvent) {
    e.preventDefault();
    setSubDone('');
    try {
      const res = await api.subscribeNoticeAlert({
        locality: query.trim() || 'Patia',
        contact: subContact,
        channel: subChannel,
      });
      setSubDone(res.message);
      showToast(res.message, 'success');
      setSubContact('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Subscription failed.';
      setSubDone(msg);
      showToast(msg, 'error');
    }
  }

  async function handleVote(hasPower: boolean) {
    setVoteBusy(true);
    setVoteFeedback('');
    try {
      const res = await api.submitOutageReport({
        locality: voteLocality,
        hasPower,
      });
      setVoteSummary(res.summary);
      const msg = hasPower
        ? `Recorded: power is normal in ${res.summary.locality}.`
        : res.summary.clusterTriggered
          ? `Recorded! ${res.summary.noPowerCount} reports in 30 min triggered Community Cluster ${res.summary.clusterCode} & alerted field officers.`
          : `Recorded outage report for ${res.summary.locality}. (${res.summary.noPowerCount}/${res.summary.threshold} reports toward auto-cluster)`;
      setVoteFeedback(msg);
      showToast(msg, hasPower ? 'info' : 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to record vote.';
      setVoteFeedback(msg);
      showToast(msg, 'error');
    } finally {
      setVoteBusy(false);
    }
  }

  return (
    <section
      id="outage-check"
      className="bg-white dark:bg-[#0B1220] border-b border-slate-200 dark:border-slate-800"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-6">
        {weather && weather.advisories.length > 0 && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <CloudRain className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold text-blue-800 dark:text-blue-300">
                  Weather Advisory · {weather.advisories[0].district} ({weather.advisories[0].condition})
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">{weather.advisories[0].message}</p>
              </div>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
              Source: {weather.source}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Feature 3: Locality-wise Outage Search */}
          <div className="lg:col-span-7 p-6 rounded-xl bg-slate-50 dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">{t('areaKicker')}</p>
                <h2 className="text-lg font-bold text-slate-950 dark:text-white">{t('areaTitle')}</h2>
              </div>
              <button
                type="button"
                onClick={onOpenNoticeBoard}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t('areaBrowseAll')}
              </button>
            </div>

            <div className="relative">
              <div className="flex items-center gap-2 bg-white dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 focus-within:ring-2 focus-within:ring-blue-600">
                <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <input
                  value={query}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setShowSuggestions(true);
                  }}
                  placeholder={t('areaPlaceholder')}
                  className="w-full text-sm bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>

              {showSuggestions && searchResult && searchResult.suggestions.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                  {searchResult.suggestions.map((s) => (
                    <button
                      key={`${s.locality}-${s.district}`}
                      type="button"
                      onMouseDown={() => {
                        setQuery(s.locality);
                        setVoteLocality(s.locality);
                        setShowSuggestions(false);
                      }}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                    >
                      <span className="font-medium text-slate-900 dark:text-slate-100">{s.locality}</span>
                      <span className="text-slate-500 dark:text-slate-400">{s.district}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {searchBusy && !searchResult ? (
              <div className="h-24 rounded-lg bg-white dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 animate-pulse" />
            ) : searchResult ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    {t('areaLabel')} <strong className="text-slate-900 dark:text-slate-100">{query || 'Odisha'}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {num(searchResult.notices.length)} {t('areaActiveNotices')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num text-blue-600 dark:text-blue-400 font-medium">
                    {num(searchResult.relatedComplaintCount)} {t('areaRelatedComplaints')} (
                    {num(searchResult.openComplaintCount)} {t('areaOpen')})
                  </span>
                </div>

                {searchResult.notices.length === 0 ? (
                  <div className="p-4 rounded-lg bg-white dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                    {t('areaEmpty')}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {searchResult.notices.slice(0, 3).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => onSelectNotice(n.id)}
                        className="w-full p-3.5 rounded-lg bg-white dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 text-left transition-all hover:-translate-y-px cursor-pointer block"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <NoticeTypeIndicator type={n.noticeType} />
                          <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                            {n.isOngoing
                              ? `Ongoing · ${
                                  n.endsAt
                                    ? new Date(n.endsAt).toLocaleTimeString(locale, {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })
                                    : 'TBD'
                                }`
                              : formatScheduleWindow(n.startsAt, n.endsAt, locale)}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-950 dark:text-slate-100 mt-1">{n.title}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {n.locality}, {n.district}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleSubscribe}
                  className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-2"
                >
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 shrink-0">
                    <Bell className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                    <span>{t('notifyMe')}</span>
                  </div>
                  <select
                    value={subChannel}
                    onChange={(e) => setSubChannel(e.target.value as 'email' | 'sms')}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100"
                  >
                    <option value="email">{t('notifyEmailStub')}</option>
                    <option value="sms">{t('notifySmsStub')}</option>
                  </select>
                  <input
                    required
                    value={subContact}
                    onChange={(e) => setSubContact(e.target.value)}
                    placeholder={subChannel === 'email' ? 'Email' : 'Mobile number'}
                    className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    className="cta-electric px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t('notifySubscribe')}
                  </button>
                </form>
                {subDone && <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">{subDone}</p>}
              </div>
            ) : null}
          </div>

          {/* Feature 7: Community Outage Confirmation */}
          <div className="lg:col-span-5 p-6 rounded-xl bg-slate-50 dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">{t('communityKicker')}</p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('communityLast30')}</span>
              </div>
              <h2 className="text-lg font-bold text-slate-950 dark:text-white">{t('communityTitle')}</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{t('communityDesc')}</p>

              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                <select
                  aria-label="Select locality for community outage check"
                  value={voteLocality}
                  onChange={(e) => setVoteLocality(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100"
                >
                  {[
                    'Patia',
                    'Saheed Nagar',
                    'Rasulgarh',
                    'Jayadev Vihar',
                    'Badambadi',
                    'Buxi Bazaar',
                    'Grand Road',
                    'Ainthapali',
                    'Chhend Colony',
                  ].map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              {voteSummary && (
                <div className="p-3.5 rounded-lg bg-white dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {voteSummary.locality}, {voteSummary.district}
                    </span>
                    <span className="font-mono-num text-red-700 dark:text-red-400 font-semibold">
                      {num(voteSummary.noPowerCount)} {t('communityNoPowerReports')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {num(voteSummary.hasPowerCount)} {t('communityNormalSupply')}
                    </span>
                    <span className="font-mono-num">
                      {t('communityThreshold')} {num(voteSummary.noPowerCount)}/{num(voteSummary.threshold)}
                    </span>
                  </div>
                  {voteSummary.clusterTriggered && (
                    <p className="text-[11px] font-medium text-amber-800 dark:text-amber-400 pt-1">
                      {t('communityClusterActive')} {voteSummary.clusterCode ? `(${voteSummary.clusterCode})` : ''}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={voteBusy}
                  onClick={() => handleVote(false)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <ThumbsDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('voteNoPower')}</span>
                </button>
                <button
                  type="button"
                  disabled={voteBusy}
                  onClick={() => handleVote(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('voteHasPower')}</span>
                </button>
              </div>
              {voteFeedback && (
                <p className="text-xs text-slate-800 dark:text-slate-200 font-medium">{voteFeedback}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// Feature 10: Sticky Compact Helpline Quick Access Bar
export function HelplineBar({ onOpenNoticeBoard }: { onOpenNoticeBoard: () => void }) {
  const { t } = usePreferences();
  return (
    <div className="sticky bottom-0 z-30 bg-[#0B1528] dark:bg-[#070D19] text-slate-200 border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-10 flex items-center justify-between gap-4 text-[11px] sm:text-xs">
        <div className="flex items-center gap-x-4 sm:gap-x-6 overflow-x-auto whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 font-semibold text-white font-mono-num">
            <Phone className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
            <span>1912 (24×7 Toll-Free)</span>
          </span>
          <span className="hidden sm:inline text-slate-500" aria-hidden="true">·</span>
          <span className="hidden sm:inline font-mono-num">WhatsApp Helpdesk: +91-674-2540000 (Demo)</span>
          <span className="hidden md:inline text-slate-500" aria-hidden="true">·</span>
          <span className="hidden md:inline-flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>help@bijliai.demo</span>
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenNoticeBoard}
          className="text-blue-300 hover:text-white font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          {t('navNoticeBoard')} →
        </button>
      </div>
    </div>
  );
}
