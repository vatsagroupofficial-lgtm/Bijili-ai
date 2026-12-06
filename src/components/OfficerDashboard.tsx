import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  CheckCheck,
  ClipboardList,
  Download,
  FileText,
  HelpCircle,
  Layers,
  Megaphone,
  MessageSquare,
  Search,
  ShieldAlert,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type {
  AnalyticsOverview,
  AuthUser,
  CategoryMeta,
  CommunityCluster,
  Complaint,
  DistrictCoord,
  NotificationItem,
  SimilarComplaintMatch,
} from '../types';
import { AIInsightsPanel } from './AIInsightsPanel';
import { AnalyticsCharts } from './AnalyticsCharts';
import { ComplaintMap } from './ComplaintMap';
import { CircuitLoader, EmptyPlugState, SlaTimerBadge } from './ElectricityVisuals';
import { ImageLightbox } from './ImageLightbox';
import { NoticeManagerPanel } from './NoticeManagerPanel';
import { PortalShell } from './PortalShell';
import { CATEGORY_LABELS, PriorityIndicator, STATUS_LABELS, StatusIndicator } from './StatusBadge';

interface OfficerDashboardProps {
  user: AuthUser;
  categories: CategoryMeta[];
  districts: DistrictCoord[];
  onNoticeChanged?: () => void;
}

