import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { type AuthRequest, createAuthMiddleware, requireRole } from '../auth.ts';

function sanitizeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function createAnalyticsRoutes(db: DatabaseSync): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  router.use(requireAuth, requireRole('officer', 'admin'));

  router.get('/overview', (req, res) => {
    const scope = req.query.scope === 'live' ? 'live' : 'all';
    const scopeFilter = scope === 'live' ? 'WHERE is_demo = 0' : '';
    const scopeAnd = scope === 'live' ? 'AND is_demo = 0' : '';

    const summary = db
      .prepare(
        `SELECT
           COUNT(*) as total,
           SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) as resolved,
           SUM(CASE WHEN status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) as pending,
           SUM(CASE WHEN priority = 'critical' AND status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) as open_critical,
           SUM(CASE WHEN sla_breached = 1 AND status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) as sla_breached,
           SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END) as demo_count,
           SUM(CASE WHEN is_demo = 0 THEN 1 ELSE 0 END) as live_count
         FROM complaints ${scopeFilter}`
      )
      .get() as Record<string, number>;

    const byCategory = db
      .prepare(
        `SELECT category_slug as category, COUNT(*) as count
         FROM complaints ${scopeFilter}
         GROUP BY category_slug
         ORDER BY count DESC`
      )
      .all();

    const byPriority = db
      .prepare(
        `SELECT priority, COUNT(*) as count
         FROM complaints ${scopeFilter}
         GROUP BY priority`
      )
      .all();

    const byDistrict = db
      .prepare(
        `SELECT district,
                COUNT(*) as total,
                SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) as resolved,
                SUM(CASE WHEN status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) as pending
         FROM complaints ${scopeFilter}
         GROUP BY district
         ORDER BY total DESC`
      )
      .all();

    const byLocality = db
      .prepare(
        `SELECT locality, district, COUNT(*) as total,
                SUM(CASE WHEN priority = 'critical' THEN 1 ELSE 0 END) as critical_count,
                AVG(latitude) as latitude, AVG(longitude) as longitude
         FROM complaints ${scopeFilter}
         GROUP BY locality, district
         ORDER BY total DESC
         LIMIT 12`
      )
      .all();

    const officerWorkload = db
      .prepare(
        `SELECT u.full_name as officer_name,
                SUM(CASE WHEN c.status NOT IN ('resolved','closed') THEN 1 ELSE 0 END) as active_tickets,
                SUM(CASE WHEN c.status IN ('resolved','closed') THEN 1 ELSE 0 END) as resolved_tickets
         FROM users u
         JOIN officer_profiles op ON op.user_id = u.id
         LEFT JOIN complaint_assignments ca ON ca.officer_id = u.id AND ca.is_active = 1
         LEFT JOIN complaints c ON c.id = ca.complaint_id ${scopeAnd}
         WHERE u.role = 'officer'
         GROUP BY u.id`
      )
      .all();

    const trend = db
      .prepare(
        `SELECT date(created_at) as date,
                COUNT(*) as submitted,
                SUM(CASE WHEN status IN ('resolved','closed') THEN 1 ELSE 0 END) as resolved
         FROM complaints ${scopeFilter}
         GROUP BY date(created_at)
         ORDER BY date ASC
         LIMIT 14`
      )
      .all();

    const feedbackStats = db
      .prepare(
        `SELECT ROUND(AVG(f.rating), 2) as avg_rating, COUNT(*) as total_reviews
         FROM feedback f
         JOIN complaints c ON c.id = f.complaint_id
         ${scope === 'live' ? 'WHERE c.is_demo = 0' : ''}`
      )
      .get() as { avg_rating: number | null; total_reviews: number };

    const mapMarkers = db
      .prepare(
        `SELECT id, complaint_code, title, category_slug, priority, status, district, locality,
                latitude, longitude, is_demo, created_at
         FROM complaints ${scopeFilter}
         ORDER BY id DESC`
      )
      .all();

    res.json({
      summary: {
        total: summary.total || 0,
        resolved: summary.resolved || 0,
        pending: summary.pending || 0,
        openCritical: summary.open_critical || 0,
        slaBreached: summary.sla_breached || 0,
        demoCount: summary.demo_count || 0,
        liveCount: summary.live_count || 0,
        avgRating: feedbackStats.avg_rating || 0,
        totalReviews: feedbackStats.total_reviews || 0,
      },
      byCategory,
      byPriority,
      byDistrict,
      byLocality,
      officerWorkload,
      trend,
      mapMarkers,
    });
  });

  router.get('/export.csv', (req, res) => {
    const scope = req.query.scope === 'live' ? 'live' : 'all';
    const scopeFilter = scope === 'live' ? 'WHERE c.is_demo = 0' : '';

    const rows = db
      .prepare(
        `SELECT c.complaint_code, c.category_slug, c.title, c.district, c.locality,
                c.status, c.priority, c.sla_due_at, c.sla_breached, c.reopen_count,
                c.is_demo, c.created_at, c.resolved_at,
                u.full_name as consumer_name
         FROM complaints c
         JOIN users u ON u.id = c.consumer_id
         ${scopeFilter}
         ORDER BY c.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const headers = [
      'Complaint Code',
      'Category',
      'Title',
      'District',
      'Locality',
      'Status',
      'Priority',
      'SLA Deadline',
      'SLA Breached',
      'Reopen Count',
      'Consumer Name',
      'Record Type',
      'Created At',
      'Resolved At',
    ];

    const lines = [headers.map(sanitizeCsvCell).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.complaint_code,
          r.category_slug,
          r.title,
          r.district,
          r.locality,
          r.status,
          r.priority,
          r.sla_due_at || '',
          Number(r.sla_breached) === 1 ? 'YES' : 'NO',
          r.reopen_count || 0,
          r.consumer_name,
          Number(r.is_demo) === 1 ? 'DEMO' : 'LIVE',
          r.created_at,
          r.resolved_at || '',
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="bijliai-grievances-${scope}.csv"`);
    res.send(lines.join('\n'));
  });

  router.get('/export.pdf', (req, res) => {
    const scope = req.query.scope === 'live' ? 'live' : 'all';
    const scopeFilter = scope === 'live' ? 'WHERE c.is_demo = 0' : '';

    const summary = db
      .prepare(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN status IN ('resolved','closed') THEN 1 ELSE 0 END) as resolved,
                SUM(CASE WHEN status NOT IN ('resolved','closed') THEN 1 ELSE 0 END) as pending,
                SUM(CASE WHEN sla_breached = 1 AND status NOT IN ('resolved','closed') THEN 1 ELSE 0 END) as breached
         FROM complaints c ${scopeFilter}`
      )
      .get() as { total: number; resolved: number; pending: number; breached: number };

    const rows = db
      .prepare(
        `SELECT c.complaint_code, c.category_slug, c.locality, c.district, c.priority, c.status
         FROM complaints c ${scopeFilter}
         ORDER BY c.id DESC LIMIT 28`
      )
      .all() as Array<Record<string, unknown>>;

    const escapePdf = (txt: string) =>
      txt.replace(/[^\x20-\x7E]/g, '?').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

    const textLines: string[] = [
      'BijliAI - Odisha Electricity Grievance Report',
      `Scope: ${scope.toUpperCase()} | Generated: ${new Date().toISOString()}`,
      `Totals: ${summary.total || 0} logged | ${summary.resolved || 0} resolved | ${summary.pending || 0} pending | ${summary.breached || 0} SLA breached`,
      '--------------------------------------------------------------------------------',
      'CODE          | PRIORITY | STATUS               | LOCALITY / DISTRICT',
      '--------------------------------------------------------------------------------',
    ];

    for (const r of rows) {
      const code = String(r.complaint_code).padEnd(13, ' ').slice(0, 13);
      const prio = String(r.priority).padEnd(8, ' ').slice(0, 8);
      const stat = String(r.status).padEnd(20, ' ').slice(0, 20);
      const loc = `${String(r.locality)}, ${String(r.district)}`.slice(0, 38);
      textLines.push(`${code} | ${prio} | ${stat} | ${loc}`);
    }

    const contentOps = [
      'BT',
      '/F1 9 Tf',
      '40 760 Td',
      '13 TL',
      ...textLines.map((line, i) => `${i === 0 ? '' : 'T* '}(${escapePdf(line)}) Tj`),
      'ET',
    ].join('\n');

    const objects = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
      '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier >> endobj',
      `5 0 obj << /Length ${Buffer.byteLength(contentOps, 'utf8')} >> stream\n${contentOps}\nendstream endobj`,
    ];

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(pdf, 'utf8'));
      pdf += `${obj}\n`;
    }
    const xrefOffset = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i += 1) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="bijliai-grievances-${scope}.pdf"`);
    res.send(Buffer.from(pdf, 'utf8'));
  });

  router.get('/clusters', (_req, res) => {
    const groups = db
      .prepare('SELECT * FROM complaint_similarity_groups ORDER BY complaint_count DESC, id DESC')
      .all() as Array<Record<string, unknown>>;

    const clusters = groups.map((g) => {
      const members = db
        .prepare(
          `SELECT c.id, c.complaint_code, c.title, c.category_slug, c.status, c.priority, c.created_at,
                  m.similarity_score
           FROM complaint_cluster_members m
           JOIN complaints c ON c.id = m.complaint_id
           WHERE m.cluster_id = ?
           ORDER BY m.similarity_score DESC`
        )
        .all(Number(g.id));

      return {
        id: Number(g.id),
        clusterCode: g.cluster_code,
        locality: g.locality,
        district: g.district,
        primaryCategory: g.primary_category,
        suspectedCommonIssue: g.suspected_common_issue,
        recommendedInvestigation: g.recommended_investigation,
        avgSimilarityScore: g.avg_similarity_score,
        complaintCount: g.complaint_count,
        status: g.status,
        isDemo: Number(g.is_demo) === 1,
        updatedAt: g.updated_at,
        relatedComplaints: members,
      };
    });

    res.json({ clusters });
  });

  return router;
}
