import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { type AuthRequest, createAuthMiddleware, hashPassword, logActivity, requireRole } from '../auth.ts';
import { checkAndEscalateSlaBreaches } from '../sla.ts';

export function createAdminRoutes(db: DatabaseSync): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  router.use(requireAuth, requireRole('admin'));

  router.get('/users', (req, res) => {
    const roleFilter = typeof req.query.role === 'string' ? req.query.role : 'all';
    const where = roleFilter !== 'all' ? 'WHERE u.role = ?' : '';
    const params = roleFilter !== 'all' ? [roleFilter] : [];

    const users = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.is_active, u.is_demo, u.created_at,
                cp.consumer_number, cp.district as consumer_district, cp.locality as consumer_locality,
                op.employee_code, op.designation, op.assigned_district, d.name as department_name
         FROM users u
         LEFT JOIN consumer_profiles cp ON cp.user_id = u.id
         LEFT JOIN officer_profiles op ON op.user_id = u.id
         LEFT JOIN departments d ON d.id = op.department_id
         ${where}
         ORDER BY u.id DESC`
      )
      .all(...params);

    res.json({ users });
  });

  router.patch('/users/:id', (req: AuthRequest, res) => {
    const targetId = Number(req.params.id);
    const { role, isActive } = req.body ?? {};

    const target = db.prepare('SELECT id, email, role, is_active FROM users WHERE id = ?').get(targetId) as
      | { id: number; email: string; role: string; is_active: number }
      | undefined;

    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (targetId === req.user!.id && isActive === false) {
      res.status(400).json({ error: 'Administrators cannot deactivate their own active account.' });
      return;
    }

    if (typeof role === 'string' && ['consumer', 'officer', 'admin'].includes(role)) {
      db.prepare(`UPDATE users SET role = ?, updated_at = datetime('now') WHERE id = ?`).run(role, targetId);
      if (role === 'officer') {
        const hasOp = db.prepare('SELECT user_id FROM officer_profiles WHERE user_id = ?').get(targetId);
        if (!hasOp) {
          const dept = db.prepare('SELECT id FROM departments LIMIT 1').get() as { id: number } | undefined;
          if (dept) {
            db.prepare(
              `INSERT INTO officer_profiles (user_id, employee_code, designation, department_id, assigned_district, assigned_localities)
               VALUES (?, ?, 'Field Officer', ?, 'Khordha (Bhubaneswar)', 'General Zone')`
            ).run(targetId, `EMP-OD-${targetId + 600}`, dept.id);
          }
        }
      }
    }

    if (typeof isActive === 'boolean') {
      db.prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
        isActive ? 1 : 0,
        targetId
      );
    }

    logActivity(
      db,
      req.user!.id,
      'admin',
      'USER_UPDATED',
      'user',
      targetId,
      `Updated user ${target.email} (role=${role ?? target.role}, active=${isActive ?? Boolean(target.is_active)})`,
      req.ip
    );

    res.json({ message: 'User record updated.' });
  });

  router.post('/officers', (req: AuthRequest, res) => {
    const {
      fullName,
      email,
      phone,
      password,
      employeeCode,
      designation,
      departmentId,
      assignedDistrict,
      assignedLocalities,
    } = req.body ?? {};

    if (
      typeof fullName !== 'string' ||
      !fullName.trim() ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 6 ||
      typeof employeeCode !== 'string' ||
      !employeeCode.trim()
    ) {
      res.status(400).json({ error: 'Full name, email, password (min 6 chars), and employee code are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (exists) {
      res.status(409).json({ error: 'Email already registered.' });
      return;
    }

    const userId = Number(
      db
        .prepare(
          `INSERT INTO users (full_name, email, phone, password_hash, role, is_active, is_demo)
           VALUES (?, ?, ?, ?, 'officer', 1, 0)`
        )
        .run(fullName.trim(), cleanEmail, String(phone || '0000000000'), hashPassword(password)).lastInsertRowid
    );

    db.prepare(
      `INSERT INTO officer_profiles (user_id, employee_code, designation, department_id, assigned_district, assigned_localities)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      employeeCode.trim(),
      String(designation || 'Junior Engineer'),
      Number(departmentId) || 1,
      String(assignedDistrict || 'Khordha (Bhubaneswar)'),
      String(assignedLocalities || 'Saheed Nagar, Patia')
    );

    logActivity(db, req.user!.id, 'admin', 'OFFICER_CREATED', 'user', userId, `Created officer ${cleanEmail}`, req.ip);
    res.status(201).json({ message: 'Officer account created.', userId });
  });

  router.get('/departments', (_req, res) => {
    const departments = db
      .prepare(
        `SELECT d.*, COUNT(op.user_id) as officer_count
         FROM departments d
         LEFT JOIN officer_profiles op ON op.department_id = d.id
         GROUP BY d.id
         ORDER BY d.id ASC`
      )
      .all();
    res.json({ departments });
  });

  router.post('/departments', (req: AuthRequest, res) => {
    const { name, code, zone, description, contactEmail } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'Department name and code are required.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO departments (name, code, zone, description, contact_email)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        name.trim(),
        code.trim().toUpperCase(),
        String(zone || 'Odisha Circle'),
        String(description || 'Electricity grievance operations unit'),
        String(contactEmail || 'support@bijliai.demo')
      );

    logActivity(db, req.user!.id, 'admin', 'DEPARTMENT_CREATED', 'department', Number(result.lastInsertRowid), `Added department ${name.trim()}`, req.ip);
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Department created.' });
  });

  router.patch('/departments/:id', (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const { name, zone, contactEmail } = req.body ?? {};
    db.prepare(
      `UPDATE departments
       SET name = COALESCE(NULLIF(?, ''), name),
           zone = COALESCE(NULLIF(?, ''), zone),
           contact_email = COALESCE(NULLIF(?, ''), contact_email)
       WHERE id = ?`
    ).run(
      typeof name === 'string' ? name.trim() : '',
      typeof zone === 'string' ? zone.trim() : '',
      typeof contactEmail === 'string' ? contactEmail.trim() : '',
      id
    );
    logActivity(db, req.user!.id, 'admin', 'DEPARTMENT_UPDATED', 'department', id, 'Updated department details', req.ip);
    res.json({ message: 'Department updated.' });
  });

  router.delete('/departments/:id', (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const assignedOfficers = db.prepare('SELECT COUNT(*) as c FROM officer_profiles WHERE department_id = ?').get(id) as { c: number };
    if (assignedOfficers.c > 0) {
      res.status(400).json({ error: 'Cannot delete a department that still has active officers assigned.' });
      return;
    }
    const linkedCategories = db.prepare('SELECT COUNT(*) as c FROM categories WHERE default_department_id = ?').get(id) as { c: number };
    const linkedAssignments = db.prepare('SELECT COUNT(*) as c FROM complaint_assignments WHERE department_id = ?').get(id) as { c: number };
    if (linkedCategories.c > 0 || linkedAssignments.c > 0) {
      res.status(400).json({ error: 'Cannot delete a department linked to active grievance categories or assignments.' });
      return;
    }
    db.prepare('DELETE FROM departments WHERE id = ?').run(id);
    logActivity(db, req.user!.id, 'admin', 'DEPARTMENT_DELETED', 'department', id, 'Deleted unused department', req.ip);
    res.json({ message: 'Department deleted.' });
  });

  router.get('/categories', (_req, res) => {
    const categories = db
      .prepare(
        `SELECT c.*, d.name as department_name
         FROM categories c
         LEFT JOIN departments d ON d.id = c.default_department_id
         ORDER BY c.id ASC`
      )
      .all();
    res.json({ categories });
  });

  router.post('/categories', (req: AuthRequest, res) => {
    const { slug, name, description, defaultDepartmentId, slaHours } = req.body ?? {};
    if (typeof slug !== 'string' || !slug.trim() || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Category slug and name are required.' });
      return;
    }

    const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const result = db
      .prepare(
        `INSERT INTO categories (slug, name, description, default_department_id, sla_hours, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`
      )
      .run(cleanSlug, name.trim(), String(description || ''), Number(defaultDepartmentId) || 1, Number(slaHours) || 24);

    logActivity(db, req.user!.id, 'admin', 'CATEGORY_CREATED', 'category', cleanSlug, `Added category ${name.trim()}`, req.ip);
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Category added.' });
  });

  router.patch('/categories/:id', (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const { slaHours, isActive } = req.body ?? {};
    db.prepare(
      `UPDATE categories
       SET sla_hours = COALESCE(?, sla_hours),
           is_active = COALESCE(?, is_active)
       WHERE id = ?`
    ).run(
      typeof slaHours === 'number' ? slaHours : null,
      typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
      id
    );
    logActivity(db, req.user!.id, 'admin', 'CATEGORY_UPDATED', 'category', id, 'Updated category settings', req.ip);
    res.json({ message: 'Category updated.' });
  });

  router.get('/logs', (req, res) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));
    const role = typeof req.query.role === 'string' && req.query.role !== 'all' ? req.query.role.trim() : null;
    const action = typeof req.query.action === 'string' && req.query.action !== 'all' ? req.query.action.trim() : null;
    const dateFrom = typeof req.query.dateFrom === 'string' && req.query.dateFrom.trim() ? req.query.dateFrom.trim() : null;
    const dateTo = typeof req.query.dateTo === 'string' && req.query.dateTo.trim() ? req.query.dateTo.trim() : null;
    const search = typeof req.query.search === 'string' && req.query.search.trim() ? `%${req.query.search.trim()}%` : null;

    const conditions: string[] = [];
    const params: Array<string | number> = [];
    if (role) {
      conditions.push('l.actor_role = ?');
      params.push(role);
    }
    if (action) {
      conditions.push('l.action = ?');
      params.push(action);
    }
    if (dateFrom) {
      conditions.push('date(l.created_at) >= date(?)');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('date(l.created_at) <= date(?)');
      params.push(dateTo);
    }
    if (search) {
      conditions.push('(l.action LIKE ? OR l.details LIKE ? OR l.entity_id LIKE ?)');
      params.push(search, search, search);
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const logs = db
      .prepare(
        `SELECT l.*, u.full_name as actor_name, u.email as actor_email
         FROM activity_logs l
         LEFT JOIN users u ON u.id = l.actor_id
         ${whereClause}
         ORDER BY l.id DESC
         LIMIT ?`
      )
      .all(...params, limit);
    res.json({ logs });
  });

  router.get('/email-outbox', (_req, res) => {
    const emails = db.prepare('SELECT * FROM email_outbox ORDER BY id DESC LIMIT 50').all();
    res.json({ emails });
  });

  router.post('/sla-check', (req: AuthRequest, res) => {
    const escalatedCount = checkAndEscalateSlaBreaches(db);
    logActivity(
      db,
      req.user!.id,
      'admin',
      'SLA_SWEEP_RUN',
      'system',
      'sla',
      `Ran SLA escalation sweep (${escalatedCount} newly escalated)`,
      req.ip
    );
    res.json({ escalatedCount });
  });

  router.get('/system', (_req, res) => {
    const totalComplaints = (db.prepare('SELECT COUNT(*) as c FROM complaints').get() as { c: number }).c;
    const resolvedComplaints = (
      db.prepare(`SELECT COUNT(*) as c FROM complaints WHERE status IN ('resolved','closed')`).get() as { c: number }
    ).c;
    const activeComplaints = Math.max(0, totalComplaints - resolvedComplaints);
    const breachedSla = (
      db.prepare(`SELECT COUNT(*) as c FROM complaints WHERE sla_breached = 1 AND status NOT IN ('resolved','closed')`).get() as {
        c: number;
      }
    ).c;
    const pageCount = (db.prepare('PRAGMA page_count').get() as { page_count?: number } | undefined)?.page_count ?? 0;
    const pageSize = (db.prepare('PRAGMA page_size').get() as { page_size?: number } | undefined)?.page_size ?? 4096;
    const dbSizeKb = Math.round((pageCount * pageSize) / 1024);

    const slaCompliancePct =
      totalComplaints > 0 ? Math.max(0, Math.round(((totalComplaints - breachedSla) / totalComplaints) * 100)) : 100;
    const resolutionRatePct = totalComplaints > 0 ? Math.round((resolvedComplaints / totalComplaints) * 100) : 0;

    const counts = {
      users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
      complaints: totalComplaints,
      resolvedComplaints,
      activeComplaints,
      demoComplaints: (db.prepare('SELECT COUNT(*) as c FROM complaints WHERE is_demo = 1').get() as { c: number }).c,
      liveComplaints: (db.prepare('SELECT COUNT(*) as c FROM complaints WHERE is_demo = 0').get() as { c: number }).c,
      breachedSla,
      slaCompliancePct,
      resolutionRatePct,
      clusters: (db.prepare('SELECT COUNT(*) as c FROM complaint_similarity_groups').get() as { c: number }).c,
      notices: (db.prepare('SELECT COUNT(*) as c FROM notices WHERE is_active = 1').get() as { c: number }).c,
      emailStubsQueued: (db.prepare('SELECT COUNT(*) as c FROM email_outbox').get() as { c: number }).c,
      dbSizeKb,
      uptimeSeconds: Math.round(process.uptime()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      databaseEngine: 'SQLite (WAL Mode, Foreign Keys Enabled)',
    };
    res.json({ system: counts });
  });

  return router;
}