export function OfficerDashboard({ user, categories, districts, onNoticeChanged }: OfficerDashboardProps) {
  const { t, num, locale, showToast, triggerBulbFlash } = usePreferences();

  const [tab, setTab] = useState<'queue' | 'clusters' | 'notices' | 'analytics' | 'notifications'>('queue');
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [selected, setSelected] = useState<Complaint | null>(null);
  const [similar, setSimilar] = useState<SimilarComplaintMatch[]>([]);
  const [clusters, setClusters] = useState<CommunityCluster[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [analyticsScope, setAnalyticsScope] = useState<'all' | 'live'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Queue filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'priority' | 'sla_due_at' | 'created_at'>('priority');
  const [searchTerm, setSearchTerm] = useState('');

  // Status update form
  const [nextStatus, setNextStatus] = useState('in_progress');
  const [nextPriority, setNextPriority] = useState('high');
  const [statusNotes, setStatusNotes] = useState('');
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [commentText, setCommentText] = useState('');
  const [mergeCodes, setMergeCodes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);

  // Lightbox & 3-Step Officer Quick Guide
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption: string } | null>(null);
  const officerTourKey = `bijliai_tour_officer_${user.id}`;
  const [showTour, setShowTour] = useState<boolean>(() => {
    try {
      return localStorage.getItem(officerTourKey) !== 'dismissed';
    } catch {
      return false;
    }
  });

  function dismissTour() {
    setShowTour(false);
    try {
      localStorage.setItem(officerTourKey, 'dismissed');
    } catch {
      // Ignore storage failures
    }
  }

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [queueRes, clusterRes, statsRes, notifRes] = await Promise.all([
        api.officerQueue({
          status: statusFilter,
          priority: priorityFilter,
          category: categoryFilter,
          sortBy,
          search: searchTerm.trim(),
        }),
        api.communityClusters(),
        api.analyticsOverview(analyticsScope),
        api.notifications(),
      ]);
      setComplaints(queueRes.complaints);
      setClusters(clusterRes.clusters);
      setAnalytics(statsRes);
      setNotifications(notifRes.notifications);

      if (queueRes.complaints.length > 0 && !selected) {
        const detail = await api.getComplaint(queueRes.complaints[0].id);
        setSelected(detail.complaint);
        setSimilar(detail.similarComplaints);
        setNextStatus(detail.complaint.status);
        setNextPriority(detail.complaint.priority);
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load officer queue.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, categoryFilter, sortBy, searchTerm, analyticsScope]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  async function selectComplaint(id: number) {
    try {
      const detail = await api.getComplaint(id);
      setSelected(detail.complaint);
      setSimilar(detail.similarComplaints);
      setNextStatus(detail.complaint.status);
      setNextPriority(detail.complaint.priority);
      setProofFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load grievance details.');
    }
  }

  async function handleAssignSelf() {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.assignComplaint(selected.id, { notes: 'Accepted into active field queue.' });
      setSelected(res.complaint);
      triggerBulbFlash();
      showToast(`Assigned ${res.complaint.complaintCode} to your active queue.`, 'success');
      await loadQueue();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assignment failed.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.updateComplaintStatus(selected.id, {
        status: nextStatus,
        priority: nextPriority,
        notes: statusNotes.trim() || `Updated to ${nextStatus}`,
        fieldInspectionNotes: inspectionNotes.trim() || undefined,
        resolutionProof: proofFile,
      });
      setSelected(res.complaint);
      setStatusNotes('');
      setInspectionNotes('');
      setProofFile(null);
      triggerBulbFlash();
      showToast(
        `Updated ${res.complaint.complaintCode} status to ${STATUS_LABELS[nextStatus] || nextStatus}.`,
        'success'
      );
      await loadQueue();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update complaint status.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleReanalyze() {
    if (!selected) return;
    setBusy(true);
    try {
      const res = await api.reanalyzeComplaint(selected.id);
      setSelected(res.complaint);
      showToast('Triage analysis refreshed.', 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI reanalysis failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleComment(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !commentText.trim()) return;
    setBusy(true);
    try {
      const res = await api.postComment(selected.id, commentText.trim());
      setSelected(res.complaint);
      setCommentText('');
      showToast('Message sent to consumer.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post officer note.');
    } finally {
      setBusy(false);
    }
  }

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  const officerKpis = useMemo(() => {
    const totalQueue = complaints.length;
    const inProgress = complaints.filter(
      (c) => c.status === 'in_progress' || c.status === 'under_inspection'
    ).length;
    const resolved = complaints.filter((c) => c.status === 'resolved' || c.status === 'closed').length;
    const urgent = complaints.filter(
      (c) => (c.slaBreached || c.priority === 'critical') && c.status !== 'resolved' && c.status !== 'closed'
    ).length;
    return { totalQueue, inProgress, resolved, urgent };
  }, [complaints]);

  return (
    <PortalShell
      portalLabel={t('portalOfficer')}
      userName={user.fullName}
      userSubtitle={user.isDemo ? `Demo officer · ${user.email}` : user.email}
      activeTab={tab}
      onSelectTab={(id) => setTab(id as typeof tab)}
      quickSearchValue={searchTerm}
      onQuickSearchChange={(v) => {
        setSearchTerm(v);
        if (tab !== 'queue') setTab('queue');
      }}
      quickSearchPlaceholder="Search queue ID or locality..."
      notificationCount={unreadCount}
      onBellClick={() => setTab('notifications')}
      navItems={[
        { id: 'queue', label: t('tabQueue'), icon: ClipboardList, badge: complaints.length },
        { id: 'clusters', label: t('tabClusters'), icon: Layers, badge: clusters.length },
        { id: 'notices', label: t('tabNotices'), icon: Megaphone },
        { id: 'analytics', label: t('tabAnalytics'), icon: BarChart3 },
        { id: 'notifications', label: t('tabNotifications'), icon: Bell, badge: unreadCount },
      ]}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white font-display">
            {user.fullName}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Manage district grievance queues, AI triage &amp; clusters, field inspections, and public power
            notices.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowTour((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <HelpCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>{t('quickGuide')}</span>
        </button>
      </div>

      {showTour && (
        <div className="p-4 sm:p-5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-blue-900 dark:text-blue-200 uppercase tracking-wider">
              {t('quickGuide')} · Officer Workflow
            </h2>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={dismissTour}
                className="text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
              >
                {t('tourSkip')}
              </button>
              <button
                type="button"
                onClick={dismissTour}
                className="px-3 py-1 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
              >
                {t('tourDismiss')}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-white dark:bg-[#111A2E] border border-blue-100 dark:border-slate-800 space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">1. Prioritise SLA &amp; Safety</p>
              <p className="text-slate-600 dark:text-slate-400">
                Inspect critical safety flags and AI triage recommendations first — officers hold final decision authority.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-white dark:bg-[#111A2E] border border-blue-100 dark:border-slate-800 space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">2. Inspect Area Clusters</p>
              <p className="text-slate-600 dark:text-slate-400">
                Check the Clusters tab to spot feeder-wide outages triggered by 5+ citizen reports or high similarity.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-white dark:bg-[#111A2E] border border-blue-100 dark:border-slate-800 space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">3. Resolve with Proof</p>
              <p className="text-slate-600 dark:text-slate-400">
                Log feeder inspection notes, attach resolution photo proof, and publish outage restoration notices.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Officer 4-Card KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('kpiAssignedQueue')}</p>
          <p className="text-2xl font-bold font-mono-num text-slate-950 dark:text-white mt-1">
            {num(officerKpis.totalQueue)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('kpiInProgress')}</p>
          <p className="text-2xl font-bold font-mono-num text-blue-600 dark:text-blue-400 mt-1">
            {num(officerKpis.inProgress)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('kpiResolvedTotal')}</p>
          <p className="text-2xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400 mt-1">
            {num(officerKpis.resolved)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('kpiSlaBreached')}</p>
          <p className="text-2xl font-bold font-mono-num text-red-600 dark:text-red-400 mt-1">
            {num(officerKpis.urgent)}
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="px-3 py-1 font-semibold bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-md hover:bg-red-100 dark:hover:bg-red-950 cursor-pointer shrink-0"
          >
            {t('retry')}
          </button>
        </div>
      )}

      {/* Tab: Grievance Queue */}
      {tab === 'queue' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search ID, locality, or title..."
                className="w-full bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Statuses</option>
              {Object.entries(STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Priorities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="priority">Sort: Priority</option>
              <option value="sla_due_at">Sort: SLA Due</option>
              <option value="created_at">Sort: Newest</option>
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-2.5 max-h-[760px] overflow-y-auto pr-0.5">
              {loading ? (
                <CircuitLoader label={t('loading')} />
              ) : complaints.length === 0 ? (
                <EmptyPlugState
                  title="No complaints match your queue filters"
                  description="Clear status, priority, or category filters to inspect all district grievances."
                  actionLabel={t('filterReset')}
                  onAction={() => {
                    setStatusFilter('all');
                    setPriorityFilter('all');
                    setCategoryFilter('all');
                    setSearchTerm('');
                  }}
                />
              ) : (
                complaints.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void selectComplaint(c.id)}
                    className={`w-full p-4 rounded-xl border text-left transition-colors cursor-pointer block space-y-1.5 ${
                      selected?.id === c.id
                        ? 'bg-blue-50/50 dark:bg-blue-950/35 border-blue-500 dark:border-blue-600'
                        : 'bg-white dark:bg-[#111A2E] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-xs font-bold text-slate-900 dark:text-slate-100">
                        {c.complaintCode}
                      </span>
                      <StatusIndicator status={c.status} />
                    </div>
                    <p className="text-sm font-semibold text-slate-950 dark:text-white line-clamp-1">{c.title}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        {c.locality}, {c.district}
                      </span>
                      <div className="flex items-center gap-2.5">
                        <SlaTimerBadge slaDueAt={c.slaDueAt} status={c.status} slaBreached={c.slaBreached} />
                        <PriorityIndicator priority={c.priority} />
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="lg:col-span-7">
              {!selected ? (
                <EmptyPlugState
                  title="Select a grievance"
                  description="Choose a grievance from the queue to inspect AI analysis, update inspection notes, or resolve."
                />
              ) : (
                <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div>
                      <p className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                        {selected.complaintCode} · Consumer: {selected.consumerName}
                      </p>
                      <h2 className="text-lg font-bold text-slate-950 dark:text-white mt-0.5">
                        {selected.title}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {selected.locality}, {selected.district} ·{' '}
                        {CATEGORY_LABELS[selected.categorySlug] || selected.categorySlug}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <StatusIndicator status={selected.status} />
                      <PriorityIndicator priority={selected.priority} />
                      <SlaTimerBadge
                        slaDueAt={selected.slaDueAt}
                        status={selected.status}
                        slaBreached={selected.slaBreached}
                      />
                      {!selected.assignment && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleAssignSelf}
                          className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 cursor-pointer"
                        >
                          Assign to Me
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {selected.description}
                  </p>

                  {/* Rich AI Triage & Similar Complaints */}
                  <AIInsightsPanel
                    aiAnalysis={selected.aiAnalysis}
                    similar={similar}
                    canReanalyze
                    busy={busy}
                    onReanalyze={handleReanalyze}
                    onSelectSimilar={(cid) => void selectComplaint(cid)}
                  />

                  {/* Photo Evidence / Resolution Proof Thumbnails */}
                  {selected.attachments.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                        Evidence &amp; Resolution Proof ({num(selected.attachments.length)})
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {selected.attachments.map((att) => (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() => setLightboxImage({ url: att.file_path, caption: att.file_name })}
                            className="group relative text-left rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 cursor-pointer"
                          >
                            <img src={att.file_path} alt={att.file_name} className="w-full h-24 object-cover" />
                            <span className="absolute top-1.5 right-1.5 p-1 rounded-md bg-slate-950/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                            <p className="px-2 py-1 text-[11px] text-slate-600 dark:text-slate-400 truncate">
                              {att.file_name}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Status & Inspection Form */}
                  <form
                    onSubmit={handleStatusUpdate}
                    className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 space-y-3"
                  >
                    <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                      Update Status &amp; Field Inspection
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          New Status
                        </label>
                        <select
                          value={nextStatus}
                          onChange={(e) => setNextStatus(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        >
                          {Object.entries(STATUS_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Priority
                        </label>
                        <select
                          value={nextPriority}
                          onChange={(e) => setNextPriority(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        >
                          <option value="critical">Critical</option>
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      </div>
                    </div>

                    <input
                      value={statusNotes}
                      onChange={(e) => setStatusNotes(e.target.value)}
                      placeholder="Status update summary for consumer..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                    <textarea
                      rows={2}
                      value={inspectionNotes}
                      onChange={(e) => setInspectionNotes(e.target.value)}
                      placeholder="Field inspection findings (feeder ID, transformer oil, meter seal, etc.)..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                        <span>
                          {proofFile ? proofFile.name : 'Attach Resolution Proof Photo (Optional)'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
                      >
                        Save Update
                      </button>
                    </div>
                  </form>

                  {/* Comments */}
                  <form onSubmit={handleComment} className="flex gap-2">
                    <MessageSquare className="w-4 h-4 text-slate-400 self-center shrink-0" aria-hidden="true" />
                    <input
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Post direct message to consumer..."
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={busy || !commentText.trim()}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg cursor-pointer"
                    >
                      Send
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Clusters */}
      {tab === 'clusters' && (
        <div className="space-y-4">
          {clusters.length === 0 ? (
            <EmptyPlugState
              title="No active community clusters"
              description="Clusters appear automatically when 5+ citizens report power outages in the same locality or tickets share similarity."
            />
          ) : (
            clusters.map((cl) => {
              const avgSimPct = Math.max(0, Math.min(100, Math.round((cl.avgSimilarityScore || 0) * 100)));
              return (
                <div
                  key={cl.id}
                  className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono-num font-bold text-blue-600 dark:text-blue-400">
                          {cl.clusterCode}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {cl.locality}, {cl.district}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono-num text-slate-600 dark:text-slate-300">
                          {num(cl.complaintCount)} linked signals
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          Suggested (Automated Cluster · {num(avgSimPct)}% avg match)
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-950 dark:text-white mt-1">
                        {cl.suspectedCommonIssue}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                        {cl.recommendedInvestigation}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {cl.status === 'active' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.updateClusterStatus(cl.id, 'under_inspection');
                            showToast(`Assigned ${cl.clusterCode} for field inspection.`, 'success');
                            await loadQueue();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Assign for Inspection</span>
                        </button>
                      )}
                      <select
                        value={cl.status}
                        onChange={async (e) => {
                          await api.updateClusterStatus(
                            cl.id,
                            e.target.value as 'active' | 'under_inspection' | 'resolved'
                          );
                          showToast(`Cluster ${cl.clusterCode} status updated.`, 'success');
                          await loadQueue();
                        }}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        <option value="active">Active Cluster</option>
                        <option value="under_inspection">Under Inspection</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    </div>
                  </div>

                  {cl.relatedComplaints.length > 0 && (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                      {cl.relatedComplaints.map((rc) => {
                        const simPct = Math.max(0, Math.min(100, Math.round((rc.similarity_score || 0) * 100)));
                        return (
                          <div
                            key={rc.id}
                            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 flex-1 text-slate-700 dark:text-slate-300">
                              <button
                                type="button"
                                onClick={() => {
                                  void selectComplaint(rc.id);
                                  setTab('queue');
                                }}
                                className="font-mono-num font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                              >
                                {rc.complaint_code}
                              </button>
                              <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                              <span>{rc.title}</span>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <div className="flex items-center gap-1.5">
                                <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                  <div className="h-full bg-blue-600 rounded-full" style={{ width: `${simPct}%` }} />
                                </div>
                                <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400 w-9 text-right">
                                  {num(simPct)}%
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.splitClusterComplaint(cl.id, rc.id);
                                  showToast(`Unlinked ${rc.complaint_code} from cluster.`, 'info');
                                  await loadQueue();
                                }}
                                className="text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                              >
                                Unlink
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const code = (mergeCodes[cl.id] || '').trim();
                    if (!code) return;
                    try {
                      await api.mergeClusterComplaint(cl.id, code);
                      setMergeCodes((prev) => ({ ...prev, [cl.id]: '' }));
                      showToast(`Merged ${code} into cluster ${cl.clusterCode}.`, 'success');
                      await loadQueue();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to merge complaint.');
                    }
                  }}
                  className="flex gap-2 max-w-md"
                >
                  <input
                    value={mergeCodes[cl.id] || ''}
                    onChange={(e) => setMergeCodes((prev) => ({ ...prev, [cl.id]: e.target.value }))}
                    placeholder="Merge complaint code (e.g. BJL-2026-0102)"
                    className="flex-1 px-3 py-1.5 text-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg cursor-pointer"
                  >
                    Merge Ticket
                  </button>
                </form>
              </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab: Manage Power Notices */}
      {tab === 'notices' && <NoticeManagerPanel districts={districts} onNoticeChanged={onNoticeChanged} />}

      {/* Tab: Analytics & Map */}
      {tab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setAnalyticsScope('all')}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                  analyticsScope === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                All Records
              </button>
              <button
                type="button"
                onClick={() => setAnalyticsScope('live')}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                  analyticsScope === 'live'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Live User Records Only
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void api.downloadAnalyticsCsv(analyticsScope)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => void api.downloadAnalyticsPdf(analyticsScope)}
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

      {/* Tab: Officer Notifications */}
      {tab === 'notifications' && (
        <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Officer Dispatch &amp; Outage Alerts
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await api.markAllNotificationsRead();
                  await loadQueue();
                  showToast('All officer notifications marked read.', 'info');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <EmptyPlugState
              title="No officer alerts yet"
              description="Auto-assignments, community outage surges, and SLA escalations appear here."
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-4 flex items-start justify-between gap-4 ${
                    n.is_read === 0
                      ? 'bg-blue-50/50 dark:bg-blue-950/30'
                      : 'bg-white dark:bg-[#111A2E]'
                  }`}
                >
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-slate-950 dark:text-white">{n.title}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono-num">
                      {new Date(n.created_at).toLocaleString(locale)}
                    </p>
                  </div>
                  {n.is_read === 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.markNotificationRead(n.id);
                        await loadQueue();
                      }}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <ImageLightbox
        imageUrl={lightboxImage?.url || null}
        caption={lightboxImage?.caption}
        onClose={() => setLightboxImage(null)}
      />
    </PortalShell>
  );
}
