import { useEffect, useState } from 'react';
import { Edit2, Megaphone, Plus, Trash2, X } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type { DistrictCoord, NoticeType } from '../types';
import { ConfirmModal } from './ConfirmModal';
import { NoticeTypeIndicator } from './StatusBadge';

interface NoticeManagerPanelProps {
  districts: DistrictCoord[];
  onNoticeChanged?: () => void;
}

interface RawAdminNotice {
  id: number;
  title: string;
  body: string;
  notice_type: NoticeType;
  locality: string;
  district: string;
  starts_at: string;
  ends_at: string | null;
  affected_consumers: number | null;
  helpline: string;
  is_active: number;
  is_demo: number;
  posted_by_name?: string;
}

function toLocalDatetimeInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const tzOffset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffset).toISOString().slice(0, 16);
}

export function NoticeManagerPanel({ districts, onNoticeChanged }: NoticeManagerPanelProps) {
  const { showToast, locale } = usePreferences();
  const [notices, setNotices] = useState<RawAdminNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingDeactivate, setPendingDeactivate] = useState<RawAdminNotice | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [noticeType, setNoticeType] = useState<NoticeType>('planned');
  const [locality, setLocality] = useState('Patia');
  const [district, setDistrict] = useState(districts[0]?.name || 'Khordha (Bhubaneswar)');
  const [startsAt, setStartsAt] = useState(() => toLocalDatetimeInput(new Date().toISOString()));
  const [endsAt, setEndsAt] = useState(() => toLocalDatetimeInput(new Date(Date.now() + 3 * 3600000).toISOString()));
  const [affectedConsumers, setAffectedConsumers] = useState('');
  const [helpline, setHelpline] = useState('1912');

  async function loadNotices() {
    setLoading(true);
    try {
      const res = await api.adminNotices();
      setNotices(res.notices as unknown as RawAdminNotice[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notices.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadNotices();
  }, []);

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setBody('');
    setNoticeType('planned');
    setLocality('Patia');
    setDistrict(districts[0]?.name || 'Khordha (Bhubaneswar)');
    setStartsAt(toLocalDatetimeInput(new Date().toISOString()));
    setEndsAt(toLocalDatetimeInput(new Date(Date.now() + 3 * 3600000).toISOString()));
    setAffectedConsumers('');
    setHelpline('1912');
  }

  function startEdit(n: RawAdminNotice) {
    setEditingId(n.id);
    setTitle(n.title);
    setBody(n.body);
    setNoticeType(n.notice_type);
    setLocality(n.locality);
    setDistrict(n.district);
    setStartsAt(toLocalDatetimeInput(n.starts_at));
    setEndsAt(toLocalDatetimeInput(n.ends_at));
    setAffectedConsumers(n.affected_consumers !== null ? String(n.affected_consumers) : '');
    setHelpline(n.helpline || '1912');
    setError('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = {
        title: title.trim(),
        body: body.trim(),
        noticeType,
        locality: locality.trim(),
        district,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        affectedConsumers: affectedConsumers ? Number(affectedConsumers) : null,
        helpline: helpline.trim() || '1912',
      };

      if (editingId !== null) {
        await api.updateAdminNotice(editingId, payload);
        showToast(`Notice #${editingId} updated and broadcast.`, 'success');
      } else {
        await api.createAdminNotice(payload);
        showToast('Power notice published to live ticker and Today panel.', 'success');
      }
      resetForm();
      await loadNotices();
      onNoticeChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save notice.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(n: RawAdminNotice) {
    setBusy(true);
    setError('');
    try {
      if (n.is_active === 1) {
        await api.deleteAdminNotice(n.id);
        showToast(`Deactivated notice "${n.title}".`, 'info');
      } else {
        await api.updateAdminNotice(n.id, { isActive: true });
        showToast(`Restored notice "${n.title}".`, 'success');
      }
      await loadNotices();
      onNoticeChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update notice status.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">
              {editingId !== null ? `Edit Notice #${editingId}` : 'Publish Power Notice / Alert'}
            </h3>
          </div>
          {editingId !== null && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Cancel
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Published notices immediately update the scrolling ticker, &ldquo;Aaj Kya Hoga&rdquo; schedule, safety banner, and queue alerts for matching subscribers.
        </p>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Notice Title</label>
            <input
              required
              minLength={5}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Feeder Maintenance Shutdown — Patia Sector 4"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Notice Type</label>
              <select
                value={noticeType}
                onChange={(e) => setNoticeType(e.target.value as NoticeType)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100"
              >
                <option value="planned">Planned Maintenance</option>
                <option value="emergency">Emergency Outage</option>
                <option value="safety">Safety Alert (Banner)</option>
                <option value="general">General / Camp</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">District</label>
              <select
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100"
              >
                {districts.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Affected Locality</label>
              <input
                required
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="e.g. Patia, Saheed Nagar"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Est. Consumers Affected
              </label>
              <input
                type="number"
                min={0}
                value={affectedConsumers}
                onChange={(e) => setAffectedConsumers(e.target.value)}
                placeholder="e.g. 3200"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Start Date &amp; Time</label>
              <input
                type="datetime-local"
                required
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                End / Restoration Time
              </label>
              <input
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Helpline Number</label>
            <input
              value={helpline}
              onChange={(e) => setHelpline(e.target.value)}
              placeholder="1912"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 font-mono-num"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Detailed Notice Description
            </label>
            <textarea
              required
              minLength={10}
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Specify affected feeders, reason, safety precautions, or camp venue details..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="cta-electric w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busy ? 'Publishing...' : editingId !== null ? 'Save Notice Changes' : 'Publish Power Notice'}</span>
          </button>
        </form>
      </div>

      <div className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">Published Notice Directory</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Active and archived alerts across Odisha</p>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">{notices.length} records</span>
        </div>

        {loading ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-16 bg-slate-100 dark:bg-slate-800 rounded-lg" />
            <div className="h-16 bg-slate-100 dark:bg-slate-800 rounded-lg" />
          </div>
        ) : notices.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">No notices published yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {notices.map((n) => (
              <div key={n.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <NoticeTypeIndicator type={n.notice_type} />
                    <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">#{n.id}</span>
                    {n.is_active === 0 && (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">· Inactive</span>
                    )}
                    {n.is_demo === 1 && (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">· Demo record</span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">{n.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{n.body}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                    {n.locality}, {n.district} · {new Date(n.starts_at).toLocaleString(locale)}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(n)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3" aria-hidden="true" /> Edit
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (n.is_active === 1) {
                        setPendingDeactivate(n);
                      } else {
                        void handleToggleActive(n);
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      n.is_active === 1
                        ? 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50'
                        : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                    }`}
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    {n.is_active === 1 ? 'Deactivate' : 'Restore'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmModal
        open={pendingDeactivate !== null}
        title="Deactivate Public Power Notice?"
        message={`This immediately removes "${pendingDeactivate?.title || ''}" from the public scrolling ticker, Today schedule, and locality search results.`}
        confirmLabel="Deactivate Notice"
        busy={busy}
        onCancel={() => setPendingDeactivate(null)}
        onConfirm={async () => {
          if (!pendingDeactivate) return;
          const target = pendingDeactivate;
          setPendingDeactivate(null);
          await handleToggleActive(target);
        }}
      />
    </div>
  );
}
