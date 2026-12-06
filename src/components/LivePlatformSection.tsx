import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertTriangle, CheckCircle2, Clock, Radio, RefreshCw } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type { PublicLiveEvent, PublicLiveMapMarker, PublicLiveStats } from '../types';
import { ComplaintMap } from './ComplaintMap';
import { CATEGORY_LABELS } from './StatusBadge';

export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = '',
}: {
  value: number;
  decimals?: number;
  suffix?: string;
}) {
  const { num } = usePreferences();
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const start = prevRef.current;
    const end = value;
    if (start === end) {
      setDisplay(end);
      return;
    }

    let rafId = 0;
    const duration = 550;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      const next = start + (end - start) * eased;
      setDisplay(next);
      if (elapsed < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = end;
        setDisplay(end);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value]);

  const formatted = decimals > 0 ? display.toFixed(decimals) : Math.round(display).toLocaleString();
  return (
    <span className="font-mono-num tabular-nums">
      {num(formatted)}
      {suffix}
    </span>
  );
}

function formatRelativeTime(ts: string): string {
  const parsed = Date.parse(ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z');
  if (Number.isNaN(parsed)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function getEventDotClass(type: PublicLiveEvent['type']): string {
  switch (type) {
    case 'complaint_resolved':
      return 'bg-emerald-500';
    case 'complaint_created':
      return 'bg-blue-600';
    case 'sla_escalated':
    case 'complaint_reopened':
      return 'bg-amber-500';
    default:
      return 'bg-slate-400';
  }
}

export function LivePlatformSection() {
  const { t, theme, num, locale } = usePreferences();
  const isDark = theme === 'dark';

  const [stats, setStats] = useState<PublicLiveStats | null>(null);
  const [markers, setMarkers] = useState<PublicLiveMapMarker[]>([]);
  const [events, setEvents] = useState<PublicLiveEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [streamState, setStreamState] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [tickNow, setTickNow] = useState(() => Date.now());

  const fetchSnapshot = useCallback(
    async (includeFeed = false) => {
      try {
        const [statsRes, mapRes, feedRes] = await Promise.all([
          api.publicLiveStats(),
          api.publicLiveMap(),
          includeFeed ? api.publicLiveFeedSnapshot() : Promise.resolve(null),
        ]);
        setStats(statsRes);
        setMarkers(mapRes.markers);
        if (feedRes) {
          setEvents((prev) => {
            const merged = [...prev];
            const existingIds = new Set(merged.map((e) => e.id));
            for (const item of feedRes.events) {
              if (!existingIds.has(item.id)) {
                merged.push(item);
                existingIds.add(item.id);
              }
            }
            return merged.slice(0, 14);
          });
        }
        setLastUpdated(
          new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        );
        setError('');
      } catch {
        setError('Live platform metrics temporarily unavailable.');
      } finally {
        setLoading(false);
      }
    },
    [locale]
  );

  useEffect(() => {
    void fetchSnapshot(true);
    const pollInterval = setInterval(() => {
      void fetchSnapshot(streamState !== 'live');
    }, 10000);
    const clockInterval = setInterval(() => {
      setTickNow(Date.now());
    }, 15000);
    return () => {
      clearInterval(pollInterval);
      clearInterval(clockInterval);
    };
  }, [fetchSnapshot, streamState]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      setStreamState('reconnecting');
      return;
    }

    const source = new EventSource('/api/public/live-feed');

    source.onopen = () => {
      setStreamState('live');
    };

    source.addEventListener('init', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as { events?: PublicLiveEvent[] };
        if (Array.isArray(parsed.events) && parsed.events.length > 0) {
          setEvents(parsed.events.slice(0, 14));
          setStreamState('live');
        }
      } catch {
        // Ignore
      }
    });

    source.addEventListener('activity', (evt) => {
      try {
        const item = JSON.parse((evt as MessageEvent).data) as PublicLiveEvent;
        setEvents((prev) => {
          const filtered = prev.filter((e) => e.id !== item.id);
          return [item, ...filtered].slice(0, 14);
        });
        setStreamState('live');
        void fetchSnapshot(false);
      } catch {
        // Ignore
      }
    });

    source.onerror = () => {
      setStreamState('reconnecting');
    };

    return () => {
      source.close();
    };
  }, [fetchSnapshot]);

  const categoryChartData =
    stats?.byCategory.map((item) => ({
      name: CATEGORY_LABELS[item.category] || item.category.replace(/_/g, ' '),
      count: item.count,
    })) || [];

  void tickNow;

  return (
    <section
      id="live-activity"
      className="bg-slate-50 dark:bg-[#0B1220] border-b border-slate-200 dark:border-slate-800"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 mb-1.5">{t('liveKicker')}</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
              {t('liveTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">{t('liveSubhead')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200">
              {streamState === 'live' ? (
                <>
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">{t('liveBadge')}</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span>{t('liveStreamActive')}</span>
                </>
              ) : streamState === 'connecting' ? (
                <>
                  <Radio className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <span>{t('liveConnecting')}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span className="text-amber-700 dark:text-amber-400 font-medium">{t('liveReconnecting')}</span>
                </>
              )}
            </div>
            {lastUpdated && (
              <span className="text-slate-500 dark:text-slate-400 font-mono-num">
                {num(lastUpdated)}
              </span>
            )}
          </div>
        </div>

        {error && !stats && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-sm flex items-center gap-2.5 mb-6">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading && !stats ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 animate-pulse"
              >
                <div className="h-3 w-24 bg-slate-200 dark:bg-slate-800 rounded mb-3" />
                <div className="h-8 w-16 bg-slate-200 dark:bg-slate-800 rounded mb-2" />
                <div className="h-3 w-32 bg-slate-100 dark:bg-slate-800/70 rounded" />
              </div>
            ))}
          </div>
        ) : stats ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 transition-transform hover:-translate-y-px">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('heroStatTotal')}</p>
              <p className="text-3xl font-bold text-slate-950 dark:text-white mt-2">
                <AnimatedNumber value={stats.totalComplaints} />
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                {num(stats.liveCount)} live · {num(stats.demoCount)} sample
              </p>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 transition-transform hover:-translate-y-px">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('heroStatResolvedToday')}</p>
              <p className="text-3xl font-bold text-emerald-700 dark:text-emerald-400 mt-2">
                <AnimatedNumber value={stats.resolvedToday} />
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                {num(stats.resolvedTotal)} resolved total
              </p>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 transition-transform hover:-translate-y-px">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('heroStatActiveNow')}</p>
              <p className="text-3xl font-bold text-amber-700 dark:text-amber-400 mt-2">
                <AnimatedNumber value={stats.activeComplaints} />
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Submitted or in inspection</p>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 transition-transform hover:-translate-y-px">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('heroStatRate')}</p>
              <p className="text-3xl font-bold text-blue-700 dark:text-blue-400 mt-2">
                <AnimatedNumber value={stats.resolutionRatePct} suffix="%" />
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Verified closures / logged</p>
            </div>

            <div className="col-span-2 lg:col-span-1 p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 transition-transform hover:-translate-y-px">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Avg. Resolution Time</p>
              <p className="text-3xl font-bold text-slate-950 dark:text-white mt-2">
                <AnimatedNumber value={stats.avgResolutionHours} decimals={1} suffix="h" />
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Mean turnaround in hours</p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
          <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1220] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t('liveFeedTitle')}</h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('liveFeedSub')}</span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
              {events.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t('liveFeedWaiting')}
                </div>
              ) : (
                events.map((evt, index) => (
                  <div
                    key={evt.id}
                    className={`px-5 py-3.5 transition-colors ${
                      index === 0 ? 'bg-blue-50/40 dark:bg-blue-950/25' : 'bg-white dark:bg-[#111A2E]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${getEventDotClass(evt.type)}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug">
                          {evt.summaryText}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono-num text-slate-700 dark:text-slate-300">{evt.complaintCode}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{evt.priority} priority</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {formatRelativeTime(evt.timestamp)}
                          </span>
                          {evt.isDemo && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-400 dark:text-slate-500">Demo record</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            <ComplaintMap markers={markers} heightClass="h-[340px]" />
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t('liveCategoryTitle')}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('liveCategorySub')}</p>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Refreshed every 10s &amp; on live events</span>
            </div>
          </div>

          <div className="h-56 w-full">
            {categoryChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryChartData} layout="vertical" margin={{ left: 12, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e293b' : '#e2e8f0'} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#475569' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={145}
                    tick={{ fontSize: 11, fill: isDark ? '#cbd5e1' : '#334155' }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#111A2E' : '#ffffff',
                      borderColor: isDark ? '#334155' : '#e2e8f0',
                      color: isDark ? '#e2e8f0' : '#0f172a',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Complaints" fill={isDark ? '#3b82f6' : '#1d4ed8'} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No category counts recorded yet.
              </div>
            )}
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400 text-center">{t('liveDisclaimer')}</p>
      </div>
    </section>
  );
}
