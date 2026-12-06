export type UserRole = 'consumer' | 'officer' | 'admin';

export interface AuthUser {
  id: number;
  fullName: string;
  email: string;
  phone?: string;
  role: UserRole;
  isDemo: boolean;
  createdAt?: string;
  profile?: Record<string, unknown> | null;
}

export interface CategoryMeta {
  id: number;
  slug: string;
  name: string;
  description: string;
  default_department?: string;
  sla_hours: number;
  is_active?: number;
}

export interface DistrictCoord {
  name: string;
  lat: number;
  lng: number;
}

export interface AIAnalysisRecord {
  engineMode: 'gemini' | 'rule_based_fallback';
  modelName: string;
  detectedLanguage: string;
  predictedCategory: string;
  confidenceScore: number;
  priorityRecommendation: 'critical' | 'high' | 'medium' | 'low';
  priorityReason: string;
  summary: string;
  sentiment: string;
  safetyFlags: string[];
  recommendedDepartment: string;
  recommendedAction: string;
  disclaimer: string;
  analyzedAt: string;
}

export interface ComplaintHistoryItem {
  id: number;
  from_status: string | null;
  to_status: string;
  notes: string;
  field_inspection_notes: string | null;
  created_at: string;
  changed_by_name: string;
  changed_by_role: string;
}

export interface ComplaintAttachment {
  id: number;
  file_name: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  created_at: string;
}

export interface ComplaintAssignment {
  id?: number;
  officer_id: number;
  officer_name: string;
  department_id: number;
  department_name: string;
  assigned_at: string;
  notes: string | null;
  is_active?: number;
}

export interface SuggestedOfficer {
  officerId: number;
  officerName: string;
  departmentId: number;
  departmentName: string;
  reason: string;
}

export interface ComplaintComment {
  id: number;
  author_id: number;
  author_name: string;
  author_role: string;
  message: string;
  is_internal: number;
  created_at: string;
}

export interface ComplaintFeedback {
  rating: number;
  comments: string;
  resolved_satisfactorily: number;
  created_at: string;
}

export interface Complaint {
  id: number;
  complaintCode: string;
  consumerId: number;
  consumerName: string;
  categorySlug: string;
  title: string;
  description: string;
  originalLanguage: string;
  translatedDescription: string | null;
  district: string;
  locality: string;
  landmark: string | null;
  latitude: number;
  longitude: number;
  consumerNumber: string | null;
  status: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  slaDueAt: string | null;
  slaBreached: boolean;
  escalatedAt: string | null;
  reopenCount: number;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  assignment: ComplaintAssignment | null;
  assignmentHistory: ComplaintAssignment[];
  suggestedOfficer: SuggestedOfficer | null;
  attachments: ComplaintAttachment[];
  history: ComplaintHistoryItem[];
  comments: ComplaintComment[];
  feedback: ComplaintFeedback | null;
  aiAnalysis: AIAnalysisRecord | null;
}

export interface SimilarComplaintMatch {
  complaintId: number;
  complaintCode: string;
  title: string;
  locality: string;
  categorySlug: string;
  status: string;
  similarityScore: number;
}

export interface CommunityCluster {
  id: number;
  clusterCode: string;
  locality: string;
  district: string;
  primaryCategory: string;
  suspectedCommonIssue: string;
  recommendedInvestigation: string;
  avgSimilarityScore: number;
  complaintCount: number;
  status: 'active' | 'under_inspection' | 'resolved';
  isDemo: boolean;
  updatedAt: string;
  relatedComplaints: Array<{
    id: number;
    complaint_code: string;
    title: string;
    category_slug: string;
    status: string;
    priority: string;
    created_at: string;
    similarity_score: number;
  }>;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  complaint_id: number | null;
  complaint_code: string | null;
  title: string;
  message: string;
  type: string;
  is_read: number;
  created_at: string;
}

export interface AnalyticsOverview {
  summary: {
    total: number;
    resolved: number;
    pending: number;
    openCritical: number;
    slaBreached: number;
    demoCount: number;
    liveCount: number;
    avgRating: number;
    totalReviews: number;
  };
  byCategory: Array<{ category: string; count: number }>;
  byPriority: Array<{ priority: string; count: number }>;
  byDistrict: Array<{ district: string; total: number; resolved: number; pending: number }>;
  byLocality: Array<{
    locality: string;
    district: string;
    total: number;
    critical_count: number;
    latitude: number;
    longitude: number;
  }>;
  officerWorkload: Array<{
    officer_name: string;
    active_tickets: number;
    resolved_tickets: number;
  }>;
  trend: Array<{ date: string; submitted: number; resolved: number }>;
  mapMarkers: Array<{
    id: number;
    complaint_code: string;
    title: string;
    category_slug: string;
    priority: string;
    status: string;
    district: string;
    locality: string;
    latitude: number;
    longitude: number;
    is_demo: number;
    created_at: string;
  }>;
}

export interface PublicLiveStats {
  totalComplaints: number;
  resolvedTotal: number;
  resolvedToday: number;
  activeComplaints: number;
  resolutionRatePct: number;
  avgResolutionHours: number;
  demoCount: number;
  liveCount: number;
  byCategory: Array<{ category: string; count: number }>;
  dataSource: string;
  timestamp: string;
}

export interface PublicLiveEvent {
  id: string;
  type: 'complaint_created' | 'status_updated' | 'complaint_resolved' | 'complaint_reopened' | 'sla_escalated';
  complaintCode: string;
  categorySlug: string;
  locality: string;
  district: string;
  priority: string;
  status: string;
  summaryText: string;
  isDemo: boolean;
  timestamp: string;
}

export interface PublicLiveMapMarker {
  id: number;
  complaint_code: string;
  title: string;
  category_slug: string;
  priority: string;
  status: string;
  district: string;
  locality: string;
  latitude: number;
  longitude: number;
  is_demo: number;
}

export type NoticeType = 'planned' | 'emergency' | 'general' | 'safety';

export interface PowerNotice {
  id: number;
  title: string;
  body: string;
  noticeType: NoticeType;
  locality: string;
  district: string;
  latitude: number;
  longitude: number;
  startsAt: string;
  endsAt: string | null;
  affectedConsumers: number | null;
  helpline: string;
  isActive: boolean;
  isDemo: boolean;
  postedByName: string;
  postedByRole: string;
  createdAt: string;
  updatedAt: string;
  isOngoing: boolean;
  isUpcoming: boolean;
  isPast: boolean;
  remainingSeconds: number | null;
}

export interface LocalitySearchResult {
  query: string;
  suggestions: Array<{ locality: string; district: string }>;
  notices: PowerNotice[];
  relatedComplaintCount: number;
  openComplaintCount: number;
}

export interface OutageReportSummary {
  locality: string;
  district: string;
  noPowerCount: number;
  hasPowerCount: number;
  threshold: number;
  windowMinutes: number;
  clusterTriggered: boolean;
  clusterCode: string | null;
  topLocalities: Array<{
    locality: string;
    district: string;
    noPowerCount: number;
    hasPowerCount: number;
  }>;
}

export interface WeatherAdvisoryResponse {
  advisories: Array<{
    district: string;
    condition: string;
    severity: 'advisory' | 'warning';
    message: string;
    maxPrecipitationMm: number;
    maxWindKmh: number;
  }>;
  checkedDistricts: number;
  available: boolean;
  source: string;
  checkedAt: string;
}
