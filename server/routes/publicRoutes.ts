import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { type AuthRequest, logActivity, tryAttachAuthUser } from '../auth.ts';
import { ODISHA_DISTRICTS, ODISHA_KNOWN_LOCALITIES } from '../config.ts';
import { liveEventBus, type NoticeStreamEvent, type PublicLiveEvent } from '../liveEvents.ts';
import { createRateLimiter } from '../rateLimit.ts';
import { queueEmailStub } from '../sla.ts';

interface CachedWeatherResult {
  fetchedAt: number;
  data: {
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
  };
}

let weatherCache: CachedWeatherResult | null = null;

function formatNoticeRow(row: Record<string, unknown>, nowMs = Date.now()) {
  const startMs = Date.parse(String(row.starts_at));
  const endMs = row.ends_at ? Date.parse(String(row.ends_at)) : null;
  const isOngoing =
    Number(row.is_active) === 1 &&
    !Number.isNaN(startMs) &&
    startMs <= nowMs &&
    (endMs === null || (!Number.isNaN(endMs) && endMs >= nowMs));

  const isUpcoming = Number(row.is_active) === 1 && !Number.isNaN(startMs) && startMs > nowMs;
  const isPast = endMs !== null && !Number.isNaN(endMs) && endMs < nowMs;
  const remainingSeconds =
    isOngoing && endMs !== null ? Math.max(0, Math.floor((endMs - nowMs) / 1000)) : null;

  return {
    id: Number(row.id),
    title: String(row.title),
    body: String(row.body),
    noticeType: String(row.notice_type) as 'planned' | 'emergency' | 'general' | 'safety',
    locality: String(row.locality),
    district: String(row.district),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    startsAt: String(row.starts_at),
    endsAt: row.ends_at ? String(row.ends_at) : null,
    affectedConsumers:
      row.affected_consumers !== null && row.affected_consumers !== undefined
        ? Number(row.affected_consumers)
        : null,
    helpline: String(row.helpline || '1912'),
    isActive: Number(row.is_active) === 1,
    isDemo: Number(row.is_demo) === 1,
    postedByName: row.posted_by_name ? String(row.posted_by_name) : 'BijliAI Operations Desk',
    postedByRole: row.posted_by_role ? String(row.posted_by_role) : 'admin',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    isOngoing,
    isUpcoming,
    isPast,
    remainingSeconds,
  };
}

function getRecentEventsFromDb(db: DatabaseSync): PublicLiveEvent[] {
  const rows = db
    .prepare(
      `SELECT h.id, h.to_status, h.created_at,
              c.complaint_code, c.category_slug, c.locality, c.district, c.priority, c.is_demo
       FROM complaint_status_history h
       JOIN complaints c ON c.id = h.complaint_id
       ORDER BY h.id DESC
       LIMIT 12`
    )
    .all() as Array<{
    id: number;
    to_status: string;
    created_at: string;
    complaint_code: string;
    category_slug: string;
    locality: string;
    district: string;
    priority: string;
    is_demo: number;
  }>;

  return rows.map((r) => {
    let type: PublicLiveEvent['type'] = 'status_updated';
    let summaryText = `Complaint ${r.complaint_code} updated to ${r.to_status.replace(/_/g, ' ')} in ${r.locality}, ${r.district}`;
    if (r.to_status === 'submitted') {
      type = 'complaint_created';
      summaryText = `New ${r.category_slug.replace(/_/g, ' ')} grievance ${r.complaint_code} logged in ${r.locality}, ${r.district}`;
    } else if (r.to_status === 'resolved' || r.to_status === 'closed') {
      type = 'complaint_resolved';
      summaryText = `Grievance ${r.complaint_code} resolved in ${r.locality}, ${r.district}`;
    }
    return {
      id: `hist-${r.id}`,
      type,
      complaintCode: r.complaint_code,
      categorySlug: r.category_slug,
      locality: r.locality,
      district: r.district,
      priority: r.priority,
      status: r.to_status,
      summaryText,
      isDemo: r.is_demo === 1,
      timestamp: r.created_at,
    };
  });
}

