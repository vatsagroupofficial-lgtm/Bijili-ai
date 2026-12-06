import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  FilePlus2,
  Gauge,
  HelpCircle,
  ListChecks,
  MapPin,
  MessageSquare,
  RotateCcw,
  Search,
  Star,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type {
  AuthUser,
  CategoryMeta,
  Complaint,
  DistrictCoord,
  NotificationItem,
  SimilarComplaintMatch,
} from '../types';
import { AIInsightsPanel } from './AIInsightsPanel';
import { ComplaintMap } from './ComplaintMap';
import { CircuitLoader, EmptyPlugState, SlaTimerBadge } from './ElectricityVisuals';
import { ImageLightbox } from './ImageLightbox';
import { PortalShell } from './PortalShell';
import { CATEGORY_LABELS, PriorityIndicator, STATUS_LABELS, StatusIndicator } from './StatusBadge';

interface ConsumerPortalProps {
  user: AuthUser;
  categories: CategoryMeta[];
  districts: DistrictCoord[];
}

export function ConsumerPortal({ user, categories, districts }: ConsumerPortalProps) {
  const { t, num, locale, showToast, triggerBulbFlash } = usePreferences();

  const [tab, setTab] = useState<'grievances' | 'new' | 'track' | 'profile' | 'notifications'>('grievances');
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [selected, setSelected] = useState<Complaint | null>(null);
  const [similar, setSimilar] = useState<SimilarComplaintMatch[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters & Track
  const [searchTerm, setSearchTerm] = useState('');
  const [trackCode, setTrackCode] = useState('');

  // New Grievance Form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categorySlug, setCategorySlug] = useState(categories[0]?.slug || 'power_outage');
  const [district, setDistrict] = useState(districts[0]?.name || 'Khordha (Bhubaneswar)');
  const [locality, setLocality] = useState('');
  const [landmark, setLandmark] = useState('');
  const [consumerNumber, setConsumerNumber] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: districts[0]?.lat || 20.2961,
    lng: districts[0]?.lng || 85.8245,
  });
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Profile & Meter Management
  const [profileFullName, setProfileFullName] = useState(user.fullName);
  const [profilePhone, setProfilePhone] = useState(user.phone || '');
  const [profileConsumerNo, setProfileConsumerNo] = useState('');
  const [profileMeterNo, setProfileMeterNo] = useState('');
  const [profileDistrict, setProfileDistrict] = useState(districts[0]?.name || 'Khordha (Bhubaneswar)');
  const [profileLocality, setProfileLocality] = useState('');
  const [profileAddress, setProfileAddress] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);

  // Thread, Reopen & Feedback
  const [commentText, setCommentText] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [showReopenBox, setShowReopenBox] = useState(false);
  const [rating, setRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [resolvedOk, setResolvedOk] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);

  // Lightbox & 3-Step Onboarding Guide
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption: string } | null>(null);
  const tourKey = `bijliai_tour_consumer_${user.id}`;
  const [showTour, setShowTour] = useState<boolean>(() => {
    try {
      return localStorage.getItem(tourKey) !== 'dismissed';
    } catch {
      return false;
    }
  });

  function dismissTour() {
    setShowTour(false);
    try {
      localStorage.setItem(tourKey, 'dismissed');
    } catch {
      // Ignore storage failures
    }
  }

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cmpRes, notifRes] = await Promise.all([
        api.listComplaints({ search: searchTerm.trim(), limit: '40' }),
        api.notifications(),
      ]);
      setComplaints(cmpRes.complaints);
      setNotifications(notifRes.notifications);
      if (cmpRes.complaints.length > 0 && !selected) {
        const detail = await api.getComplaint(cmpRes.complaints[0].id);
        setSelected(detail.complaint);
        setSimilar(detail.similarComplaints);
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load grievances.');
    } finally {
      setLoading(false);
    }
  }, [searchTerm]);

  const loadProfile = useCallback(async () => {
    try {
      const res = await api.me();
      setProfileFullName(res.user.fullName);
      setProfilePhone(res.user.phone || '');
      const prof = res.user.profile;
      if (prof) {
        const cNo = String(prof.consumer_number || '');
        const mNo = String(prof.meter_number || '');
        const dist = String(prof.district || districts[0]?.name || 'Khordha (Bhubaneswar)');
        const loc = String(prof.locality || '');
        const addr = String(prof.address || '');
        setProfileConsumerNo(cNo);
        setProfileMeterNo(mNo);
        setProfileDistrict(dist);
        setProfileLocality(loc);
        setProfileAddress(addr);
        setConsumerNumber((prev) => prev || cNo);
      }
    } catch {
      // Non-blocking profile preload
    }
  }, [districts]);

  useEffect(() => {
    void loadData();
    void loadProfile();
  }, [loadData, loadProfile]);

  async function selectComplaintById(id: number) {
    try {
      const res = await api.getComplaint(id);
      setSelected(res.complaint);
      setSimilar(res.similarComplaints);
      setShowReopenBox(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open grievance details.');
    }
  }

  async function handleSubmitComplaint(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('title', title.trim());
      fd.append('description', description.trim());
      fd.append('categorySlug', categorySlug);
      fd.append('district', district);
      fd.append('locality', locality.trim());
      fd.append('landmark', landmark.trim());
      fd.append('latitude', String(coords.lat));
      fd.append('longitude', String(coords.lng));
      fd.append('consumerNumber', consumerNumber.trim());
      if (photoFile) {
        fd.append('photo', photoFile);
      }

      const res = await api.submitComplaint(fd);
      setTitle('');
      setDescription('');
      setLocality('');
      setLandmark('');
      setPhotoFile(null);
      setSelected(res.complaint);
      setSimilar(res.similarComplaints);
      setTab('grievances');
      triggerBulbFlash();
      showToast(
        `Grievance ${res.complaint.complaintCode} registered${
          res.complaint.assignment ? ` & assigned to ${res.complaint.assignment.officer_name}` : ''
        }.`,
        'success'
      );
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Submission failed.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTrackLookup(e: React.FormEvent) {
    e.preventDefault();
    if (!trackCode.trim()) return;
    setError('');
    try {
      const res = await api.trackComplaint(trackCode.trim());
      setSelected(res.complaint);
      setSimilar(res.similarComplaints);
      setTab('grievances');
      showToast(`Loaded grievance ${res.complaint.complaintCode}`, 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Complaint reference not found.';
      setError(msg);
      showToast(msg, 'error');
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileSaving(true);
    setError('');
    try {
      await api.updateProfile({
        fullName: profileFullName.trim(),
        phone: profilePhone.trim(),
        consumerNumber: profileConsumerNo.trim(),
        meterNumber: profileMeterNo.trim(),
        district: profileDistrict,
        locality: profileLocality.trim(),
        address: profileAddress.trim(),
      });
      await loadProfile();
      triggerBulbFlash();
      showToast('Consumer profile & meter details updated.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save profile.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handlePostComment(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !commentText.trim()) return;
    setActionBusy(true);
    try {
      const res = await api.postComment(selected.id, commentText.trim());
      setSelected(res.complaint);
      setCommentText('');
      showToast('Comment posted to ticket thread.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReopen(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || reopenReason.trim().length < 5) return;
    setActionBusy(true);
    try {
      const res = await api.reopenComplaint(selected.id, reopenReason.trim());
      setSelected(res.complaint);
      setReopenReason('');
      setShowReopenBox(false);
      showToast(`Complaint ${res.complaint.complaintCode} reopened for officer follow-up.`, 'info');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reopen complaint.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setActionBusy(true);
    try {
      await api.submitFeedback(selected.id, {
        rating,
        comments: feedbackComment.trim(),
        resolvedSatisfactorily: resolvedOk,
      });
      await selectComplaintById(selected.id);
      setFeedbackComment('');
      triggerBulbFlash();
      showToast('Resolution feedback saved. Thank you!', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setActionBusy(false);
    }
  }

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  const consumerStats = useMemo(() => {
    const total = complaints.length;
    const resolved = complaints.filter((c) => c.status === 'resolved' || c.status === 'closed').length;
    const active = Math.max(0, total - resolved);
    const onTimeCount = complaints.filter((c) => !c.slaBreached).length;
    const onTimePct = total > 0 ? Math.round((onTimeCount / total) * 100) : 100;
    return { total, active, resolved, onTimePct };
  }, [complaints]);

  function getProgressStage(c: Complaint): number {
    if (c.feedback) return 5;
    if (c.status === 'resolved' || c.status === 'closed') return 4;
    if (c.status === 'in_progress' || c.status === 'under_inspection') return 3;
    if (c.status === 'assigned' || c.assignment !== null) return 2;
    return 1;
  }

  return (
    <PortalShell
      portalLabel={t('portalConsumer')}
      userName={profileFullName || user.fullName}
      userSubtitle={user.isDemo ? `Demo account · ${user.email}` : user.email}
      activeTab={tab}
      onSelectTab={(id) => setTab(id as typeof tab)}
      quickSearchValue={searchTerm}
      onQuickSearchChange={(v) => {
        setSearchTerm(v);
        if (tab !== 'grievances') setTab('grievances');
      }}
      quickSearchPlaceholder="Search ticket ID or locality..."
      notificationCount={unreadCount}
      onBellClick={() => setTab('notifications')}
      navItems={[
        { id: 'grievances', label: t('tabMyGrievances'), icon: ListChecks, badge: complaints.length },
        { id: 'new', label: t('tabLodgeNew'), icon: FilePlus2 },
        { id: 'track', label: t('tabTrackId'), icon: Search },
        { id: 'profile', label: t('tabProfileMeter'), icon: Gauge },
        { id: 'notifications', label: t('tabNotifications'), icon: Bell, badge: unreadCount },
      ]}
    >
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white font-display">
            {profileFullName || user.fullName}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {user.isDemo ? 'Demonstration consumer workspace · ' : ''}
            {profileConsumerNo ? `Consumer #${profileConsumerNo}` : 'Submit grievances in Odia, Hindi, or English'}
            {profileMeterNo ? ` · Meter ${profileMeterNo}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowTour((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>{t('quickGuide')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('new')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('tabLodgeNew')}</span>
          </button>
        </div>
      </div>

      {/* Dismissible 3-Step Onboarding Guide */}
      {showTour && (
        <div className="p-4 sm:p-5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-blue-900 dark:text-blue-200 uppercase tracking-wider">
              {t('quickGuide')} · 3 Steps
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
              <p className="font-bold text-slate-900 dark:text-white">1. Lodge &amp; Pin Location</p>
              <p className="text-slate-600 dark:text-slate-400">
                File grievances in Odia, Hindi, or English with map pin and optional photo evidence.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-white dark:bg-[#111A2E] border border-blue-100 dark:border-slate-800 space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">2. Track SLA Progress</p>
              <p className="text-slate-600 dark:text-slate-400">
                Follow live officer assignment, inspection notes, and SLA countdown on the 5-step tracker.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-white dark:bg-[#111A2E] border border-blue-100 dark:border-slate-800 space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">3. Verify or Reopen</p>
              <p className="text-slate-600 dark:text-slate-400">
                Rate completed repairs or reopen the ticket immediately if your supply issue returns.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Personal Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('consumerTotalFiled')}</p>
          <p className="text-2xl font-bold font-mono-num text-slate-950 dark:text-white mt-1">
            {num(consumerStats.total)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('consumerActiveTickets')}</p>
          <p className="text-2xl font-bold font-mono-num text-amber-600 dark:text-amber-400 mt-1">
            {num(consumerStats.active)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('consumerResolvedTickets')}</p>
          <p className="text-2xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400 mt-1">
            {num(consumerStats.resolved)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('consumerAvgSla')}</p>
          <p className="text-2xl font-bold font-mono-num text-blue-600 dark:text-blue-400 mt-1">
            {num(consumerStats.onTimePct)}%
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-1 font-semibold bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-md hover:bg-red-100 dark:hover:bg-red-950 cursor-pointer shrink-0"
          >
            {t('retry')}
          </button>
        </div>
      )}

      {/* Tab: New Grievance */}
      {tab === 'new' && (
        <form onSubmit={handleSubmitComplaint} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Submit New Electricity Grievance
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Write in English, Odia (ଓଡ଼ିଆ), or Hindi (हिन्दी). BijliAI automatically detects language,
              suggests priority, and auto-routes to your district officer.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Issue Category
                </label>
                <select
                  value={categorySlug}
                  onChange={(e) => setCategorySlug(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {categories.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name} (SLA {num(c.sla_hours)}h)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  District
                </label>
                <select
                  value={district}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDistrict(val);
                    const found = districts.find((d) => d.name === val);
                    if (found) setCoords({ lat: found.lat, lng: found.lng });
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {districts.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Complaint Title
              </label>
              <input
                required
                minLength={5}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Transformer sparking near Saheed Nagar market"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Detailed Description
              </label>
              <textarea
                required
                minLength={10}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe duration of outage, voltage problem, meter fault, or safety hazard..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Locality / Ward
                </label>
                <input
                  required
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  placeholder="e.g. Saheed Nagar"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Landmark (Optional)
                </label>
                <input
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="Near Rupali Square"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Consumer No. (Optional)
                </label>
                <input
                  value={consumerNumber}
                  onChange={(e) => setConsumerNumber(e.target.value)}
                  placeholder="OD-BHU-10482"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Photo Evidence (JPEG, PNG, or WebP up to 5MB)
              </label>
              <label className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                <Upload className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <span>
                  {photoFile
                    ? `${photoFile.name} (${Math.round(photoFile.size / 1024)} KB)`
                    : 'Choose image file...'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="cta-electric w-full py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Submitting & Running AI Triage...' : 'Submit Grievance'}
            </button>
          </div>

          <div className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">Location Pin Picker</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click anywhere on the Odisha map to pinpoint the fault
                </p>
              </div>
              <span className="text-[11px] font-mono-num text-blue-600 dark:text-blue-400">
                {coords.lat}, {coords.lng}
              </span>
            </div>
            <ComplaintMap
              pickerMode
              selectedCoords={coords}
              onPickLocation={(lat, lng) => setCoords({ lat, lng })}
              heightClass="h-[340px]"
            />
          </div>
        </form>
      )}

      {/* Tab: Track by ID */}
      {tab === 'track' && (
        <div className="max-w-xl p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Track Complaint by Reference ID
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Enter your complaint code (e.g. BJL-2026-0101) to view real-time status, officer assignment, and
            field timeline.
          </p>
          <form onSubmit={handleTrackLookup} className="flex gap-2">
            <input
              required
              value={trackCode}
              onChange={(e) => setTrackCode(e.target.value)}
              placeholder="BJL-2026-0101"
              className="flex-1 px-3 py-2 text-sm font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 uppercase"
            />
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
            >
              Track
            </button>
          </form>
        </div>
      )}

      {/* Tab: Profile & Meter Management */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">{t('tabProfileMeter')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Keep your Odisha electricity consumer number, meter ID, and service locality up to date for
                faster triage.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  required
                  value={profileFullName}
                  onChange={(e) => setProfileFullName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mobile Number
                </label>
                <input
                  required
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Consumer Account No.
                </label>
                <input
                  value={profileConsumerNo}
                  onChange={(e) => setProfileConsumerNo(e.target.value)}
                  placeholder="OD-BHU-10482"
                  className="w-full px-3 py-2 text-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Electricity Meter Serial No.
                </label>
                <input
                  value={profileMeterNo}
                  onChange={(e) => setProfileMeterNo(e.target.value)}
                  placeholder="MTR-SN-88342"
                  className="w-full px-3 py-2 text-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Service District
                </label>
                <select
                  value={profileDistrict}
                  onChange={(e) => setProfileDistrict(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {districts.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Locality / Feeder Area
                </label>
                <input
                  value={profileLocality}
                  onChange={(e) => setProfileLocality(e.target.value)}
                  placeholder="e.g. Patia, Saheed Nagar"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Premises Address
              </label>
              <textarea
                rows={2}
                value={profileAddress}
                onChange={(e) => setProfileAddress(e.target.value)}
                placeholder="Plot / House No., Street, Ward..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={profileSaving}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {profileSaving ? t('loading') : t('saveChanges')}
            </button>
          </form>

          <div className="lg:col-span-5 space-y-4">
            <div className="p-5 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3">
              <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">Linked Connection Summary</p>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Consumer ID</p>
                  <p className="font-mono-num font-bold text-slate-950 dark:text-white mt-0.5">
                    {profileConsumerNo || 'Not set'}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Meter No.</p>
                  <p className="font-mono-num font-bold text-slate-950 dark:text-white mt-0.5">
                    {profileMeterNo || 'Not set'}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Account email: <span className="font-mono-num">{user.email}</span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Notifications */}
      {tab === 'notifications' && (
        <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Notifications &amp; Status Alerts
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await api.markAllNotificationsRead();
                  await loadData();
                  showToast('All notifications marked read.', 'info');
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
              title="No notifications recorded yet"
              description="Status transitions, officer assignments, and resolution alerts will appear here."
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
                        await loadData();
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

      {/* Tab: My Grievances */}
      {tab === 'grievances' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* List */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
              <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by ID, locality, or title..."
                className="w-full text-xs bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
              />
            </div>

            {loading ? (
              <CircuitLoader label={t('loading')} />
            ) : complaints.length === 0 ? (
              <EmptyPlugState
                title={t('emptyGrievancesTitle')}
                description={t('emptyGrievancesDesc')}
                actionLabel={t('tabLodgeNew')}
                onAction={() => setTab('new')}
              />
            ) : (
              <div className="space-y-2.5 max-h-[720px] overflow-y-auto pr-0.5">
                {complaints.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void selectComplaintById(c.id)}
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
                ))}
              </div>
            )}
          </div>

          {/* Detail Panel */}
          <div className="lg:col-span-7">
            {!selected ? (
              <EmptyPlugState
                title="Select a grievance"
                description="Choose a grievance from your list to inspect timeline updates, AI triage summary, and SLA progress."
              />
            ) : (
              <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                        {selected.complaintCode}
                      </span>
                      <span>·</span>
                      <span>{CATEGORY_LABELS[selected.categorySlug] || selected.categorySlug}</span>
                      {selected.isDemo && <span>· Demo record</span>}
                    </div>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white mt-1">{selected.title}</h2>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusIndicator status={selected.status} />
                    <PriorityIndicator priority={selected.priority} />
                    <SlaTimerBadge
                      slaDueAt={selected.slaDueAt}
                      status={selected.status}
                      slaBreached={selected.slaBreached}
                    />
                  </div>
                </div>

                {/* Visual 5-Step Progress Tracker */}
                {(() => {
                  const stage = getProgressStage(selected);
                  const steps = [
                    { step: 1, label: 'Submitted' },
                    { step: 2, label: 'Assigned' },
                    { step: 3, label: 'In Progress' },
                    { step: 4, label: 'Resolved' },
                    { step: 5, label: 'Feedback' },
                  ];
                  return (
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="grid grid-cols-5 gap-1.5 items-center">
                        {steps.map((s) => {
                          const done = stage >= s.step;
                          const current = stage === s.step;
                          return (
                            <div key={s.step} className="flex flex-col items-center text-center gap-1.5">
                              <div className="w-full flex items-center">
                                <div
                                  className={`h-1 flex-1 rounded-l-full ${
                                    s.step === 1
                                      ? 'bg-transparent'
                                      : done
                                        ? 'bg-blue-600'
                                        : 'bg-slate-200 dark:bg-slate-700'
                                  }`}
                                />
                                <div
                                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                    done
                                      ? 'bg-blue-600 text-white'
                                      : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                  } ${current ? 'ring-4 ring-blue-600/20' : ''}`}
                                >
                                  {done && stage > s.step ? (
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : (
                                    num(s.step)
                                  )}
                                </div>
                                <div
                                  className={`h-1 flex-1 rounded-r-full ${
                                    s.step === 5
                                      ? 'bg-transparent'
                                      : stage > s.step
                                        ? 'bg-blue-600'
                                        : 'bg-slate-200 dark:bg-slate-700'
                                  }`}
                                />
                              </div>
                              <span
                                className={`text-[10px] sm:text-[11px] font-medium leading-tight ${
                                  done ? 'text-slate-900 dark:text-white' : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {s.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                  <p className="leading-relaxed">{selected.description}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      {selected.locality}, {selected.district}
                    </span>
                    {selected.assignment && (
                      <span>
                        Assigned Officer:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {selected.assignment.officer_name}
                        </strong>
                      </span>
                    )}
                    {selected.slaDueAt && (
                      <span className="font-mono-num">
                        Target SLA: {new Date(selected.slaDueAt).toLocaleString(locale)}
                        {selected.slaBreached ? ' (Escalated)' : ''}
                      </span>
                    )}
                  </div>
                </div>

                {/* Rich AI Triage & Similar Complaints */}
                <AIInsightsPanel
                  aiAnalysis={selected.aiAnalysis}
                  similar={similar}
                  canReanalyze={false}
                />

                {/* Attachments with ImageLightbox */}
                {selected.attachments.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white">Attachments</h3>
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

                {/* Clean Dot Timeline (no border-l-4 stripe) */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">Status History Timeline</h3>
                  <div className="space-y-3">
                    {selected.history.map((h, idx) => (
                      <div key={h.id} className="flex items-start gap-3 text-xs">
                        <div className="flex flex-col items-center pt-1">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${
                              idx === 0 ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          />
                        </div>
                        <div className="flex-1 pb-2 border-b border-slate-100 dark:border-slate-800 last:border-b-0 space-y-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {STATUS_LABELS[h.to_status] || h.to_status}
                            </span>
                            <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono-num">
                              {new Date(h.created_at).toLocaleString(locale)}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300">{h.notes}</p>
                          {h.field_inspection_notes && (
                            <p className="text-[11px] text-blue-700 dark:text-blue-400">
                              Inspection: {h.field_inspection_notes}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Reopen or Feedback after Resolution */}
                {(selected.status === 'resolved' || selected.status === 'closed') && (
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                        Resolution Verification &amp; Rating
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowReopenBox((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Issue still persists? Reopen Grievance</span>
                      </button>
                    </div>

                    {showReopenBox && (
                      <form
                        onSubmit={handleReopen}
                        className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800"
                      >
                        <textarea
                          required
                          minLength={5}
                          rows={2}
                          value={reopenReason}
                          onChange={(e) => setReopenReason(e.target.value)}
                          placeholder="Explain why power or billing issue is still unresolved..."
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={actionBusy}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 cursor-pointer"
                        >
                          Confirm Reopen
                        </button>
                      </form>
                    )}

                    {selected.feedback ? (
                      <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1">
                        <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                          Feedback Submitted: {num(selected.feedback.rating)}/5 Stars
                        </p>
                        <p>{selected.feedback.comments}</p>
                      </div>
                    ) : (
                      <form onSubmit={handleFeedback} className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span className="font-medium text-slate-700 dark:text-slate-300">Rating:</span>
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => setRating(star)}
                                className="p-1 cursor-pointer"
                                aria-label={`${star} star rating`}
                              >
                                <Star
                                  className={`w-4 h-4 ${
                                    star <= rating
                                      ? 'text-amber-500 fill-amber-500'
                                      : 'text-slate-300 dark:text-slate-600'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                          <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={resolvedOk}
                              onChange={(e) => setResolvedOk(e.target.checked)}
                            />
                            <span>Resolved satisfactorily</span>
                          </label>
                        </div>
                        <div className="flex gap-2">
                          <input
                            required
                            minLength={3}
                            value={feedbackComment}
                            onChange={(e) => setFeedbackComment(e.target.value)}
                            placeholder="Share resolution experience..."
                            className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            disabled={actionBusy}
                            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
                          >
                            Submit Feedback
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* Comments Thread */}
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                    <MessageSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                    <span>Officer &amp; Consumer Updates ({num(selected.comments.length)})</span>
                  </h3>
                  {selected.comments.length > 0 && (
                    <div className="space-y-2 max-h-44 overflow-y-auto">
                      {selected.comments.map((cm) => (
                        <div
                          key={cm.id}
                          className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                        >
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {cm.author_name} ({cm.author_role})
                            </span>
                            <span className="font-mono-num">
                              {new Date(cm.created_at).toLocaleString(locale)}
                            </span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300">{cm.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  <form onSubmit={handlePostComment} className="flex gap-2">
                    <input
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add follow-up details or landmark note..."
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={actionBusy || !commentText.trim()}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                    >
                      Send
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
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
