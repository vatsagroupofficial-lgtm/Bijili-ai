import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  BarChart3,
  Building2,
  ClipboardList,
  Download,
  FileText,
  HeartPulse,
  Mail,
  Megaphone,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type { AnalyticsOverview, AuthUser, Complaint, DistrictCoord, UserRole } from '../types';
import { AnalyticsCharts } from './AnalyticsCharts';
import { ComplaintMap } from './ComplaintMap';
import { ConfirmModal } from './ConfirmModal';
import { CircuitLoader, EmptyPlugState, PowerMeterGauge, SlaTimerBadge } from './ElectricityVisuals';
import { NoticeManagerPanel } from './NoticeManagerPanel';
import { PortalShell } from './PortalShell';
import { PriorityIndicator, StatusIndicator } from './StatusBadge';

interface AdminDashboardProps {
  user: AuthUser;
  districts: DistrictCoord[];
  onNoticeChanged?: () => void;
}

export function AdminDashboard({ user, districts, onNoticeChanged }: AdminDashboardProps) {
  const { t, num, showToast, triggerBulbFlash } = usePreferences();

  const [tab, setTab] = useState<
    'analytics' | 'notices' | 'users' | 'structure' | 'complaints' | 'logs' | 'health'
  >('analytics');
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [systemInfo, setSystemInfo] = useState<Record<string, unknown> | null>(null);
  const [healthInfo, setHealthInfo] = useState<{
    status: string;
    database: string;
    aiEngine: string;
    timestamp: string;
  } | null>(null);
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [departments, setDepartments] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Array<Record<string, unknown>>>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [emails, setEmails] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Table sorting & filtering
  const [userSortKey, setUserSortKey] = useState<'full_name' | 'role' | 'is_active'>('full_name');
  const [userSortAsc, setUserSortAsc] = useState(true);
  const [cmpSortKey, setCmpSortKey] = useState<'complaintCode' | 'priority' | 'status'>('complaintCode');
  const [cmpSortAsc, setCmpSortAsc] = useState(false);

  // Demo Data Toggle & Confirmation Modal
  const [hideDemo, setHideDemo] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Audit Log filters
  const [logRoleFilter, setLogRoleFilter] = useState('all');
  const [logActionFilter, setLogActionFilter] = useState('all');
  const [logDateFrom, setLogDateFrom] = useState('');
  const [logDateTo, setLogDateTo] = useState('');
  const [logSearch, setLogSearch] = useState('');

  // Officer creation form
  const [offName, setOffName] = useState('');
  const [offEmail, setOffEmail] = useState('');
  const [offPhone, setOffPhone] = useState('');
  const [offPass, setOffPass] = useState('Officer@1234');
  const [offCode, setOffCode] = useState('');
  const [offDistrict, setOffDistrict] = useState(districts[0]?.name || 'Khordha (Bhubaneswar)');
  const [offDeptId, setOffDeptId] = useState('1');

  // Department & Category forms
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catName, setCatName] = useState('');
  const [catSla, setCatSla] = useState('24');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, sys, hlth, us, dep, cat, cmp, lg, em] = await Promise.all([
        api.analyticsOverview(hideDemo ? 'live' : 'all'),
        api.adminSystem(),
        api.health(),
        api.adminUsers('all'),
        api.adminDepartments(),
        api.adminCategories(),
        api.listComplaints({ limit: '50', ...(hideDemo ? { hideDemo: '1' } : {}) }),
        api.adminLogs({
          role: logRoleFilter,
          action: logActionFilter,
          dateFrom: logDateFrom,
          dateTo: logDateTo,
          search: logSearch.trim(),
        }),
        api.adminEmailOutbox(),
      ]);
      setAnalytics(ov);
      setSystemInfo(sys.system);
      setHealthInfo(hlth);
      setUsers(us.users);
      setDepartments(dep.departments);
      setCategories(cat.categories);
      setComplaints(cmp.complaints);
      setLogs(lg.logs);
      setEmails(em.emails);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load administrator workspace.');
    } finally {
      setLoading(false);
    }
  }, [hideDemo, logRoleFilter, logActionFilter, logDateFrom, logDateTo, logSearch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const sortedUsers = useMemo(() => {
    return [...users].sort((a, b) => {
      const av = String(a[userSortKey] ?? '');
      const bv = String(b[userSortKey] ?? '');
      return userSortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
    });
  }, [users, userSortKey, userSortAsc]);

  const sortedComplaints = useMemo(() => {
    const rank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
    return [...complaints].sort((a, b) => {
      if (cmpSortKey === 'priority') {
        const diff = (rank[a.priority] ?? 0) - (rank[b.priority] ?? 0);
        return cmpSortAsc ? diff : -diff;
      }
      const av = String(a[cmpSortKey]);
      const bv = String(b[cmpSortKey]);
      return cmpSortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
    });
  }, [complaints, cmpSortKey, cmpSortAsc]);

  async function handleCreateOfficer(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.adminCreateOfficer({
        fullName: offName,
        email: offEmail,
        phone: offPhone,
        password: offPass,
        employeeCode: offCode,
        assignedDistrict: offDistrict,
        departmentId: Number(offDeptId),
      });
      setOffName('');
      setOffEmail('');
      setOffPhone('');
      setOffCode('');
      triggerBulbFlash();
      showToast('New field officer account created.', 'success');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create officer.';
      setError(msg);
      showToast(msg, 'error');
    }
  }

  async function handleSlaSweep() {
    try {
      const res = await api.adminRunSlaCheck();
      triggerBulbFlash();
      showToast(`SLA escalation sweep complete (${res.escalatedCount} newly escalated).`, 'info');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SLA sweep failed.');
    }
  }

  function toggleUserSort(key: typeof userSortKey) {
    if (userSortKey === key) setUserSortAsc((v) => !v);
    else {
      setUserSortKey(key);
      setUserSortAsc(true);
    }
  }

  function toggleComplaintSort(key: typeof cmpSortKey) {
    if (cmpSortKey === key) setCmpSortAsc((v) => !v);
    else {
      setCmpSortKey(key);
      setCmpSortAsc(true);
    }
  }

  return (
    <PortalShell
      portalLabel={t('portalAdmin')}
      userName={user.fullName}
      userSubtitle={user.email}
      activeTab={tab}
      onSelectTab={(id) => setTab(id as typeof tab)}
      navItems={[
        { id: 'analytics', label: 'Overview', icon: BarChart3 },
        { id: 'notices', label: t('tabNotices'), icon: Megaphone },
        { id: 'users', label: t('tabUsers'), icon: Users, badge: users.length },
        { id: 'structure', label: t('tabStructure'), icon: Building2 },
        { id: 'complaints', label: t('tabAllComplaints'), icon: ClipboardList, badge: complaints.length },
        { id: 'logs', label: t('tabAuditLogs'), icon: Activity },
        { id: 'health', label: t('tabSystemHealth'), icon: HeartPulse },
      ]}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white font-display">
            {user.fullName}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Manage Odisha utility departments, officer RBAC, SLA thresholds, public power notices, audit logs,
            and system health.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 self-start sm:self-auto">
          <input
            type="checkbox"
            checked={hideDemo}
            onChange={(e) => setHideDemo(e.target.checked)}
            className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
          />
          <span>{t('adminHideDemo')}</span>
        </label>
      </div>

      {hideDemo && (
        <div className="px-3.5 py-2 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-800 dark:text-blue-200">
          {t('adminLiveOnlyNotice')}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="px-3 py-1 font-semibold bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-md hover:bg-red-100 dark:hover:bg-red-950 cursor-pointer shrink-0"
          >
            {t('retry')}
          </button>
        </div>
      )}

      {loading && !analytics && <CircuitLoader label={t('loading')} />}

      {/* Tab: Analytics */}
      {tab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Grievances</p>
              <p className="text-3xl font-bold font-mono-num text-slate-950 dark:text-white mt-1">
                {num(analytics.summary.total)}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">Pending Queue</p>
              <p className="text-3xl font-bold font-mono-num text-amber-600 dark:text-amber-400 mt-1">
                {num(analytics.summary.pending)}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">SLA Breached</p>
              <p className="text-3xl font-bold font-mono-num text-red-600 dark:text-red-400 mt-1">
                {num(analytics.summary.slaBreached)}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">Active Notices</p>
              <p className="text-3xl font-bold font-mono-num text-blue-600 dark:text-blue-400 mt-1">
                {num(String(systemInfo?.notices ?? 0))}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">Avg. Rating</p>
              <p className="text-3xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400 mt-1">
                {num(analytics.summary.avgRating)}/5
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>
                AI Engine: {systemInfo?.geminiConfigured ? 'Gemini Connected' : 'Rule-Based Fallback Active'} ·{' '}
                {hideDemo ? t('adminLiveOnlyNotice') : t('adminShowAllRecords')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSlaSweep}
                className="px-3.5 py-2 text-xs font-semibold text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/60 cursor-pointer"
              >
                Run SLA Escalation Check
              </button>
              <button
                type="button"
                onClick={() => void api.downloadAnalyticsCsv(hideDemo ? 'live' : 'all')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => void api.downloadAnalyticsPdf(hideDemo ? 'live' : 'all')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export PDF</span>
              </button>
            </div>
          </div>

          <ComplaintMap markers={analytics.mapMarkers} localities={analytics.byLocality} heightClass="h-96" />
          <AnalyticsCharts data={analytics} />
        </div>
      )}

      {/* Tab: Power Notices */}
      {tab === 'notices' && <NoticeManagerPanel districts={districts} onNoticeChanged={onNoticeChanged} />}

      {/* Tab: Users & Officers */}
      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateOfficer}
            className="lg:col-span-4 p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">Create Field Officer Account</h2>
            <input
              required
              value={offName}
              onChange={(e) => setOffName(e.target.value)}
              placeholder="Officer Full Name"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <input
              required
              type="email"
              value={offEmail}
              onChange={(e) => setOffEmail(e.target.value)}
              placeholder="officer@odisha.gov.in"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={offPhone}
                onChange={(e) => setOffPhone(e.target.value)}
                placeholder="Mobile"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <input
                required
                value={offCode}
                onChange={(e) => setOffCode(e.target.value)}
                placeholder="EMP-OD-204"
                className="px-3 py-2 text-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <select
              value={offDistrict}
              onChange={(e) => setOffDistrict(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              {districts.map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={offDeptId}
              onChange={(e) => setOffDeptId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              {departments.map((d) => (
                <option key={String(d.id)} value={String(d.id)}>
                  {String(d.name)}
                </option>
              ))}
            </select>
            <input
              required
              type="password"
              value={offPass}
              onChange={(e) => setOffPass(e.target.value)}
              placeholder="Initial password (min 6 chars)"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
            >
              Create Officer
            </button>
          </form>

          <div className="lg:col-span-8 p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-[600px]">
            <h2 className="text-sm font-bold text-slate-950 dark:text-white mb-4">
              Registered Users ({num(users.length)})
            </h2>
            <table className="w-full text-xs text-left border-collapse">
              <thead className="sticky top-0 bg-white dark:bg-[#111A2E] border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleUserSort('full_name')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <span>Name &amp; Email</span>
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleUserSort('role')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <span>Role</span>
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2 pr-3">District / Dept</th>
                  <th className="py-2">
                    <button
                      type="button"
                      onClick={() => toggleUserSort('is_active')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <span>Status</span>
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedUsers.map((u) => {
                  const uid = Number(u.id);
                  const isActive = Number(u.is_active) === 1;
                  return (
                    <tr
                      key={uid}
                      className="even:bg-slate-50/70 dark:even:bg-slate-800/30 hover:bg-blue-50/30 dark:hover:bg-slate-800/60"
                    >
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{String(u.full_name)}</p>
                        <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          {String(u.email)}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <select
                          value={String(u.role)}
                          onChange={async (e) => {
                            await api.adminUpdateUser(uid, { role: e.target.value as UserRole });
                            showToast(`Updated role for ${String(u.full_name)}.`, 'success');
                            await loadAll();
                          }}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs"
                        >
                          <option value="consumer">Consumer</option>
                          <option value="officer">Officer</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                        {String(u.assigned_district || u.consumer_district || 'Odisha')}
                      </td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          disabled={uid === user.id}
                          onClick={() => {
                            if (isActive) {
                              setConfirmState({
                                title: `Deactivate ${String(u.full_name)}?`,
                                message: `Revoking access will prevent ${String(u.email)} from signing in or updating assigned tickets until reactivated.`,
                                confirmLabel: 'Deactivate Account',
                                onConfirm: async () => {
                                  await api.adminUpdateUser(uid, { isActive: false });
                                  showToast(`${String(u.full_name)} deactivated.`, 'info');
                                  await loadAll();
                                },
                              });
                            } else {
                              void (async () => {
                                await api.adminUpdateUser(uid, { isActive: true });
                                showToast(`${String(u.full_name)} activated.`, 'info');
                                await loadAll();
                              })();
                            }
                          }}
                          className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer disabled:opacity-40 ${
                            isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {isActive ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Departments & Categories */}
      {tab === 'structure' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">Utility Departments</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.adminCreateDepartment({ name: deptName, code: deptCode });
                setDeptName('');
                setDeptCode('');
                showToast('Utility department created.', 'success');
                await loadAll();
              }}
              className="flex gap-2"
            >
              <input
                required
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="Department Name"
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <input
                required
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value)}
                placeholder="CODE"
                className="w-24 px-3 py-1.5 text-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer"
              >
                Add
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {departments.map((d) => (
                <div key={String(d.id)} className="px-4 py-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{String(d.name)}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                      {String(d.code)} · {num(String(d.officer_count))} officers
                    </p>
                  </div>
                  {Number(d.officer_count) === 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Delete ${String(d.name)}?`,
                          message: `This removes department code ${String(d.code)} permanently. Only unused departments with zero officers can be deleted.`,
                          confirmLabel: 'Delete Department',
                          onConfirm: async () => {
                            await api.adminDeleteDepartment(Number(d.id));
                            showToast('Unused department deleted.', 'info');
                            await loadAll();
                          },
                        })
                      }
                      className="text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">
              Grievance Categories &amp; SLA Hours
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.adminCreateCategory({ slug: catSlug, name: catName, slaHours: Number(catSla) });
                setCatSlug('');
                setCatName('');
                showToast('Grievance category added.', 'success');
                await loadAll();
              }}
              className="flex gap-2"
            >
              <input
                required
                value={catSlug}
                onChange={(e) => setCatSlug(e.target.value)}
                placeholder="slug_key"
                className="w-28 px-3 py-1.5 text-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <input
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Category Display Name"
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <input
                required
                type="number"
                value={catSla}
                onChange={(e) => setCatSla(e.target.value)}
                className="w-16 px-2 py-1.5 text-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer"
              >
                Add
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {categories.map((c) => (
                <div key={String(c.id)} className="px-4 py-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{String(c.name)}</p>
                    <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                      {String(c.slug)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-slate-600 dark:text-slate-300">
                      SLA: {num(String(c.sla_hours))}h
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminUpdateCategory(Number(c.id), {
                          slaHours: Math.max(4, Number(c.sla_hours) - 4),
                        });
                        showToast('SLA threshold tightened (-4h).', 'info');
                        await loadAll();
                      }}
                      className="px-2 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      -4h
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab: All Complaints */}
      {tab === 'complaints' && (
        <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-[650px]">
          <h2 className="text-sm font-bold text-slate-950 dark:text-white mb-4">
            Platform-Wide Grievance Oversight ({num(complaints.length)})
          </h2>
          <table className="w-full text-xs text-left border-collapse">
            <thead className="sticky top-0 bg-white dark:bg-[#111A2E] border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleComplaintSort('complaintCode')}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <span>ID</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3">ID &amp; Origin</th>
                <th className="py-2 pr-3">Title &amp; Locality</th>
                <th className="py-2 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleComplaintSort('priority')}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <span>Priority</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleComplaintSort('status')}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <span>Status</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 pr-3">SLA</th>
                <th className="py-2">Assigned Officer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sortedComplaints.map((c) => (
                <tr
                  key={c.id}
                  className="even:bg-slate-50/70 dark:even:bg-slate-800/30 hover:bg-blue-50/30 dark:hover:bg-slate-800/60"
                >
                  <td className="py-2.5 pr-3">
                    <p className="font-mono-num font-bold text-slate-900 dark:text-slate-100">{c.complaintCode}</p>
                    <p className={`text-[10px] font-medium ${c.isDemo ? 'text-slate-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {c.isDemo ? 'Demo Sample' : 'Live Citizen'}
                    </p>
                  </td>
                  <td className="py-2.5 pr-3">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{c.title}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {c.locality}, {c.district}
                    </p>
                  </td>
                  <td className="py-2.5 pr-3">
                    <PriorityIndicator priority={c.priority} />
                  </td>
                  <td className="py-2.5 pr-3">
                    <StatusIndicator status={c.status} />
                  </td>
                  <td className="py-2.5 pr-3">
                    <SlaTimerBadge slaDueAt={c.slaDueAt} status={c.status} slaBreached={c.slaBreached} />
                  </td>
                  <td className="py-2.5 text-slate-600 dark:text-slate-300">
                    {c.assignment?.officer_name || 'Unassigned'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab: Audit Logs & Email Stubs */}
      {tab === 'logs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-950 dark:text-white">System Activity Audit Logs</h2>
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                {num(logs.length)} entries
              </span>
            </div>

            {/* Role, Action, Date Range + Search Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <select
                value={logRoleFilter}
                onChange={(e) => setLogRoleFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="all">All Roles</option>
                <option value="consumer">Consumer</option>
                <option value="officer">Officer</option>
                <option value="admin">Admin</option>
                <option value="system">System</option>
              </select>
              <select
                value={logActionFilter}
                onChange={(e) => setLogActionFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="all">All Actions</option>
                <option value="COMPLAINT_SUBMITTED">COMPLAINT_SUBMITTED</option>
                <option value="COMPLAINT_STATUS_UPDATED">COMPLAINT_STATUS_UPDATED</option>
                <option value="COMPLAINT_ASSIGNED">COMPLAINT_ASSIGNED</option>
                <option value="USER_LOGIN">USER_LOGIN</option>
                <option value="SLA_SWEEP_RUN">SLA_SWEEP_RUN</option>
                <option value="NOTICE_CREATED">NOTICE_CREATED</option>
                <option value="USER_UPDATED">USER_UPDATED</option>
              </select>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <input
                type="date"
                aria-label="From date"
                value={logDateFrom}
                onChange={(e) => setLogDateFrom(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono-num"
              />
              <input
                type="date"
                aria-label="To date"
                value={logDateTo}
                onChange={(e) => setLogDateTo(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono-num"
              />
              <div className="col-span-2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <input
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Search details or ticket..."
                  className="w-full bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>
            </div>

            {logs.length === 0 ? (
              <EmptyPlugState
                title="No matching audit logs"
                description="Try clearing your role, action, date range, or search keyword."
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
                {logs.map((l) => (
                  <div key={String(l.id)} className="py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num font-semibold text-blue-600 dark:text-blue-400">
                        {String(l.action)}
                      </span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono-num">
                        {String(l.created_at)}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">{String(l.details)}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Actor: {String(l.actor_name || 'System')} ({String(l.actor_role)})
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-950 dark:text-white">
              <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Notification Outbox (Email / SMS Stubs)</span>
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {emails.map((em) => (
                <div key={String(em.id)} className="py-2.5 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {String(em.subject)}
                    </span>
                    <span className="text-[11px] font-mono-num text-slate-400 dark:text-slate-500">
                      {String(em.event_type)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    To: {String(em.recipient_email)}
                  </p>
                  <p className="text-slate-700 dark:text-slate-300">{String(em.body_preview)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab: System Health */}
      {tab === 'health' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">{t('tabSystemHealth')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time SQLite WAL status, visual health gauges, AI triage mode, and record diagnostics.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh Diagnostics</span>
            </button>
          </div>

          {/* Visual Gauges Row */}
          {(() => {
            const totalC = Number(systemInfo?.complaints ?? 0);
            const liveC = Number(systemInfo?.liveComplaints ?? 0);
            const liveSharePct = totalC > 0 ? Math.round((liveC / totalC) * 100) : 0;
            const resRatePct = Number(systemInfo?.resolutionRatePct ?? 0);
            const slaPct = Number(systemInfo?.slaCompliancePct ?? 100);
            return (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <PowerMeterGauge
                  variant="surface"
                  percentage={resRatePct}
                  label={t('adminGaugeResolution')}
                  sourceNote={`${num(String(systemInfo?.resolvedComplaints ?? 0))} of ${num(totalC)} resolved`}
                />
                <PowerMeterGauge
                  variant="surface"
                  percentage={slaPct}
                  label={t('adminGaugeSlaCompliance')}
                  sourceNote={`${num(String(systemInfo?.breachedSla ?? 0))} active SLA breached`}
                />
                <PowerMeterGauge
                  variant="surface"
                  percentage={liveSharePct}
                  label={t('adminGaugeLiveShare')}
                  sourceNote={`${num(liveC)} live vs ${num(String(systemInfo?.demoComplaints ?? 0))} demo`}
                />
              </div>
            );
          })()}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">API &amp; Server Status</p>
              <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 font-mono-num uppercase">
                {healthInfo?.status || 'ok'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                Uptime: {num(String(systemInfo?.uptimeSeconds ?? 0))}s · Checked:{' '}
                {healthInfo?.timestamp ? new Date(healthInfo.timestamp).toLocaleTimeString() : 'Now'}
              </p>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">Database Engine &amp; Size</p>
              <p className="text-sm font-bold text-slate-950 dark:text-white">
                {String(systemInfo?.databaseEngine || 'SQLite (WAL Mode)')}
              </p>
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono-num">
                Connection: {healthInfo?.database || 'connected'} · {num(String(systemInfo?.dbSizeKb ?? 0))} KB
              </p>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">AI Triage Mode</p>
              <p className="text-sm font-bold text-slate-950 dark:text-white">
                {systemInfo?.geminiConfigured ? 'Gemini API Connected' : 'Rule-Based Fallback'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                Engine key: {healthInfo?.aiEngine || 'rule_based_fallback'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            {[
              { label: 'Total Users', val: String(systemInfo?.users ?? 0) },
              { label: 'Total Tickets', val: String(systemInfo?.complaints ?? 0) },
              { label: 'Active Queue', val: String(systemInfo?.activeComplaints ?? 0) },
              { label: 'Demo Tickets', val: String(systemInfo?.demoComplaints ?? 0) },
              { label: 'Live Tickets', val: String(systemInfo?.liveComplaints ?? 0) },
              { label: 'Clusters', val: String(systemInfo?.clusters ?? 0) },
              { label: 'Active Notices', val: String(systemInfo?.notices ?? 0) },
              { label: 'Email Stubs', val: String(systemInfo?.emailStubsQueued ?? 0) },
            ].map((item) => (
              <div
                key={item.label}
                className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800"
              >
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="text-xl font-bold font-mono-num text-slate-950 dark:text-white mt-1">
                  {num(item.val)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmState !== null}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel}
        busy={confirmBusy}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmBusy(true);
          try {
            await confirmState.onConfirm();
            setConfirmState(null);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Action failed.');
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </PortalShell>
  );
}
