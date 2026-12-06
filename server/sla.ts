import type { DatabaseSync } from 'node:sqlite';
import { logActivity } from './auth.ts';
import { liveEventBus } from './liveEvents.ts';

export function queueEmailStub(
  db: DatabaseSync,
  recipientEmail: string,
  subject: string,
  bodyPreview: string,
  eventType: string
): void {
  db.prepare(
    `INSERT INTO email_outbox (recipient_email, subject, body_preview, event_type, status)
     VALUES (?, ?, ?, ?, 'queued_stub')`
  ).run(recipientEmail, subject, bodyPreview, eventType);
}

export function computeSlaDeadline(db: DatabaseSync, categorySlug: string): string {
  const cat = db
    .prepare('SELECT sla_hours FROM categories WHERE slug = ?')
    .get(categorySlug) as { sla_hours: number } | undefined;
  const hours = cat?.sla_hours || 24;
  const due = new Date(Date.now() + hours * 3600 * 1000);
  return due.toISOString().replace('T', ' ').slice(0, 19);
}

export function suggestOfficerForComplaint(
  db: DatabaseSync,
  categorySlug: string,
  district: string
): {
  officerId: number;
  officerName: string;
  departmentId: number;
  departmentName: string;
  reason: string;
} | null {
  const cat = db
    .prepare('SELECT default_department_id FROM categories WHERE slug = ?')
    .get(categorySlug) as { default_department_id: number | null } | undefined;

  const targetDeptId = cat?.default_department_id || null;

  const candidates = db
    .prepare(
      `SELECT u.id as officer_id, u.full_name as officer_name, op.department_id,
              d.name as department_name, op.assigned_district,
              (SELECT COUNT(*) FROM complaint_assignments ca
               JOIN complaints c ON c.id = ca.complaint_id
               WHERE ca.officer_id = u.id AND ca.is_active = 1 AND c.status NOT IN ('resolved','closed')) as open_load
       FROM users u
       JOIN officer_profiles op ON op.user_id = u.id
       JOIN departments d ON d.id = op.department_id
       WHERE u.role = 'officer' AND u.is_active = 1 AND op.is_available = 1`
    )
    .all() as Array<{
    officer_id: number;
    officer_name: string;
    department_id: number;
    department_name: string;
    assigned_district: string;
    open_load: number;
  }>;

  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    const aScore =
      (a.assigned_district === district ? 10 : 0) +
      (targetDeptId && a.department_id === targetDeptId ? 6 : 0) -
      a.open_load;
    const bScore =
      (b.assigned_district === district ? 10 : 0) +
      (targetDeptId && b.department_id === targetDeptId ? 6 : 0) -
      b.open_load;
    return bScore - aScore;
  });

  const best = candidates[0];
  const reasons: string[] = [];
  if (best.assigned_district === district) reasons.push(`assigned to ${district}`);
  if (targetDeptId && best.department_id === targetDeptId) reasons.push(`matches ${best.department_name}`);
  reasons.push(`${best.open_load} active tickets in queue`);

  return {
    officerId: best.officer_id,
    officerName: best.officer_name,
    departmentId: best.department_id,
    departmentName: best.department_name,
    reason: reasons.join(' · '),
  };
}

export function checkAndEscalateSlaBreaches(db: DatabaseSync): number {
  const overdue = db
    .prepare(
      `SELECT c.id, c.complaint_code, c.category_slug, c.priority, c.status, c.locality, c.district, c.sla_due_at, c.is_demo,
              ca.officer_id
       FROM complaints c
       LEFT JOIN complaint_assignments ca ON ca.complaint_id = c.id AND ca.is_active = 1
       WHERE c.status NOT IN ('resolved', 'closed')
         AND c.sla_due_at IS NOT NULL
         AND c.sla_due_at < datetime('now')
         AND c.sla_breached = 0`
    )
    .all() as Array<{
    id: number;
    complaint_code: string;
    category_slug: string;
    priority: string;
    status: string;
    locality: string;
    district: string;
    sla_due_at: string;
    is_demo: number;
    officer_id: number | null;
  }>;

  if (overdue.length === 0) return 0;

  const admins = db
    .prepare(`SELECT id, email FROM users WHERE role = 'admin' AND is_active = 1`)
    .all() as Array<{ id: number; email: string }>;

  for (const c of overdue) {
    db.prepare(
      `UPDATE complaints
       SET sla_breached = 1, escalated_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(c.id);

    for (const adm of admins) {
      db.prepare(
        `INSERT INTO notifications (user_id, complaint_id, title, message, type)
         VALUES (?, ?, ?, ?, 'sla_breach')`
      ).run(
        adm.id,
        c.id,
        `SLA Breach Escalation — ${c.complaint_code}`,
        `Complaint in ${c.locality}, ${c.district} passed its SLA deadline (${c.sla_due_at}).`
      );
      queueEmailStub(
        db,
        adm.email,
        `[BijliAI SLA Alert] ${c.complaint_code} overdue`,
        `Grievance ${c.complaint_code} in ${c.locality} exceeded its SLA target (${c.sla_due_at}) and has been escalated.`,
        'sla_breach'
      );
    }

    if (c.officer_id) {
      db.prepare(
        `INSERT INTO notifications (user_id, complaint_id, title, message, type)
         VALUES (?, ?, ?, ?, 'sla_breach')`
      ).run(
        c.officer_id,
        c.id,
        `Urgent SLA Breach — ${c.complaint_code}`,
        `Assigned complaint in ${c.locality} has exceeded its SLA deadline and requires immediate attention.`
      );
    }

    logActivity(
      db,
      null,
      'system',
      'SLA_BREACH_ESCALATED',
      'complaint',
      c.complaint_code,
      `Escalated overdue complaint (SLA deadline ${c.sla_due_at})`
    );

    liveEventBus.publish({
      id: `sla-${c.id}-${Date.now()}`,
      type: 'sla_escalated',
      complaintCode: c.complaint_code,
      categorySlug: c.category_slug,
      locality: c.locality,
      district: c.district,
      priority: c.priority,
      status: c.status,
      summaryText: `Priority escalated (SLA breach): ${c.complaint_code} in ${c.locality}, ${c.district}`,
      isDemo: c.is_demo === 1,
      timestamp: new Date().toISOString(),
    });
  }

  return overdue.length;
}
