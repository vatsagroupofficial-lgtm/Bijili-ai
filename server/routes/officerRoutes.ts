import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { type AuthRequest, createAuthMiddleware, logActivity, requireRole } from '../auth.ts';
import { COMPLAINT_STATUSES, PRIORITY_LEVELS } from '../config.ts';
import { liveEventBus } from '../liveEvents.ts';
import { queueEmailStub } from '../sla.ts';
import { formatComplaintRow, uploadMiddleware } from './complaintRoutes.ts';

export function createOfficerRoutes(db: DatabaseSync): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  router.use(requireAuth, requireRole('officer', 'admin'));

  router.get('/complaints', (req: AuthRequest, res) => {
    const user = req.user!;
    const {
      scope = 'authorized',
      status,
      priority,
      category,
      locality,
      search,
      sortBy = 'priority',
      page = '1',
      limit = '50',
    } = req.query;

    const officerProfile = db
      .prepare('SELECT assigned_district, department_id FROM officer_profiles WHERE user_id = ?')
      .get(user.id) as { assigned_district: string; department_id: number } | undefined;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (user.role === 'officer') {
      if (scope === 'mine') {
        conditions.push('ca.officer_id = ?');
        params.push(user.id);
      } else {
        conditions.push(
          '(ca.officer_id = ? OR (ca.officer_id IS NULL AND c.district = ?))'
        );
        params.push(user.id, officerProfile?.assigned_district || '');
      }
    }

    if (typeof status === 'string' && status && status !== 'all') {
      conditions.push('c.status = ?');
      params.push(status);
    }
    if (typeof priority === 'string' && priority && priority !== 'all') {
      conditions.push('c.priority = ?');
      params.push(priority);
    }
    if (typeof category === 'string' && category && category !== 'all') {
      conditions.push('c.category_slug = ?');
      params.push(category);
    }
    if (typeof locality === 'string' && locality.trim()) {
      conditions.push('c.locality LIKE ?');
      params.push(`%${locality.trim()}%`);
    }
    if (typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push('(c.complaint_code LIKE ? OR c.title LIKE ? OR c.locality LIKE ?)');
      params.push(q, q, q);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    let orderClause = `ORDER BY CASE c.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END ASC, c.id DESC`;
    if (sortBy === 'sla_due_at') {
      orderClause = `ORDER BY c.sla_breached DESC, COALESCE(c.sla_due_at, '9999-12-31') ASC, c.id DESC`;
    } else if (sortBy === 'created_at') {
      orderClause = `ORDER BY c.id DESC`;
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 50));
    const offset = (pageNum - 1) * limitNum;

    const totalRow = db
      .prepare(
        `SELECT COUNT(*) as cnt
         FROM complaints c
         LEFT JOIN complaint_assignments ca ON ca.complaint_id = c.id AND ca.is_active = 1
         ${whereClause}`
      )
      .get(...params) as { cnt: number };

    const rows = db
      .prepare(
        `SELECT c.*, u.full_name as consumer_name
         FROM complaints c
         JOIN users u ON u.id = c.consumer_id
         LEFT JOIN complaint_assignments ca ON ca.complaint_id = c.id AND ca.is_active = 1
         ${whereClause}
         ${orderClause}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limitNum, offset) as Array<Record<string, unknown>>;

    res.json({
      complaints: rows.map((r) => formatComplaintRow(db, r)),
      officerScope: officerProfile || null,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: totalRow.cnt,
        totalPages: Math.max(1, Math.ceil(totalRow.cnt / limitNum)),
      },
    });
  });

  router.get('/directory', (_req, res) => {
    const officers = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, op.employee_code, op.designation,
                op.department_id, d.name as department_name, op.assigned_district
         FROM users u
         JOIN officer_profiles op ON op.user_id = u.id
         JOIN departments d ON d.id = op.department_id
         WHERE u.role = 'officer' AND u.is_active = 1`
      )
      .all();

    const departments = db.prepare('SELECT id, name, code, zone FROM departments ORDER BY id ASC').all();
    res.json({ officers, departments });
  });

  router.post('/complaints/:id/assign', (req: AuthRequest, res) => {
    const complaintId = Number(req.params.id);
    const { officerId, departmentId, notes } = req.body ?? {};

    const complaint = db
      .prepare(
        `SELECT c.id, c.complaint_code, c.status, c.consumer_id, c.district, u.email as consumer_email
         FROM complaints c JOIN users u ON u.id = c.consumer_id
         WHERE c.id = ?`
      )
      .get(complaintId) as
      | { id: number; complaint_code: string; status: string; consumer_id: number; district: string; consumer_email: string }
      | undefined;

    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }

    const targetOfficerId = req.user!.role === 'officer' ? req.user!.id : Number(officerId || req.user!.id);
    const officer = db
      .prepare(
        `SELECT u.id, u.full_name, op.department_id, op.assigned_district
         FROM users u
         LEFT JOIN officer_profiles op ON op.user_id = u.id
         WHERE u.id = ? AND u.role IN ('officer', 'admin')`
      )
      .get(targetOfficerId) as
      | { id: number; full_name: string; department_id: number | null; assigned_district: string | null }
      | undefined;

    if (!officer) {
      res.status(404).json({ error: 'Target officer not found.' });
      return;
    }

    const targetDeptId = Number(departmentId || officer.department_id || 1);

    db.prepare('UPDATE complaint_assignments SET is_active = 0 WHERE complaint_id = ?').run(complaintId);
    db.prepare(
      `INSERT INTO complaint_assignments (complaint_id, officer_id, department_id, assigned_by, notes, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`
    ).run(complaintId, officer.id, targetDeptId, req.user!.id, typeof notes === 'string' ? notes.trim() : '');

    if (complaint.status === 'submitted' || complaint.status === 'acknowledged') {
      db.prepare(`UPDATE complaints SET status = 'assigned', updated_at = datetime('now') WHERE id = ?`).run(
        complaintId
      );
      db.prepare(
        `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, notes)
         VALUES (?, ?, 'assigned', ?, ?)`
      ).run(
        complaintId,
        complaint.status,
        req.user!.id,
        `Assigned to ${officer.full_name}${notes ? ` — ${String(notes).trim()}` : ''}`
      );
    }

    db.prepare(
      `INSERT INTO notifications (user_id, complaint_id, title, message, type)
       VALUES (?, ?, ?, ?, 'assignment')`
    ).run(
      complaint.consumer_id,
      complaintId,
      `Officer Assigned — ${complaint.complaint_code}`,
      `Your grievance has been assigned to ${officer.full_name} for field verification.`
    );

    queueEmailStub(
      db,
      complaint.consumer_email,
      `[BijliAI] Officer Assigned: ${complaint.complaint_code}`,
      `Your complaint ${complaint.complaint_code} has been assigned to ${officer.full_name}.`,
      'assignment'
    );

    logActivity(
      db,
      req.user!.id,
      req.user!.role,
      'COMPLAINT_ASSIGNED',
      'complaint',
      complaint.complaint_code,
      `Assigned to officer ${officer.full_name}`,
      req.ip
    );

    const row = db
      .prepare(`SELECT c.*, u.full_name as consumer_name FROM complaints c JOIN users u ON u.id = c.consumer_id WHERE c.id = ?`)
      .get(complaintId) as Record<string, unknown>;

    res.json({ complaint: formatComplaintRow(db, row) });
  });

  router.patch('/complaints/:id/status', (req: AuthRequest, res) => {
    const contentType = req.headers['content-type'] || '';
    const processUpdate = () => {
      const complaintId = Number(req.params.id);
      const { status, priority, notes, fieldInspectionNotes } = req.body ?? {};

      if (typeof status !== 'string' || !(COMPLAINT_STATUSES as readonly string[]).includes(status)) {
        res.status(400).json({ error: 'Invalid complaint status value.' });
        return;
      }

      const complaint = db
        .prepare(
          `SELECT c.id, c.complaint_code, c.status, c.priority, c.consumer_id, c.district, c.locality, c.category_slug, c.is_demo, u.email as consumer_email
           FROM complaints c JOIN users u ON u.id = c.consumer_id
           WHERE c.id = ?`
        )
        .get(complaintId) as
        | {
            id: number;
            complaint_code: string;
            status: string;
            priority: string;
            consumer_id: number;
            district: string;
            locality: string;
            category_slug: string;
            is_demo: number;
            consumer_email: string;
          }
        | undefined;

      if (!complaint) {
        res.status(404).json({ error: 'Complaint not found.' });
        return;
      }

      if (req.user!.role === 'officer') {
        const activeAssign = db
          .prepare('SELECT officer_id FROM complaint_assignments WHERE complaint_id = ? AND is_active = 1')
          .get(complaintId) as { officer_id: number } | undefined;
        const officerProfile = db
          .prepare('SELECT assigned_district FROM officer_profiles WHERE user_id = ?')
          .get(req.user!.id) as { assigned_district: string } | undefined;

        const isAssignedToMe = activeAssign?.officer_id === req.user!.id;
        const isUnassignedInDistrict = !activeAssign && officerProfile?.assigned_district === complaint.district;
        if (!isAssignedToMe && !isUnassignedInDistrict) {
          res.status(403).json({ error: 'You can only update complaints assigned to you or unassigned in your district.' });
          return;
        }
      }

      const nextPriority =
        typeof priority === 'string' && (PRIORITY_LEVELS as readonly string[]).includes(priority)
          ? priority
          : complaint.priority;

      const resolvedAtSql = status === 'resolved' || status === 'closed' ? "datetime('now')" : 'resolved_at';
      db.prepare(
        `UPDATE complaints
         SET status = ?, priority = ?, updated_at = datetime('now'), resolved_at = ${resolvedAtSql}
         WHERE id = ?`
      ).run(status, nextPriority, complaintId);

      const statusNotes =
        typeof notes === 'string' && notes.trim()
          ? notes.trim()
          : `Status updated from ${complaint.status.replace(/_/g, ' ')} to ${status.replace(/_/g, ' ')}.`;

      db.prepare(
        `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, notes, field_inspection_notes)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        complaintId,
        complaint.status,
        status,
        req.user!.id,
        statusNotes,
        typeof fieldInspectionNotes === 'string' && fieldInspectionNotes.trim() ? fieldInspectionNotes.trim() : null
      );

      if (req.file) {
        db.prepare(
          `INSERT INTO complaint_attachments (complaint_id, file_name, file_path, mime_type, file_size, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          complaintId,
          `[Resolution Proof] ${req.file.originalname}`,
          `/uploads/${req.file.filename}`,
          req.file.mimetype,
          req.file.size,
          req.user!.id
        );
      }

      db.prepare(
        `INSERT INTO notifications (user_id, complaint_id, title, message, type)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        complaint.consumer_id,
        complaintId,
        `Status Updated — ${complaint.complaint_code}`,
        `Your complaint status is now "${status.replace(/_/g, ' ')}". ${statusNotes}`,
        status === 'resolved' ? 'resolution' : 'status_update'
      );

      queueEmailStub(
        db,
        complaint.consumer_email,
        `[BijliAI Update] ${complaint.complaint_code}: ${status.replace(/_/g, ' ')}`,
        `Status updated to "${status.replace(/_/g, ' ')}". ${statusNotes}`,
        'status_update'
      );

      logActivity(
        db,
        req.user!.id,
        req.user!.role,
        'COMPLAINT_STATUS_UPDATED',
        'complaint',
        complaint.complaint_code,
        `Status changed ${complaint.status} -> ${status}`,
        req.ip
      );

      const isResolved = status === 'resolved' || status === 'closed';
      liveEventBus.publish({
        id: `upd-${complaintId}-${Date.now()}`,
        type: isResolved ? 'complaint_resolved' : 'status_updated',
        complaintCode: complaint.complaint_code,
        categorySlug: complaint.category_slug,
        locality: complaint.locality,
        district: complaint.district,
        priority: nextPriority,
        status,
        summaryText: isResolved
          ? `Grievance ${complaint.complaint_code} resolved in ${complaint.locality}, ${complaint.district}`
          : `Grievance ${complaint.complaint_code} updated to ${status.replace(/_/g, ' ')} in ${complaint.locality}, ${complaint.district}`,
        isDemo: complaint.is_demo === 1,
        timestamp: new Date().toISOString(),
      });

      const row = db
        .prepare(`SELECT c.*, u.full_name as consumer_name FROM complaints c JOIN users u ON u.id = c.consumer_id WHERE c.id = ?`)
        .get(complaintId) as Record<string, unknown>;

      res.json({ complaint: formatComplaintRow(db, row) });
    };

    if (contentType.includes('multipart/form-data')) {
      uploadMiddleware.single('resolutionProof')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err.message || 'Invalid resolution proof file.' });
          return;
        }
        processUpdate();
      });
    } else {
      processUpdate();
    }
  });

  router.patch('/clusters/:id/status', (req: AuthRequest, res) => {
    const clusterId = Number(req.params.id);
    const { status } = req.body ?? {};
    if (!['active', 'under_inspection', 'resolved'].includes(String(status))) {
      res.status(400).json({ error: 'Invalid cluster status.' });
      return;
    }

    const exists = db.prepare('SELECT id, cluster_code FROM complaint_similarity_groups WHERE id = ?').get(clusterId) as
      | { id: number; cluster_code: string }
      | undefined;
    if (!exists) {
      res.status(404).json({ error: 'Community cluster not found.' });
      return;
    }

    db.prepare(`UPDATE complaint_similarity_groups SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      status,
      clusterId
    );
    logActivity(
      db,
      req.user!.id,
      req.user!.role,
      'CLUSTER_STATUS_UPDATED',
      'cluster',
      exists.cluster_code,
      `Cluster status updated to ${status}`,
      req.ip
    );

    res.json({ message: 'Cluster status updated.' });
  });

  router.post('/clusters/:id/merge', (req: AuthRequest, res) => {
    const clusterId = Number(req.params.id);
    const { complaintCode } = req.body ?? {};
    if (typeof complaintCode !== 'string' || !complaintCode.trim()) {
      res.status(400).json({ error: 'Complaint code is required to merge into cluster.' });
      return;
    }

    const cluster = db
      .prepare('SELECT id, cluster_code, is_demo FROM complaint_similarity_groups WHERE id = ?')
      .get(clusterId) as { id: number; cluster_code: string; is_demo: number } | undefined;
    if (!cluster) {
      res.status(404).json({ error: 'Cluster not found.' });
      return;
    }

    const complaint = db
      .prepare('SELECT id, complaint_code, is_demo FROM complaints WHERE UPPER(complaint_code) = ?')
      .get(complaintCode.trim().toUpperCase()) as { id: number; complaint_code: string; is_demo: number } | undefined;
    if (!complaint) {
      res.status(404).json({ error: `Complaint ${complaintCode} not found.` });
      return;
    }
    if (complaint.is_demo !== cluster.is_demo) {
      res.status(400).json({ error: 'Cannot mix demonstration and live complaints in the same cluster.' });
      return;
    }

    db.prepare(
      `INSERT OR REPLACE INTO complaint_cluster_members (cluster_id, complaint_id, similarity_score)
       VALUES (?, ?, 0.85)`
    ).run(clusterId, complaint.id);

    const cnt = db
      .prepare('SELECT COUNT(*) as c FROM complaint_cluster_members WHERE cluster_id = ?')
      .get(clusterId) as { c: number };
    db.prepare(`UPDATE complaint_similarity_groups SET complaint_count = ?, updated_at = datetime('now') WHERE id = ?`).run(
      cnt.c,
      clusterId
    );

    logActivity(
      db,
      req.user!.id,
      req.user!.role,
      'CLUSTER_COMPLAINT_MERGED',
      'cluster',
      cluster.cluster_code,
      `Merged ${complaint.complaint_code} into ${cluster.cluster_code}`,
      req.ip
    );

    res.json({ message: `Linked ${complaint.complaint_code} to cluster ${cluster.cluster_code}.` });
  });

  router.delete('/clusters/:id/members/:complaintId', (req: AuthRequest, res) => {
    const clusterId = Number(req.params.id);
    const complaintId = Number(req.params.complaintId);

    const cluster = db
      .prepare('SELECT id, cluster_code FROM complaint_similarity_groups WHERE id = ?')
      .get(clusterId) as { id: number; cluster_code: string } | undefined;
    if (!cluster) {
      res.status(404).json({ error: 'Cluster not found.' });
      return;
    }

    db.prepare('DELETE FROM complaint_cluster_members WHERE cluster_id = ? AND complaint_id = ?').run(
      clusterId,
      complaintId
    );

    const cnt = db
      .prepare('SELECT COUNT(*) as c FROM complaint_cluster_members WHERE cluster_id = ?')
      .get(clusterId) as { c: number };
    db.prepare(`UPDATE complaint_similarity_groups SET complaint_count = ?, updated_at = datetime('now') WHERE id = ?`).run(
      cnt.c,
      clusterId
    );

    logActivity(
      db,
      req.user!.id,
      req.user!.role,
      'CLUSTER_COMPLAINT_SPLIT',
      'cluster',
      cluster.cluster_code,
      `Unlinked complaint #${complaintId} from ${cluster.cluster_code}`,
      req.ip
    );

    res.json({ message: 'Complaint unlinked from cluster.' });
  });

  return router;
}
