import { useEffect, useState } from 'react';
import { Bell, Clock, MapPin, Phone, Users, X } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type { PowerNotice } from '../types';
import { CATEGORY_LABELS, NoticeTypeIndicator, StatusIndicator } from './StatusBadge';

interface NoticeDetailModalProps {
  noticeId: number;
  onClose: () => void;
}

export function formatScheduleWindow(startsAt: string, endsAt: string | null, locale = 'en-IN'): string {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return startsAt;
  const dateStr = start.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' });
  const startTime = start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (!endsAt) return `${dateStr} · From ${startTime}`;
  const end = new Date(endsAt);
  const endTime = Number.isNaN(end.getTime())
    ? endsAt
    : end.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return `${dateStr} · ${startTime} – ${endTime}`;
}

export function formatCountdown(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export function NoticeDetailModal({ noticeId, onClose }: NoticeDetailModalProps) {
  const { locale, num, showToast } = usePreferences();
  const [notice, setNotice] = useState<PowerNotice | null>(null);
  const [related, setRelated] = useState<
    Array<{
      complaint_code: string;
      category_slug: string;
      priority: string;
      status: string;
      locality: string;
      district: string;
      created_at: string;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [remaining, setRemaining] = useState<number | null>(null);

  const [contact, setContact] = useState('');
  const [channel, setChannel] = useState<'email' | 'sms'>('email');
  const [subMessage, setSubMessage] = useState('');
  const [subBusy, setSubBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    api
      .publicNoticeDetail(noticeId)
      .then((res) => {
        setNotice(res.notice);
        setRelated(res.relatedComplaints);
        setRemaining(res.notice.remainingSeconds);
        setError('');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load notice details.');
      })
      .finally(() => setLoading(false));
  }, [noticeId]);

  useEffect(() => {
    if (remaining === null || remaining <= 0) return;
    const timer = setInterval(() => {
      setRemaining((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [remaining !== null]);

  async function handleSubscribe(e: React.FormEvent) {
    e.preventDefault();
    if (!notice) return;
    setSubBusy(true);
    setSubMessage('');
    try {
      const res = await api.subscribeNoticeAlert({
        locality: notice.locality,
        district: notice.district,
        contact,
        channel,
      });
      setSubMessage(res.message);
      showToast(res.message, 'success');
      setContact('');
    } catch (err) {
      setSubMessage(err instanceof Error ? err.message : 'Unable to save alert subscription.');
    } finally {
      setSubBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111A2E] rounded-xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1220] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">BijliAI Power Notice Detail</p>
            <h2 className="text-base font-bold text-slate-950 dark:text-slate-100 truncate">
              {notice ? notice.title : 'Loading Notice...'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notice detail"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 max-h-[82vh] overflow-y-auto space-y-5">
          {loading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-20 w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
            </div>
          ) : error || !notice ? (
            <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {error || 'Notice unavailable.'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                <NoticeTypeIndicator type={notice.noticeType} />
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                  <MapPin className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  {notice.locality}, {notice.district}
                </span>
                {notice.isOngoing && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-red-700 dark:text-red-400">Ongoing Now</span>
                  </>
                )}
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                    <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                    <span className="font-mono-num">{formatScheduleWindow(notice.startsAt, notice.endsAt, locale)}</span>
                  </span>
                  {remaining !== null && notice.isOngoing && (
                    <span className="text-xs font-semibold text-amber-800 dark:text-amber-400 font-mono-num">
                      Est. restoration in {num(formatCountdown(remaining))}
                    </span>
                  )}
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{notice.body}</p>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                  {notice.affectedConsumers !== null && (
                    <span className="inline-flex items-center gap-1.5 font-mono-num">
                      <Users className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      Approx. {num(notice.affectedConsumers.toLocaleString())} consumers affected
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 font-mono-num">
                    <Phone className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    24×7 Helpline: {notice.helpline}
                  </span>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  Related Grievances Logged in {notice.locality} ({num(related.length)})
                </h3>
                {related.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No active grievances logged from {notice.locality} yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {related.map((r) => (
                      <div key={r.complaint_code} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">{r.complaint_code}</span>
                          <span className="mx-2 text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                          <span className="text-slate-700 dark:text-slate-300">
                            {CATEGORY_LABELS[r.category_slug] || r.category_slug}
                          </span>
                        </div>
                        <StatusIndicator status={r.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleSubscribe}
                className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1220] space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Notify me for updates in {notice.locality}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as 'email' | 'sms')}
                    className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111A2E] text-slate-900 dark:text-slate-100"
                  >
                    <option value="email">Email Alert (Stub)</option>
                    <option value="sms">SMS Alert (Stub)</option>
                  </select>
                  <input
                    required
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder={channel === 'email' ? 'you@example.com' : '10-digit mobile number'}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111A2E] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={subBusy}
                    className="cta-electric px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {subBusy ? 'Saving...' : 'Notify Me'}
                  </button>
                </div>
                {subMessage && <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">{subMessage}</p>}
              </form>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                Source: BijliAI Notice Board · Posted by {notice.postedByName} ·{' '}
                {notice.isDemo ? 'Demonstration deployment record' : 'Official notice record'}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