function getLiveStatsSnapshot(db: DatabaseSync) {
  const totals = db
    .prepare(
      `SELECT
         COUNT(*) as total_complaints,
         SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) as resolved_total,
         SUM(CASE WHEN status IN ('resolved', 'closed') AND date(COALESCE(resolved_at, updated_at)) = date('now') THEN 1 ELSE 0 END) as resolved_today,
         SUM(CASE WHEN status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) as active_complaints,
         SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END) as demo_count,
         SUM(CASE WHEN is_demo = 0 THEN 1 ELSE 0 END) as live_count,
         ROUND(AVG(CASE WHEN resolved_at IS NOT NULL THEN (julianday(resolved_at) - julianday(created_at)) * 24 END), 1) as avg_resolution_hours
       FROM complaints`
    )
    .get() as Record<string, number | null>;

  const total = Number(totals.total_complaints || 0);
  const resolvedTotal = Number(totals.resolved_total || 0);
  const resolutionRatePct = total > 0 ? Math.round((resolvedTotal / total) * 100) : 0;

  const byCategory = db
    .prepare(
      `SELECT category_slug as category, COUNT(*) as count
       FROM complaints
       GROUP BY category_slug
       ORDER BY count DESC`
    )
    .all() as Array<{ category: string; count: number }>;

  return {
    totalComplaints: total,
    resolvedTotal,
    resolvedToday: Number(totals.resolved_today || 0),
    activeComplaints: Number(totals.active_complaints || 0),
    resolutionRatePct,
    avgResolutionHours: totals.avg_resolution_hours !== null ? Math.max(0.1, Number(totals.avg_resolution_hours)) : 0,
    demoCount: Number(totals.demo_count || 0),
    liveCount: Number(totals.live_count || 0),
    byCategory,
    dataSource: 'BijliAI platform database',
    timestamp: new Date().toISOString(),
  };
}

function getOutageReportsSummary(db: DatabaseSync, locality?: string) {
  const cleanLocality = locality?.trim();

  const topLocalities = db
    .prepare(
      `SELECT locality, district,
              SUM(CASE WHEN has_power = 0 THEN 1 ELSE 0 END) as no_power_count,
              SUM(CASE WHEN has_power = 1 THEN 1 ELSE 0 END) as has_power_count,
              MAX(grouped_with_cluster_id) as cluster_id
       FROM outage_reports
       WHERE reported_at >= datetime('now', '-30 minutes')
       GROUP BY locality, district
       ORDER BY no_power_count DESC
       LIMIT 6`
    )
    .all() as Array<{
    locality: string;
    district: string;
    no_power_count: number;
    has_power_count: number;
    cluster_id: number | null;
  }>;

  const targetLocality =
    cleanLocality ||
    topLocalities[0]?.locality ||
    'Patia';

  const row = db
    .prepare(
      `SELECT locality, district,
              SUM(CASE WHEN has_power = 0 THEN 1 ELSE 0 END) as no_power_count,
              SUM(CASE WHEN has_power = 1 THEN 1 ELSE 0 END) as has_power_count,
              MAX(grouped_with_cluster_id) as cluster_id
       FROM outage_reports
       WHERE LOWER(locality) = LOWER(?) AND reported_at >= datetime('now', '-30 minutes')
       GROUP BY locality, district`
    )
    .get(targetLocality) as
    | {
        locality: string;
        district: string;
        no_power_count: number;
        has_power_count: number;
        cluster_id: number | null;
      }
    | undefined;

  const known = ODISHA_KNOWN_LOCALITIES.find((l) => l.locality.toLowerCase() === targetLocality.toLowerCase());
  const clusterRow = row?.cluster_id
    ? (db.prepare('SELECT cluster_code FROM complaint_similarity_groups WHERE id = ?').get(row.cluster_id) as
        | { cluster_code: string }
        | undefined)
    : undefined;

  return {
    locality: row?.locality || known?.locality || targetLocality,
    district: row?.district || known?.district || 'Khordha (Bhubaneswar)',
    noPowerCount: Number(row?.no_power_count || 0),
    hasPowerCount: Number(row?.has_power_count || 0),
    threshold: 5,
    windowMinutes: 30,
    clusterTriggered: Boolean(clusterRow || Number(row?.no_power_count || 0) >= 5),
    clusterCode: clusterRow?.cluster_code || null,
    topLocalities: topLocalities.map((t) => ({
      locality: t.locality,
      district: t.district,
      noPowerCount: Number(t.no_power_count),
      hasPowerCount: Number(t.has_power_count),
    })),
  };
}

