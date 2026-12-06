import type {
  AnalyticsOverview,
  AuthUser,
  CategoryMeta,
  CommunityCluster,
  Complaint,
  DistrictCoord,
  LocalitySearchResult,
  NotificationItem,
  OutageReportSummary,
  PowerNotice,
  PublicLiveEvent,
  PublicLiveMapMarker,
  PublicLiveStats,
  SimilarComplaintMatch,
  WeatherAdvisoryResponse,
} from '../types';

// Keep JWT strictly in JS memory rather than localStorage/sessionStorage;
// persistent sessions use httpOnly cookies via /api/auth/refresh
let memoryToken: string | null = null;
let tokenExpiresAtMs: number | null = null;

export function setAuthToken(token: string | null, expiresInSeconds?: number): void {
  memoryToken = token;
  if (!token) {
    tokenExpiresAtMs = null;
  } else if (typeof expiresInSeconds === 'number' && expiresInSeconds > 0) {
    tokenExpiresAtMs = Date.now() + expiresInSeconds * 1000;
  } else {
    tokenExpiresAtMs = Date.now() + 2 * 3600 * 1000;
  }
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function getTokenExpiresAtMs(): number | null {
  return tokenExpiresAtMs;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers, credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () =>
    request<{ status: string; database: string; aiEngine: string; timestamp: string }>('/api/health'),

  meta: () =>
    request<{ categories: CategoryMeta[]; districts: DistrictCoord[] }>('/api/complaints/meta/categories'),

  // Public Live Platform Telemetry
  publicLiveStats: () => request<PublicLiveStats>('/api/public/live-stats'),

  publicLiveMap: () =>
    request<{ markers: PublicLiveMapMarker[]; timestamp: string }>('/api/public/live-map'),

  publicLiveFeedSnapshot: () =>
    request<{ events: PublicLiveEvent[]; timestamp: string }>('/api/public/live-feed-snapshot'),

  // Public Power Alerts & Notice Board
  publicNotices: (params?: { type?: string; locality?: string; date?: string; timeframe?: string }) => {
    const qs = params ? `?${new URLSearchParams(params as Record<string, string>).toString()}` : '';
    return request<{
      notices: PowerNotice[];
      knownLocalities: Array<{ locality: string; district: string; lat: number; lng: number }>;
      timestamp: string;
    }>(`/api/public/notices${qs}`);
  },

  publicNoticesToday: (date?: string) =>
    request<{ date: string; notices: PowerNotice[]; timestamp: string }>(
      `/api/public/notices/today${date ? `?date=${encodeURIComponent(date)}` : ''}`
    ),

  publicNoticesUpcoming: () =>
    request<{ notices: PowerNotice[]; timestamp: string }>('/api/public/notices/upcoming'),

  publicNoticeDetail: (id: number) =>
    request<{
      notice: PowerNotice;
      relatedComplaints: Array<{
        complaint_code: string;
        category_slug: string;
        priority: string;
        status: string;
        locality: string;
        district: string;
        created_at: string;
      }>;
    }>(`/api/public/notices/${id}`),

  publicSearchLocality: (q: string) =>
    request<LocalitySearchResult>(`/api/public/notices/search?q=${encodeURIComponent(q)}`),

  publicOutageStatus: () =>
    request<{ ongoing: PowerNotice[]; serverTime: string }>('/api/public/outage-status'),

  publicSafetyAlert: () => request<{ alerts: PowerNotice[] }>('/api/public/safety-alert'),

  publicOutageReportsSummary: (locality?: string) =>
    request<OutageReportSummary>(
      `/api/public/outage-reports/summary${locality ? `?locality=${encodeURIComponent(locality)}` : ''}`
    ),

  submitOutageReport: (payload: { locality: string; district?: string; hasPower: boolean }) =>
    request<{ recorded: boolean; summary: OutageReportSummary }>('/api/public/outage-reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  subscribeNoticeAlert: (payload: { locality: string; district?: string; contact: string; channel: 'email' | 'sms' }) =>
    request<{ message: string }>('/api/public/notices/subscribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  publicWeatherAdvisory: () => request<WeatherAdvisoryResponse>('/api/public/weather-advisory'),

  // Auth
  login: (email: string, password: string, rememberMe = false) =>
    request<{ token: string; expiresIn?: number; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, rememberMe }),
    }),

  register: (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    consumerNumber?: string;
    meterNumber?: string;
    district?: string;
    locality?: string;
    address?: string;
    rememberMe?: boolean;
  }) =>
    request<{ token: string; expiresIn?: number; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  restoreSession: async (): Promise<{ token: string; expiresIn?: number; user: AuthUser } | null> => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: memoryToken ? { Authorization: `Bearer ${memoryToken}` } : undefined,
      });
      if (!res.ok) return null;
      return (await res.json()) as { token: string; expiresIn?: number; user: AuthUser };
    } catch {
      return null;
    }
  },

  refreshToken: () =>
    request<{ token: string; expiresIn?: number; user: AuthUser }>('/api/auth/refresh', { method: 'POST' }),

  logout: () => request<{ message: string }>('/api/auth/logout', { method: 'POST' }),

  me: () => request<{ user: AuthUser }>('/api/auth/me'),

  updateProfile: (payload: Record<string, string>) =>
    request<{ message: string }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Complaints
  listComplaints: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : '';
    return request<{
      complaints: Complaint[];
      pagination: { page: number; limit: number; total: number; totalPages?: number };
    }>(`/api/complaints${qs}`);
  },

  trackComplaint: (code: string) =>
    request<{ complaint: Complaint; similarComplaints: SimilarComplaintMatch[] }>(
      `/api/complaints/track/${encodeURIComponent(code)}`
    ),

  getComplaint: (id: number) =>
    request<{ complaint: Complaint; similarComplaints: SimilarComplaintMatch[] }>(`/api/complaints/${id}`),

  submitComplaint: (formData: FormData) =>
    request<{ complaint: Complaint; similarComplaints: SimilarComplaintMatch[] }>('/api/complaints', {
      method: 'POST',
      body: formData,
    }),

  postComment: (id: number, message: string) =>
    request<{ complaint: Complaint }>(`/api/complaints/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  reopenComplaint: (id: number, reason: string) =>
    request<{ complaint: Complaint }>(`/api/complaints/${id}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  submitFeedback: (
    id: number,
    payload: { rating: number; comments: string; resolvedSatisfactorily: boolean }
  ) =>
    request<{ message: string }>(`/api/complaints/${id}/feedback`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reanalyzeComplaint: (id: number) =>
    request<{ complaint: Complaint }>(`/api/complaints/${id}/analyze`, {
      method: 'POST',
    }),

  // Officer
  officerQueue: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : '';
    return request<{
      complaints: Complaint[];
      officerScope: Record<string, unknown> | null;
      pagination?: { page: number; limit: number; total: number; totalPages: number };
    }>(`/api/officer/complaints${qs}`);
  },

  officerDirectory: () =>
    request<{
      officers: Array<Record<string, unknown>>;
      departments: Array<{ id: number; name: string; code: string; zone: string }>;
    }>('/api/officer/directory'),

  assignComplaint: (id: number, payload: { officerId?: number; departmentId?: number; notes?: string }) =>
    request<{ complaint: Complaint }>(`/api/officer/complaints/${id}/assign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateComplaintStatus: (
    id: number,
    payload: { status: string; priority?: string; notes: string; fieldInspectionNotes?: string; resolutionProof?: File | null }
  ) => {
    if (payload.resolutionProof) {
      const fd = new FormData();
      fd.append('status', payload.status);
      if (payload.priority) fd.append('priority', payload.priority);
      fd.append('notes', payload.notes);
      if (payload.fieldInspectionNotes) fd.append('fieldInspectionNotes', payload.fieldInspectionNotes);
      fd.append('resolutionProof', payload.resolutionProof);
      return request<{ complaint: Complaint }>(`/api/officer/complaints/${id}/status`, {
        method: 'PATCH',
        body: fd,
      });
    }
    return request<{ complaint: Complaint }>(`/api/officer/complaints/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  updateClusterStatus: (id: number, status: 'active' | 'under_inspection' | 'resolved') =>
    request<{ message: string }>(`/api/officer/clusters/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  mergeClusterComplaint: (clusterId: number, complaintCode: string) =>
    request<{ message: string }>(`/api/officer/clusters/${clusterId}/merge`, {
      method: 'POST',
      body: JSON.stringify({ complaintCode }),
    }),

  splitClusterComplaint: (clusterId: number, complaintId: number) =>
    request<{ message: string }>(`/api/officer/clusters/${clusterId}/members/${complaintId}`, {
      method: 'DELETE',
    }),

  // Notice Board Admin/Officer CRUD
  adminNotices: () => request<{ notices: Array<Record<string, unknown>> }>('/api/admin/notices'),
  createAdminNotice: (payload: {
    title: string;
    body: string;
    noticeType: string;
    locality: string;
    district: string;
    startsAt: string;
    endsAt?: string | null;
    affectedConsumers?: number | null;
    helpline?: string;
  }) =>
    request<{ notice: Record<string, unknown> }>('/api/admin/notices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAdminNotice: (id: number, payload: Record<string, unknown>) =>
    request<{ notice: Record<string, unknown> }>(`/api/admin/notices/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteAdminNotice: (id: number) =>
    request<{ message: string }>(`/api/admin/notices/${id}`, {
      method: 'DELETE',
    }),

  // Analytics & Notifications
  analyticsOverview: (scope: 'all' | 'live' = 'all') =>
    request<AnalyticsOverview>(`/api/analytics/overview?scope=${scope}`),

  downloadAnalyticsCsv: async (scope: 'all' | 'live' = 'all') => {
    const headers = new Headers();
    if (memoryToken) headers.set('Authorization', `Bearer ${memoryToken}`);
    const res = await fetch(`/api/analytics/export.csv?scope=${scope}`, { headers, credentials: 'include' });
    if (!res.ok) throw new Error('Unable to export CSV report.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bijliai-report-${scope}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },

  downloadAnalyticsPdf: async (scope: 'all' | 'live' = 'all') => {
    const headers = new Headers();
    if (memoryToken) headers.set('Authorization', `Bearer ${memoryToken}`);
    const res = await fetch(`/api/analytics/export.pdf?scope=${scope}`, { headers, credentials: 'include' });
    if (!res.ok) throw new Error('Unable to export PDF report.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bijliai-report-${scope}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  },

  communityClusters: () => request<{ clusters: CommunityCluster[] }>('/api/analytics/clusters'),

  notifications: () => request<{ notifications: NotificationItem[] }>('/api/notifications'),
  markNotificationRead: (id: number) =>
    request<{ message: string }>(`/api/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () =>
    request<{ message: string }>('/api/notifications/read-all', { method: 'POST' }),

  // Admin
  adminUsers: (role = 'all') =>
    request<{ users: Array<Record<string, unknown>> }>(`/api/admin/users?role=${role}`),
  adminUpdateUser: (id: number, payload: { role?: string; isActive?: boolean }) =>
    request<{ message: string }>(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminCreateOfficer: (payload: Record<string, unknown>) =>
    request<{ message: string; userId: number }>('/api/admin/officers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminDepartments: () =>
    request<{ departments: Array<Record<string, unknown>> }>('/api/admin/departments'),
  adminCreateDepartment: (payload: Record<string, unknown>) =>
    request<{ id: number; message: string }>('/api/admin/departments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateDepartment: (id: number, payload: Record<string, unknown>) =>
    request<{ message: string }>(`/api/admin/departments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminDeleteDepartment: (id: number) =>
    request<{ message: string }>(`/api/admin/departments/${id}`, {
      method: 'DELETE',
    }),
  adminCategories: () => request<{ categories: Array<Record<string, unknown>> }>('/api/admin/categories'),
  adminCreateCategory: (payload: Record<string, unknown>) =>
    request<{ id: number; message: string }>('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateCategory: (id: number, payload: { slaHours?: number; isActive?: boolean }) =>
    request<{ message: string }>(`/api/admin/categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminLogs: (params?: { role?: string; action?: string; dateFrom?: string; dateTo?: string; search?: string }) => {
    const clean: Record<string, string> = {};
    if (params?.role) clean.role = params.role;
    if (params?.action) clean.action = params.action;
    if (params?.dateFrom) clean.dateFrom = params.dateFrom;
    if (params?.dateTo) clean.dateTo = params.dateTo;
    if (params?.search) clean.search = params.search;
    const qs = Object.keys(clean).length ? `?${new URLSearchParams(clean).toString()}` : '';
    return request<{ logs: Array<Record<string, unknown>> }>(`/api/admin/logs${qs}`);
  },
  adminEmailOutbox: () =>
    request<{ emails: Array<Record<string, unknown>> }>('/api/admin/email-outbox'),
  adminRunSlaCheck: () =>
    request<{ escalatedCount: number }>('/api/admin/sla-check', { method: 'POST' }),
  adminSystem: () => request<{ system: Record<string, unknown> }>('/api/admin/system'),
};
