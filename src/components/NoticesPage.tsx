import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Calendar, Clock, MapPin, Megaphone, Phone, Search, Users } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type { NoticeType, PowerNotice } from '../types';
import { ComplaintMap, type LocalityDensityPoint, type MapComplaintPoint } from './ComplaintMap';
import { CircuitLoader, EmptyPlugState } from './ElectricityVisuals';
import { formatScheduleWindow } from './NoticeDetailModal';
import { NoticeTypeIndicator } from './StatusBadge';

interface NoticesPageProps {
  onBackHome: () => void;
  onSelectNotice: (id: number) => void;
  refreshSignal: number;
}

export function NoticesPage({ onBackHome, onSelectNotice, refreshSignal }: NoticesPageProps) {
  const { t, locale, num } = usePreferences();
  const [notices, setNotices] = useState<PowerNotice[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<PowerNotice[]>([]);
  const [loading, setLoading] = useState(true);

  const [timeframe, setTimeframe] = useState<'all' | 'current' | 'upcoming' | 'past'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | NoticeType>('all');
  const [localityFilter, setLocalityFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.publicNotices({
        timeframe,
        type: typeFilter,
        locality: localityFilter.trim() || undefined,
        date: dateFilter || undefined,
      }),
      api.publicNoticesUpcoming(),
    ])
      .then(([allRes, upRes]) => {
        setNotices(allRes.notices);
        setUpcomingEvents(upRes.notices);
      })
      .catch(() => {
        setNotices([]);
      })
      .finally(() => setLoading(false));
  }, [timeframe, typeFilter, localityFilter, dateFilter, refreshSignal]);

  const mapMarkers: MapComplaintPoint[] = useMemo(
    () =>
      notices.map((n) => ({
        id: n.id,
        complaint_code: `NTC-${String(n.id).padStart(3, '0')}`,
        title: n.title,
        category_slug: n.noticeType,
        priority:
          n.noticeType === 'emergency' || n.noticeType === 'safety'
            ? 'critical'
            : n.noticeType === 'planned'
              ? 'high'
              : 'medium',
        status: n.isOngoing ? 'ongoing' : n.isUpcoming ? 'scheduled' : 'completed',
        district: n.district,
        locality: n.locality,
        latitude: n.latitude,
        longitude: n.longitude,
        is_demo: n.isDemo ? 1 : 0,
      })),
    [notices]
  );

  const mapDensity: LocalityDensityPoint[] = useMemo(() => {
    const grouped = new Map<string, LocalityDensityPoint>();
    for (const n of notices) {
      const key = `${n.locality}|${n.district}`;
      const existing = grouped.get(key);
      const isCrit = n.noticeType === 'emergency' || n.noticeType === 'safety' ? 1 : 0;
      if (existing) {
        existing.total += 1;
        existing.critical_count += isCrit;
      } else {
        grouped.set(key, {
          locality: n.locality,
          district: n.district,
          total: 1,
          critical_count: isCrit,
          latitude: n.latitude,
          longitude: n.longitude,
        });
      }
    }
    return Array.from(grouped.values());
  }, [notices]);

  const generalCamps = useMemo(
    () => upcomingEvents.filter((n) => n.noticeType === 'general').slice(0, 4),
    [upcomingEvents]
  );

  function resetFilters() {
    setTimeframe('all');
    setTypeFilter('all');
    setLocalityFilter('');
    setDateFilter('');
  }

  return (
    <div className="bg-slate-50 dark:bg-[#0B1220] min-h-[calc(100vh-8rem)]">
      <section className="bg-[#071124] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300 hover:text-white mb-4 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('backHome')}</span>
          </button>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-blue-300 mb-1.5">Odisha Public Advisory &amp; Schedule</p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight font-display">
                {t('noticeBoardTitle')}
              </h1>
              <p className="text-sm text-slate-300 mt-1.5 max-w-2xl">{t('noticeBoardSub')}</p>
            </div>
            <div className="text-xs text-slate-300 font-mono-num">
              {num(notices.length)} {t('todayNoticesCount')}
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {generalCamps.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-950 dark:text-white">{t('upcomingCampsTitle')}</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {generalCamps.map((camp) => (
                <button
                  key={camp.id}
                  type="button"
                  onClick={() => onSelectNotice(camp.id)}
                  className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 text-left transition-all hover:-translate-y-px cursor-pointer flex flex-col justify-between"
                >
                  <div>
                    <NoticeTypeIndicator type={camp.noticeType} />
                    <h3 className="text-xs font-bold text-slate-950 dark:text-slate-100 mt-2 line-clamp-2">{camp.title}</h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                      {camp.locality}, {camp.district}
                    </p>
                  </div>
                  <p className="text-[11px] font-mono-num text-blue-600 dark:text-blue-400 mt-3">
                    {formatScheduleWindow(camp.startsAt, camp.endsAt, locale)}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B1220] rounded-lg text-xs">
              {[
                { id: 'all', label: t('filterAll') },
                { id: 'current', label: t('filterCurrent') },
                { id: 'upcoming', label: t('filterUpcoming') },
                { id: 'past', label: t('filterPast') },
              ].map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setTimeframe(tabItem.id as 'all' | 'current' | 'upcoming' | 'past')}
                  className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    timeframe === tabItem.id
                      ? 'bg-white dark:bg-[#111A2E] text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Filter notice type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | NoticeType)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Notice Types</option>
                <option value="emergency">Emergency Outage</option>
                <option value="safety">Safety Alert</option>
                <option value="planned">Planned Maintenance</option>
                <option value="general">General / Camps</option>
              </select>

              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220]">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <input
                  value={localityFilter}
                  onChange={(e) => setLocalityFilter(e.target.value)}
                  placeholder="Filter locality or district..."
                  className="text-xs bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none w-44"
                />
              </div>

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-600 dark:text-slate-300">
                <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="text-xs font-mono-num bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                />
              </label>

              {(localityFilter || dateFilter || typeFilter !== 'all' || timeframe !== 'all') && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline px-2 cursor-pointer"
                >
                  {t('filterReset')}
                </button>
              )}
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            {loading ? (
              <CircuitLoader label={t('loading')} />
            ) : notices.length === 0 ? (
              <EmptyPlugState
                title={t('emptyNoticesTitle')}
                description={t('emptyNoticesDesc')}
                actionLabel={t('filterReset')}
                onAction={resetFilters}
              />
            ) : (
              notices.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNotice(n.id)}
                  className="w-full p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 text-left transition-all hover:-translate-y-px cursor-pointer block space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <NoticeTypeIndicator type={n.noticeType} />
                    <div className="flex items-center gap-2 text-xs">
                      {n.isOngoing && (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-700 dark:text-red-400">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
                          {t('liveNow')}
                        </span>
                      )}
                      {n.isUpcoming && <span className="font-medium text-blue-600 dark:text-blue-400">Upcoming</span>}
                      {n.isPast && <span className="text-slate-500 dark:text-slate-400">Completed</span>}
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-100">{n.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">{n.body}</p>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      {n.locality}, {n.district}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num">
                      <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      {formatScheduleWindow(n.startsAt, n.endsAt, locale)}
                    </span>
                    {n.affectedConsumers !== null && (
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <Users className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        ~{num(n.affectedConsumers.toLocaleString())}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 font-mono-num">
                      <Phone className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      {n.helpline}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">
            <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-slate-950 dark:text-slate-100">{t('affectedMapTitle')}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('affectedMapSub')}</p>
              </div>
              <ComplaintMap markers={mapMarkers} localities={mapDensity} heightClass="h-[420px]" />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Data source: BijliAI Notice Board database · Updates automatically when officers or admins publish or modify notices (does not invent live DISCOM SCADA telemetry).
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