export function createPublicRoutes(db: DatabaseSync): Router {
  const router = Router();

  const publicLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 180,
    message: 'Public telemetry rate limit exceeded. Please retry shortly.',
  });

  const voteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 20,
    message: 'Too many community outage votes from this connection. Please wait a minute.',
  });

  router.use(publicLimiter);

  // --- Platform Telemetry Endpoints ---
  router.get('/live-stats', (_req, res) => {
    res.json(getLiveStatsSnapshot(db));
  });

  router.get('/live-map', (_req, res) => {
    const markers = db
      .prepare(
        `SELECT id, complaint_code, category_slug, priority, status, district, locality,
                latitude, longitude, is_demo, created_at
         FROM complaints
         ORDER BY id DESC
         LIMIT 50`
      )
      .all() as Array<Record<string, unknown>>;

    const sanitized = markers.map((m) => ({
      id: Number(m.id),
      complaint_code: String(m.complaint_code),
      title: `${String(m.category_slug).replace(/_/g, ' ')} report`,
      category_slug: String(m.category_slug),
      priority: String(m.priority),
      status: String(m.status),
      district: String(m.district),
      locality: String(m.locality),
      latitude: Number(m.latitude),
      longitude: Number(m.longitude),
      is_demo: Number(m.is_demo),
    }));

    res.json({
      markers: sanitized,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/live-feed-snapshot', (_req, res) => {
    const busEvents = liveEventBus.getRecent();
    const seen = new Set(busEvents.map((e) => `${e.complaintCode}-${e.status}-${e.type}`));
    const dbEvents = getRecentEventsFromDb(db).filter(
      (e) => !seen.has(`${e.complaintCode}-${e.status}-${e.type}`)
    );
    const merged = [...busEvents, ...dbEvents].slice(0, 12);
    res.json({ events: merged, timestamp: new Date().toISOString() });
  });

  router.get('/live-feed', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const busEvents = liveEventBus.getRecent();
    const seen = new Set(busEvents.map((e) => `${e.complaintCode}-${e.status}-${e.type}`));
    const dbEvents = getRecentEventsFromDb(db).filter(
      (e) => !seen.has(`${e.complaintCode}-${e.status}-${e.type}`)
    );
    const initial = [...busEvents, ...dbEvents].slice(0, 10);

    res.write(`event: init\ndata: ${JSON.stringify({ events: initial })}\n\n`);

    const onEvent = (event: PublicLiveEvent) => {
      res.write(`event: activity\ndata: ${JSON.stringify(event)}\n\n`);
    };

    liveEventBus.on('live_event', onEvent);

    const heartbeat = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      liveEventBus.off('live_event', onEvent);
      res.end();
    });
  });

  // --- Power Alerts & Notice Board Public Endpoints ---
  router.get('/notices', (req, res) => {
    const { type, locality, date, timeframe = 'all' } = req.query;
    const conditions = ['n.is_active = 1'];
    const params: Array<string | number> = [];

    if (typeof type === 'string' && type !== 'all' && ['planned', 'emergency', 'general', 'safety'].includes(type)) {
      conditions.push('n.notice_type = ?');
      params.push(type);
    }
    if (typeof locality === 'string' && locality.trim()) {
      const q = `%${locality.trim()}%`;
      conditions.push('(n.locality LIKE ? OR n.district LIKE ? OR n.title LIKE ?)');
      params.push(q, q, q);
    }
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      conditions.push('(date(n.starts_at) <= ? AND (n.ends_at IS NULL OR date(n.ends_at) >= ?))');
      params.push(date, date);
    }

    const rows = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         WHERE ${conditions.join(' AND ')}
         ORDER BY CASE n.notice_type WHEN 'safety' THEN 1 WHEN 'emergency' THEN 2 WHEN 'planned' THEN 3 ELSE 4 END ASC, n.starts_at ASC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const nowMs = Date.now();
    let formatted = rows.map((r) => formatNoticeRow(r, nowMs));

    if (timeframe === 'current') {
      formatted = formatted.filter((n) => n.isOngoing);
    } else if (timeframe === 'upcoming') {
      formatted = formatted.filter((n) => n.isUpcoming || n.isOngoing);
    } else if (timeframe === 'past') {
      formatted = formatted.filter((n) => n.isPast);
    }

    res.json({
      notices: formatted,
      knownLocalities: ODISHA_KNOWN_LOCALITIES,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/notices/today', (req, res) => {
    const targetDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);

    const rows = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.is_active = 1
           AND date(n.starts_at) <= ?
           AND (n.ends_at IS NULL OR date(n.ends_at) >= ?)
         ORDER BY n.starts_at ASC`
      )
      .all(targetDate, targetDate) as Array<Record<string, unknown>>;

    const nowMs = Date.now();
    const notices = rows.map((r) => formatNoticeRow(r, nowMs));
    res.json({ date: targetDate, notices, timestamp: new Date().toISOString() });
  });

  router.get('/notices/upcoming', (_req, res) => {
    const nowIso = new Date().toISOString();
    const rows = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.is_active = 1
           AND (n.starts_at >= ? OR n.notice_type = 'general')
         ORDER BY n.starts_at ASC
         LIMIT 20`
      )
      .all(nowIso) as Array<Record<string, unknown>>;

    const nowMs = Date.now();
    res.json({
      notices: rows.map((r) => formatNoticeRow(r, nowMs)),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/notices/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    // Autocomplete suggestions combining known localities + DB localities
    const dbLocalities = db
      .prepare(`SELECT DISTINCT locality, district FROM notices WHERE is_active = 1`)
      .all() as Array<{ locality: string; district: string }>;

    const suggestionMap = new Map<string, { locality: string; district: string }>();
    for (const loc of ODISHA_KNOWN_LOCALITIES) {
      suggestionMap.set(loc.locality.toLowerCase(), { locality: loc.locality, district: loc.district });
    }
    for (const loc of dbLocalities) {
      suggestionMap.set(loc.locality.toLowerCase(), { locality: loc.locality, district: loc.district });
    }

    const suggestions = Array.from(suggestionMap.values()).filter(
      (item) =>
        !q ||
        item.locality.toLowerCase().includes(q.toLowerCase()) ||
        item.district.toLowerCase().includes(q.toLowerCase())
    );

    if (!q) {
      res.json({
        query: '',
        suggestions: suggestions.slice(0, 12),
        notices: [],
        relatedComplaintCount: 0,
        openComplaintCount: 0,
      });
      return;
    }

    const like = `%${q}%`;
    const rows = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.is_active = 1 AND (n.locality LIKE ? OR n.district LIKE ?)
         ORDER BY n.starts_at DESC`
      )
      .all(like, like) as Array<Record<string, unknown>>;

    const compCounts = db
      .prepare(
        `SELECT
           COUNT(*) as total_count,
           SUM(CASE WHEN status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) as open_count
         FROM complaints
         WHERE locality LIKE ? OR district LIKE ?`
      )
      .get(like, like) as { total_count: number; open_count: number | null };

    const nowMs = Date.now();
    res.json({
      query: q,
      suggestions: suggestions.slice(0, 8),
      notices: rows.map((r) => formatNoticeRow(r, nowMs)),
      relatedComplaintCount: Number(compCounts.total_count || 0),
      openComplaintCount: Number(compCounts.open_count || 0),
    });
  });

  // SSE stream for Notices, Outage Countdown updates, and Community Votes
  router.get('/notices/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const nowMs = Date.now();
    const activeRows = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.is_active = 1
         ORDER BY n.id DESC LIMIT 20`
      )
      .all() as Array<Record<string, unknown>>;

    res.write(
      `event: init\ndata: ${JSON.stringify({
        notices: activeRows.map((r) => formatNoticeRow(r, nowMs)),
        timestamp: new Date().toISOString(),
      })}\n\n`
    );

    const onNotice = (evt: NoticeStreamEvent) => {
      res.write(`event: notice_update\ndata: ${JSON.stringify(evt)}\n\n`);
    };

    liveEventBus.on('notice_event', onNotice);

    const heartbeat = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      liveEventBus.off('notice_event', onNotice);
      res.end();
    });
  });

  router.get('/notices/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid notice ID.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.id = ? AND n.is_active = 1`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Notice not found.' });
      return;
    }

    // Sanitized related complaints from this locality (zero PII)
    const relatedComplaints = db
      .prepare(
        `SELECT complaint_code, category_slug, priority, status, locality, district, created_at
         FROM complaints
         WHERE LOWER(locality) = LOWER(?)
         ORDER BY id DESC
         LIMIT 6`
      )
      .all(String(row.locality));

    res.json({
      notice: formatNoticeRow(row),
      relatedComplaints,
    });
  });

  router.get('/outage-status', (_req, res) => {
    const nowMs = Date.now();
    const rows = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.is_active = 1 AND n.notice_type IN ('emergency', 'planned')
         ORDER BY n.starts_at ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const ongoing = rows
      .map((r) => formatNoticeRow(r, nowMs))
      .filter((n) => n.isOngoing && n.endsAt !== null);

    res.json({
      ongoing,
      serverTime: new Date(nowMs).toISOString(),
    });
  });

  router.get('/safety-alert', (_req, res) => {
    const nowMs = Date.now();
    const rows = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.is_active = 1 AND n.notice_type = 'safety'
         ORDER BY n.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const activeAlerts = rows
      .map((r) => formatNoticeRow(r, nowMs))
      .filter((n) => !n.isPast);

    res.json({ alerts: activeAlerts });
  });

  router.get('/outage-reports/summary', (req, res) => {
    const locality = typeof req.query.locality === 'string' ? req.query.locality : undefined;
    res.json(getOutageReportsSummary(db, locality));
  });

  router.post('/outage-reports', voteLimiter, (req: AuthRequest, res) => {
    tryAttachAuthUser(db, req);
    const { locality, district, hasPower } = req.body ?? {};

    if (typeof locality !== 'string' || locality.trim().length < 2 || typeof hasPower !== 'boolean') {
      res.status(400).json({ error: 'Locality name and boolean hasPower status are required.' });
      return;
    }

    const cleanLocality = locality.trim();
    const known = ODISHA_KNOWN_LOCALITIES.find(
      (item) => item.locality.toLowerCase() === cleanLocality.toLowerCase()
    );
    const cleanDistrict =
      typeof district === 'string' && district.trim()
        ? district.trim()
        : known?.district || 'Khordha (Bhubaneswar)';

    const insertRes = db
      .prepare(
        `INSERT INTO outage_reports (locality, district, consumer_id, reporter_ip, has_power)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        known?.locality || cleanLocality,
        cleanDistrict,
        req.user?.id ?? null,
        req.ip || null,
        hasPower ? 1 : 0
      );

    const voteId = Number(insertRes.lastInsertRowid);
    const canonicalLocality = known?.locality || cleanLocality;

    const countRow = db
      .prepare(
        `SELECT COUNT(*) as cnt
         FROM outage_reports
         WHERE LOWER(locality) = LOWER(?) AND has_power = 0 AND reported_at >= datetime('now', '-30 minutes')`
      )
      .get(canonicalLocality) as { cnt: number };

    let clusterTriggered = false;
    let clusterCode: string | null = null;

    if (!hasPower && countRow.cnt >= 5) {
      clusterTriggered = true;
      let existingCluster = db
        .prepare(
          `SELECT id, cluster_code FROM complaint_similarity_groups
           WHERE LOWER(locality) = LOWER(?) AND status != 'resolved'
           ORDER BY id DESC LIMIT 1`
        )
        .get(canonicalLocality) as { id: number; cluster_code: string } | undefined;

      if (!existingCluster) {
        const prefix = cleanDistrict.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'OD');
        const cntGroups = db.prepare('SELECT COUNT(*) as c FROM complaint_similarity_groups').get() as { c: number };
        clusterCode = `CLU-${prefix}-${String(cntGroups.c + 101).padStart(4, '0')}`;
        const clusterRes = db
          .prepare(
            `INSERT INTO complaint_similarity_groups (
              cluster_code, locality, district, primary_category,
              suspected_common_issue, recommended_investigation,
              avg_similarity_score, complaint_count, status, is_demo
            ) VALUES (?, ?, ?, 'power_outage', ?, ?, 0.91, ?, 'active', 0)`
          )
          .run(
            clusterCode,
            canonicalLocality,
            cleanDistrict,
            `${countRow.cnt} residents in ${canonicalLocality} confirmed loss of supply within 30 minutes via Community Outage Check.`,
            `Dispatch feeder line patrol to verify 11kV feeder/DTR status serving ${canonicalLocality}, ${cleanDistrict}.`,
            countRow.cnt
          );
        existingCluster = { id: Number(clusterRes.lastInsertRowid), cluster_code: clusterCode };
      } else {
        clusterCode = existingCluster.cluster_code;
        db.prepare(
          `UPDATE complaint_similarity_groups
           SET complaint_count = MAX(complaint_count, ?),
               suspected_common_issue = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          countRow.cnt,
          `${countRow.cnt} residents in ${canonicalLocality} confirmed power interruption within 30 minutes via Community Outage Check.`,
          existingCluster.id
        );
      }

      const recentNotif = db
        .prepare(
          `SELECT id FROM notifications
           WHERE type = 'community_outage' AND title LIKE ? AND created_at >= datetime('now', '-30 minutes')
           LIMIT 1`
        )
        .get(`%${canonicalLocality}%`);

      if (!recentNotif) {
        const officers = db
          .prepare(
            `SELECT u.id FROM users u
             LEFT JOIN officer_profiles op ON op.user_id = u.id
             WHERE u.role IN ('officer', 'admin') AND u.is_active = 1
               AND (u.role = 'admin' OR op.assigned_district = ?)`
          )
          .all(cleanDistrict) as Array<{ id: number }>;

        for (const off of officers) {
          db.prepare(
            `INSERT INTO notifications (user_id, title, message, type)
             VALUES (?, ?, ?, 'community_outage')`
          ).run(
            off.id,
            `Community Outage Threshold Reached — ${canonicalLocality}`,
            `${countRow.cnt} consumers in ${canonicalLocality} reported power outage in the last 30 min. Auto-grouped as ${clusterCode}.`
          );
        }
      }

      db.prepare(`UPDATE outage_reports SET grouped_with_cluster_id = ? WHERE id = ?`).run(
        existingCluster.id,
        voteId
      );
    }

    logActivity(
      db,
      req.user?.id ?? null,
      req.user?.role ?? 'public',
      'COMMUNITY_OUTAGE_VOTE',
      'locality',
      canonicalLocality,
      `Reported ${hasPower ? 'power available' : 'no power'} in ${canonicalLocality}${clusterTriggered ? ` (Cluster ${clusterCode})` : ''}`,
      req.ip
    );

    liveEventBus.publishNoticeUpdate({
      id: `vote-${voteId}-${Date.now()}`,
      eventType: 'outage_vote',
      locality: canonicalLocality,
      district: cleanDistrict,
      clusterTriggered,
      clusterCode: clusterCode || undefined,
      timestamp: new Date().toISOString(),
    });

    res.status(201).json({
      recorded: true,
      summary: getOutageReportsSummary(db, canonicalLocality),
    });
  });

  router.post('/notices/subscribe', voteLimiter, (req, res) => {
    const { locality, district, contact, channel } = req.body ?? {};
    if (
      typeof locality !== 'string' ||
      locality.trim().length < 2 ||
      typeof contact !== 'string' ||
      contact.trim().length < 5
    ) {
      res.status(400).json({ error: 'Please provide a locality and valid email or phone number.' });
      return;
    }

    const safeChannel = channel === 'sms' ? 'sms' : 'email';
    if (safeChannel === 'email' && !contact.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const cleanLocality = locality.trim();
    const cleanDistrict = typeof district === 'string' && district.trim() ? district.trim() : 'Odisha';
    const cleanContact = contact.trim();

    db.prepare(
      `INSERT INTO notice_subscriptions (locality, district, contact_value, channel)
       VALUES (?, ?, ?, ?)`
    ).run(cleanLocality, cleanDistrict, cleanContact, safeChannel);

    queueEmailStub(
      db,
      cleanContact,
      `[BijliAI Alert Subscription] ${cleanLocality}`,
      `Confirmed (${safeChannel.toUpperCase()} stub): You will receive power alert notifications for ${cleanLocality}, ${cleanDistrict}.`,
      `subscription_${safeChannel}`
    );

    res.status(201).json({
      message: `Alert notification saved (${safeChannel.toUpperCase()} stub) for ${cleanLocality}.`,
    });
  });

  // Honest, real Open-Meteo weather advisory check for Odisha (never fabricates weather claims)
  router.get('/weather-advisory', async (_req, res) => {
    const now = Date.now();
    if (weatherCache && now - weatherCache.fetchedAt < 30 * 60 * 1000) {
      res.json(weatherCache.data);
      return;
    }

    const targets = ODISHA_DISTRICTS.slice(0, 4); // Bhubaneswar, Cuttack, Puri, Berhampur
    const advisories: CachedWeatherResult['data']['advisories'] = [];
    let anySuccess = false;

    try {
      const results = await Promise.allSettled(
        targets.map(async (d) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          try {
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${d.lat}&longitude=${d.lng}&daily=weather_code,precipitation_sum,wind_speed_10m_max&forecast_days=2&timezone=Asia%2FKolkata`;
            const resp = await fetch(url, { signal: controller.signal });
            if (!resp.ok) throw new Error('Weather API status error');
            const json = (await resp.json()) as {
              daily?: {
                weather_code?: number[];
                precipitation_sum?: number[];
                wind_speed_10m_max?: number[];
              };
            };
            anySuccess = true;
            const codes = json.daily?.weather_code || [];
            const rains = json.daily?.precipitation_sum || [];
            const winds = json.daily?.wind_speed_10m_max || [];

            const maxRain = Math.max(...rains.map((v) => Number(v) || 0), 0);
            const maxWind = Math.max(...winds.map((v) => Number(v) || 0), 0);
            const hasStormCode = codes.some((c) => c >= 95);
            const hasHeavyRainCode = codes.some((c) => c >= 63 && c <= 82);

            if (hasStormCode || maxWind >= 45 || maxRain >= 20 || hasHeavyRainCode) {
              advisories.push({
                district: d.name,
                condition: hasStormCode ? 'Thunderstorm Forecast' : 'Heavy Rain / Gust Advisory',
                severity: hasStormCode || maxWind >= 55 ? 'warning' : 'advisory',
                message: `Weather forecast indicates ${
                  hasStormCode ? 'thunderstorm activity' : `up to ${maxRain.toFixed(0)}mm rainfall`
                } in ${d.name} over the next 48 hours. Precautionary outages or line trips may occur; keep helpline 1912 handy.`,
                maxPrecipitationMm: Number(maxRain.toFixed(1)),
                maxWindKmh: Number(maxWind.toFixed(1)),
              });
            }
          } finally {
            clearTimeout(timer);
          }
        })
      );
      void results;
    } catch {
      // Fall through cleanly
    }

    const payload: CachedWeatherResult['data'] = {
      advisories,
      checkedDistricts: targets.length,
      available: anySuccess,
      source: 'Open-Meteo Public Forecast API',
      checkedAt: new Date().toISOString(),
    };

    weatherCache = { fetchedAt: now, data: payload };
    res.json(payload);
  });

  return router;
}
