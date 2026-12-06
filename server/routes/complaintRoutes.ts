import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import type { DatabaseSync } from 'node:sqlite';
import { analyzeComplaintWithAI, findSimilarAndClusterComplaints } from '../aiEngine.ts';
import { type AuthRequest, createAuthMiddleware, logActivity, requireRole } from '../auth.ts';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  COMPLAINT_CATEGORIES,
  MAX_UPLOAD_SIZE_BYTES,
  ODISHA_DISTRICTS,
  UPLOAD_DIR,
} from '../config.ts';
import { liveEventBus } from '../liveEvents.ts';
import { createRateLimiter } from '../rateLimit.ts';
import { computeSlaDeadline, queueEmailStub, suggestOfficerForComplaint } from '../sla.ts';

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Only JPEG, PNG, and WebP images up to 5MB are permitted.'));
      return;
    }
    cb(null, true);
  },
});

export function formatComplaintRow(db: DatabaseSync, row: Record<string, unknown>) {
  const id = Number(row.id);

  const ai = db
    .prepare('SELECT * FROM ai_analysis_records WHERE complaint_id = ?')
    .get(id) as Record<string, unknown> | undefined;

  const attachments = db
    .prepare('SELECT id, file_name, file_path, mime_type, file_size, created_at FROM complaint_attachments WHERE complaint_id = ?')
    .all(id);

  const history = db
    .prepare(
      `SELECT h.*, u.full_name as changed_by_name, u.role as changed_by_role
       FROM complaint_status_history h
       JOIN users u ON u.id = h.changed_by
       WHERE h.complaint_id = ?
       ORDER BY h.id ASC`
    )
    .all(id);

  const assignment = db
    .prepare(
      `SELECT ca.*, u.full_name as officer_name, d.name as department_name
       FROM complaint_assignments ca
       JOIN users u ON u.id = ca.officer_id
       JOIN departments d ON d.id = ca.department_id
       WHERE ca.complaint_id = ? AND ca.is_active = 1
       ORDER BY ca.id DESC LIMIT 1`
    )
    .get(id) as Record<string, unknown> | undefined;

  const assignmentHistory = db
    .prepare(
      `SELECT ca.id, ca.officer_id, u.full_name as officer_name, ca.department_id,
              d.name as department_name, ca.notes, ca.is_active, ca.assigned_at
       FROM complaint_assignments ca
       JOIN users u ON u.id = ca.officer_id
       JOIN departments d ON d.id = ca.department_id
       WHERE ca.complaint_id = ?
       ORDER BY ca.id DESC`
    )
    .all(id);

  const comments = db
    .prepare(
      `SELECT cc.id, cc.author_id, u.full_name as author_name, cc.author_role,
              cc.message, cc.is_internal, cc.created_at
       FROM complaint_comments cc
       JOIN users u ON u.id = cc.author_id
       WHERE cc.complaint_id = ?
       ORDER BY cc.id ASC`
    )
    .all(id);

  const feedback = db
    .prepare('SELECT rating, comments, resolved_satisfactorily, created_at FROM feedback WHERE complaint_id = ?')
    .get(id) as Record<string, unknown> | undefined;

  const suggestedOfficer = !assignment
    ? suggestOfficerForComplaint(db, String(row.category_slug), String(row.district))
    : null;

  return {
    id,
    complaintCode: row.complaint_code,
    consumerId: row.consumer_id,
    consumerName: row.consumer_name,
    categorySlug: row.category_slug,
    title: row.title,
    description: row.description,
    originalLanguage: row.original_language,
    translatedDescription: row.translated_description,
    district: row.district,
    locality: row.locality,
    landmark: row.landmark,
    latitude: row.latitude,
    longitude: row.longitude,
    consumerNumber: row.consumer_number,
    status: row.status,
    priority: row.priority,
    slaDueAt: row.sla_due_at || null,
    slaBreached: Number(row.sla_breached) === 1,
    escalatedAt: row.escalated_at || null,
    reopenCount: Number(row.reopen_count || 0),
    isDemo: Number(row.is_demo) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
    assignment: assignment || null,
    assignmentHistory,
    suggestedOfficer,
    attachments,
    history,
    comments,
    feedback: feedback || null,
    aiAnalysis: ai
      ? {
          engineMode: ai.engine_mode,
          modelName: ai.model_name,
          detectedLanguage: ai.detected_language,
          predictedCategory: ai.predicted_category,
          confidenceScore: ai.confidence_score,
          priorityRecommendation: ai.priority_recommendation,
          priorityReason: ai.priority_reason,
          summary: ai.summary,
          sentiment: ai.sentiment,
          safetyFlags: JSON.parse(String(ai.safety_flags_json || '[]')),
          recommendedDepartment: ai.recommended_department,
          recommendedAction: ai.recommended_action,
          disclaimer: ai.disclaimer,
          analyzedAt: ai.analyzed_at,
        }
      : null,
  };
}

export function createComplaintRoutes(db: DatabaseSync): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  const submitRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 15,
    message: 'Submission rate limit reached. Please wait a minute before filing another complaint.',
  });

  router.get('/meta/categories', (_req, res) => {
    const categories = db
      .prepare(
        `SELECT c.*, d.name as default_department
         FROM categories c
         LEFT JOIN departments d ON d.id = c.default_department_id
         WHERE c.is_active = 1
         ORDER BY c.id ASC`
      )
      .all();
    res.json({ categories, districts: ODISHA_DISTRICTS });
  });

  router.get('/', requireAuth, (req: AuthRequest, res) => {
    const { status, category, priority, search, hideDemo, page = '1', limit = '25' } = req.query;
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(1, Number(limit) || 25));
    const offset = (pageNum - 1) * limitNum;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (req.user!.role === 'consumer') {
      conditions.push('c.consumer_id = ?');
      params.push(req.user!.id);
    }
    if (hideDemo === '1' || hideDemo === 'true') {
      conditions.push('c.is_demo = 0');
    }
    if (typeof status === 'string' && status && status !== 'all') {
      conditions.push('c.status = ?');
      params.push(status);
    }
    if (typeof category === 'string' && category && category !== 'all') {
      conditions.push('c.category_slug = ?');
      params.push(category);
    }
    if (typeof priority === 'string' && priority && priority !== 'all') {
      conditions.push('c.priority = ?');
      params.push(priority);
    }
    if (typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push('(c.complaint_code LIKE ? OR c.title LIKE ? OR c.locality LIKE ? OR c.district LIKE ?)');
      params.push(q, q, q, q);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const totalRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM complaints c ${whereClause}`)
      .get(...params) as { cnt: number };

    const rows = db
      .prepare(
        `SELECT c.*, u.full_name as consumer_name
         FROM complaints c
         JOIN users u ON u.id = c.consumer_id
         ${whereClause}
         ORDER BY c.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limitNum, offset) as Array<Record<string, unknown>>;

    res.json({
      complaints: rows.map((r) => formatComplaintRow(db, r)),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: totalRow.cnt,
        totalPages: Math.max(1, Math.ceil(totalRow.cnt / limitNum)),
      },
    });
  });

  router.get('/track/:code', requireAuth, (req: AuthRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const row = db
      .prepare(
        `SELECT c.*, u.full_name as consumer_name
         FROM complaints c
         JOIN users u ON u.id = c.consumer_id
         WHERE UPPER(c.complaint_code) = ?`
      )
      .get(code) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: `No complaint found matching code ${code}.` });
      return;
    }

    if (req.user!.role === 'consumer' && Number(row.consumer_id) !== req.user!.id) {
      res.status(403).json({ error: 'You are only authorized to track your own grievances.' });
      return;
    }

    const similar = findSimilarAndClusterComplaints(db, Number(row.id));
    res.json({ complaint: formatComplaintRow(db, row), similarComplaints: similar });
  });

  router.post('/', requireAuth, submitRateLimiter, (req: AuthRequest, res) => {
    uploadMiddleware.single('photo')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Invalid file upload.' });
        return;
      }

      try {
        const {
          title,
          description,
          categorySlug,
          district,
          locality,
          landmark,
          latitude,
          longitude,
          consumerNumber,
        } = req.body ?? {};

        if (
          typeof title !== 'string' ||
          title.trim().length < 5 ||
          typeof description !== 'string' ||
          description.trim().length < 10 ||
          typeof district !== 'string' ||
          !district.trim() ||
          typeof locality !== 'string' ||
          !locality.trim()
        ) {
          res.status(400).json({
            error: 'Please provide a descriptive title, detailed description, district, and locality.',
          });
          return;
        }

        const safeCategory = (COMPLAINT_CATEGORIES as readonly string[]).includes(String(categorySlug))
          ? String(categorySlug)
          : 'other';

        const districtInfo = ODISHA_DISTRICTS.find((d) => d.name === district.trim()) || ODISHA_DISTRICTS[0];
        const parsedLat = Number(latitude);
        const parsedLng = Number(longitude);
        const finalLat =
          Number.isFinite(parsedLat) && parsedLat >= 17 && parsedLat <= 23
            ? parsedLat
            : Number((districtInfo.lat + (Math.random() - 0.5) * 0.018).toFixed(5));
        const finalLng =
          Number.isFinite(parsedLng) && parsedLng >= 81 && parsedLng <= 88
            ? parsedLng
            : Number((districtInfo.lng + (Math.random() - 0.5) * 0.018).toFixed(5));

        const aiResult = await analyzeComplaintWithAI(
          title.trim(),
          description.trim(),
          safeCategory,
          locality.trim(),
          district.trim()
        );

        const countRow = db.prepare('SELECT COUNT(*) as cnt FROM complaints').get() as { cnt: number };
        const seq = String(countRow.cnt + 101).padStart(4, '0');
        const complaintCode = `BJL-2026-${seq}`;
        const slaDueAt = computeSlaDeadline(db, safeCategory);

        const insertRes = db
          .prepare(
            `INSERT INTO complaints (
              complaint_code, consumer_id, category_slug, title, description,
              original_language, translated_description, district, locality, landmark,
              latitude, longitude, consumer_number, status, priority, sla_due_at, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?)`
          )
          .run(
            complaintCode,
            req.user!.id,
            safeCategory,
            title.trim(),
            description.trim(),
            aiResult.detectedLanguage,
            aiResult.translatedText,
            district.trim(),
            locality.trim(),
            typeof landmark === 'string' ? landmark.trim() : '',
            finalLat,
            finalLng,
            typeof consumerNumber === 'string' ? consumerNumber.trim() : '',
            aiResult.priorityRecommendation,
            slaDueAt,
            req.user!.isDemo ? 1 : 0
          );

        const complaintId = Number(insertRes.lastInsertRowid);

        db.prepare(
          `INSERT INTO ai_analysis_records (
            complaint_id, engine_mode, model_name, detected_language, predicted_category,
            confidence_score, priority_recommendation, priority_reason, summary, sentiment,
            safety_flags_json, recommended_department, recommended_action, embedding_json, disclaimer
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          complaintId,
          aiResult.engineMode,
          aiResult.modelName,
          aiResult.detectedLanguage,
          aiResult.predictedCategory,
          aiResult.confidenceScore,
          aiResult.priorityRecommendation,
          aiResult.priorityReason,
          aiResult.summary,
          aiResult.sentiment,
          JSON.stringify(aiResult.safetyFlags),
          aiResult.recommendedDepartment,
          aiResult.recommendedAction,
          JSON.stringify(aiResult.embedding),
          aiResult.disclaimer
        );

        db.prepare(
          `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, notes)
           VALUES (?, NULL, 'submitted', ?, 'Grievance registered and queued for triage.')`
        ).run(complaintId, req.user!.id);

        const autoOfficer = suggestOfficerForComplaint(db, safeCategory, district.trim());
        if (autoOfficer) {
          db.prepare(
            `INSERT INTO complaint_assignments (complaint_id, officer_id, department_id, assigned_by, notes, is_active)
             VALUES (?, ?, ?, ?, ?, 1)`
          ).run(complaintId, autoOfficer.officerId, autoOfficer.departmentId, req.user!.id, autoOfficer.reason);

          db.prepare(`UPDATE complaints SET status = 'assigned', updated_at = datetime('now') WHERE id = ?`).run(
            complaintId
          );

          db.prepare(
            `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, notes)
             VALUES (?, 'submitted', 'assigned', ?, ?)`
          ).run(complaintId, autoOfficer.officerId, `Auto-routed to ${autoOfficer.officerName} (${autoOfficer.reason})`);

          db.prepare(
            `INSERT INTO notifications (user_id, complaint_id, title, message, type)
             VALUES (?, ?, ?, ?, 'assignment')`
          ).run(
            autoOfficer.officerId,
            complaintId,
            `New Grievance Auto-Assigned — ${complaintCode}`,
            `${safeCategory.replace(/_/g, ' ')} in ${locality.trim()}, ${district.trim()} (${aiResult.priorityRecommendation} priority).`
          );
        }

        if (req.file) {
          db.prepare(
            `INSERT INTO complaint_attachments (complaint_id, file_name, file_path, mime_type, file_size, uploaded_by)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(
            complaintId,
            req.file.originalname,
            `/uploads/${req.file.filename}`,
            req.file.mimetype,
            req.file.size,
            req.user!.id
          );
        }

        const similarMatches = findSimilarAndClusterComplaints(db, complaintId);

        db.prepare(
          `INSERT INTO notifications (user_id, complaint_id, title, message, type)
           VALUES (?, ?, ?, ?, 'submission')`
        ).run(
          req.user!.id,
          complaintId,
          `Grievance Registered — ${complaintCode}`,
          `Your complaint in ${locality.trim()} has been logged with reference ID ${complaintCode}.`
        );

        queueEmailStub(
          db,
          req.user!.email,
          `[BijliAI] Grievance Registered: ${complaintCode}`,
          `Your ${safeCategory.replace(/_/g, ' ')} complaint in ${locality.trim()} has been registered. Target SLA deadline: ${slaDueAt}.`,
          'complaint_submitted'
        );

        logActivity(
          db,
          req.user!.id,
          req.user!.role,
          'COMPLAINT_SUBMITTED',
          'complaint',
          complaintCode,
          `Submitted ${safeCategory} complaint in ${locality.trim()} (${aiResult.engineMode})`,
          req.ip
        );

        const created = db
          .prepare(
            `SELECT c.*, u.full_name as consumer_name
             FROM complaints c JOIN users u ON u.id = c.consumer_id
             WHERE c.id = ?`
          )
          .get(complaintId) as Record<string, unknown>;

        liveEventBus.publish({
          id: `cmp-${complaintId}-${Date.now()}`,
          type: 'complaint_created',
          complaintCode,
          categorySlug: safeCategory,
          locality: locality.trim(),
          district: district.trim(),
          priority: aiResult.priorityRecommendation,
          status: 'submitted',
          summaryText: `New ${safeCategory.replace(/_/g, ' ')} grievance ${complaintCode} logged in ${locality.trim()}, ${district.trim()}`,
          isDemo: Boolean(req.user!.isDemo),
          timestamp: new Date().toISOString(),
        });

        res.status(201).json({
          complaint: formatComplaintRow(db, created),
          similarComplaints: similarMatches,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to submit grievance.';
        res.status(500).json({ error: msg });
      }
    });
  });

  router.get('/:id', requireAuth, (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid complaint ID.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT c.*, u.full_name as consumer_name
         FROM complaints c
         JOIN users u ON u.id = c.consumer_id
         WHERE c.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (req.user!.role === 'consumer' && Number(row.consumer_id) !== req.user!.id) {
      res.status(403).json({ error: 'Access denied to another consumer grievance.' });
      return;
    }

    const similar = findSimilarAndClusterComplaints(db, id);
    res.json({ complaint: formatComplaintRow(db, row), similarComplaints: similar });
  });

  router.post('/:id/comments', requireAuth, (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const { message } = req.body ?? {};
    if (typeof message !== 'string' || message.trim().length < 2) {
      res.status(400).json({ error: 'Comment message cannot be empty.' });
      return;
    }

    const complaint = db
      .prepare('SELECT id, consumer_id, complaint_code FROM complaints WHERE id = ?')
      .get(id) as { id: number; consumer_id: number; complaint_code: string } | undefined;

    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (req.user!.role === 'consumer' && complaint.consumer_id !== req.user!.id) {
      res.status(403).json({ error: 'You cannot comment on another consumer complaint.' });
      return;
    }

    db.prepare(
      `INSERT INTO complaint_comments (complaint_id, author_id, author_role, message)
       VALUES (?, ?, ?, ?)`
    ).run(id, req.user!.id, req.user!.role, message.trim());

    if (req.user!.role !== 'consumer') {
      db.prepare(
        `INSERT INTO notifications (user_id, complaint_id, title, message, type)
         VALUES (?, ?, ?, ?, 'comment')`
      ).run(
        complaint.consumer_id,
        id,
        `New Officer Message — ${complaint.complaint_code}`,
        message.trim().slice(0, 140)
      );
    }

    logActivity(
      db,
      req.user!.id,
      req.user!.role,
      'COMMENT_POSTED',
      'complaint',
      complaint.complaint_code,
      'Added message to complaint thread',
      req.ip
    );

    const row = db
      .prepare(`SELECT c.*, u.full_name as consumer_name FROM complaints c JOIN users u ON u.id = c.consumer_id WHERE c.id = ?`)
      .get(id) as Record<string, unknown>;
    res.status(201).json({ complaint: formatComplaintRow(db, row) });
  });

  router.post('/:id/reopen', requireAuth, requireRole('consumer'), (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const { reason } = req.body ?? {};
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      res.status(400).json({ error: 'Please explain why the grievance needs to be reopened (min 5 chars).' });
      return;
    }

    const complaint = db
      .prepare(
        'SELECT id, consumer_id, status, complaint_code, category_slug, locality, district, priority, is_demo FROM complaints WHERE id = ?'
      )
      .get(id) as
      | {
          id: number;
          consumer_id: number;
          status: string;
          complaint_code: string;
          category_slug: string;
          locality: string;
          district: string;
          priority: string;
          is_demo: number;
        }
      | undefined;

    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (complaint.consumer_id !== req.user!.id) {
      res.status(403).json({ error: 'You can only reopen your own grievances.' });
      return;
    }
    if (complaint.status !== 'resolved' && complaint.status !== 'closed') {
      res.status(400).json({ error: 'Only resolved or closed grievances can be reopened.' });
      return;
    }

    db.prepare(
      `UPDATE complaints
       SET status = 'in_progress', reopen_count = reopen_count + 1, resolved_at = NULL, updated_at = datetime('now')
       WHERE id = ?`
    ).run(id);

    db.prepare(
      `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, notes)
       VALUES (?, ?, 'in_progress', ?, ?)`
    ).run(id, complaint.status, req.user!.id, `Reopened by consumer: ${reason.trim()}`);

    const activeOfficer = db
      .prepare('SELECT officer_id FROM complaint_assignments WHERE complaint_id = ? AND is_active = 1')
      .get(id) as { officer_id: number } | undefined;
    if (activeOfficer) {
      db.prepare(
        `INSERT INTO notifications (user_id, complaint_id, title, message, type)
         VALUES (?, ?, ?, ?, 'reopened')`
      ).run(
        activeOfficer.officer_id,
        id,
        `Grievance Reopened — ${complaint.complaint_code}`,
        `Consumer requested reopen: ${reason.trim()}`
      );
    }

    logActivity(
      db,
      req.user!.id,
      'consumer',
      'COMPLAINT_REOPENED',
      'complaint',
      complaint.complaint_code,
      reason.trim(),
      req.ip
    );

    liveEventBus.publish({
      id: `reopen-${id}-${Date.now()}`,
      type: 'complaint_reopened',
      complaintCode: complaint.complaint_code,
      categorySlug: complaint.category_slug,
      locality: complaint.locality,
      district: complaint.district,
      priority: complaint.priority,
      status: 'in_progress',
      summaryText: `Grievance ${complaint.complaint_code} reopened in ${complaint.locality}, ${complaint.district}`,
      isDemo: complaint.is_demo === 1,
      timestamp: new Date().toISOString(),
    });

    const row = db
      .prepare(`SELECT c.*, u.full_name as consumer_name FROM complaints c JOIN users u ON u.id = c.consumer_id WHERE c.id = ?`)
      .get(id) as Record<string, unknown>;
    res.json({ complaint: formatComplaintRow(db, row) });
  });

  router.post('/:id/feedback', requireAuth, requireRole('consumer'), (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const { rating, comments, resolvedSatisfactorily } = req.body ?? {};
    const numRating = Number(rating);

    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      res.status(400).json({ error: 'Rating must be an integer between 1 and 5.' });
      return;
    }
    if (typeof comments !== 'string' || comments.trim().length < 3) {
      res.status(400).json({ error: 'Please include brief feedback comments.' });
      return;
    }

    const complaint = db.prepare('SELECT id, consumer_id, status, complaint_code FROM complaints WHERE id = ?').get(id) as
      | { id: number; consumer_id: number; status: string; complaint_code: string }
      | undefined;

    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (complaint.consumer_id !== req.user!.id) {
      res.status(403).json({ error: 'You can only review your own complaints.' });
      return;
    }
    if (complaint.status !== 'resolved' && complaint.status !== 'closed') {
      res.status(400).json({ error: 'Feedback can only be submitted after complaint resolution.' });
      return;
    }

    db.prepare(
      `INSERT INTO feedback (complaint_id, consumer_id, rating, comments, resolved_satisfactorily)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(complaint_id) DO UPDATE SET
         rating = excluded.rating,
         comments = excluded.comments,
         resolved_satisfactorily = excluded.resolved_satisfactorily`
    ).run(id, req.user!.id, numRating, comments.trim(), resolvedSatisfactorily ? 1 : 0);

    logActivity(
      db,
      req.user!.id,
      'consumer',
      'FEEDBACK_SUBMITTED',
      'complaint',
      complaint.complaint_code,
      `Submitted ${numRating}/5 resolution rating`,
      req.ip
    );

    res.status(201).json({ message: 'Thank you. Your feedback has been recorded.' });
  });

  router.post('/:id/analyze', requireAuth, requireRole('officer', 'admin'), async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const complaint = db
      .prepare('SELECT id, complaint_code, title, description, category_slug, locality, district FROM complaints WHERE id = ?')
      .get(id) as
      | {
          id: number;
          complaint_code: string;
          title: string;
          description: string;
          category_slug: string;
          locality: string;
          district: string;
        }
      | undefined;

    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }

    const aiResult = await analyzeComplaintWithAI(
      complaint.title,
      complaint.description,
      complaint.category_slug,
      complaint.locality,
      complaint.district
    );

    db.prepare(
      `INSERT INTO ai_analysis_records (
        complaint_id, engine_mode, model_name, detected_language, predicted_category,
        confidence_score, priority_recommendation, priority_reason, summary, sentiment,
        safety_flags_json, recommended_department, recommended_action, embedding_json, disclaimer, analyzed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(complaint_id) DO UPDATE SET
        engine_mode = excluded.engine_mode,
        model_name = excluded.model_name,
        detected_language = excluded.detected_language,
        predicted_category = excluded.predicted_category,
        confidence_score = excluded.confidence_score,
        priority_recommendation = excluded.priority_recommendation,
        priority_reason = excluded.priority_reason,
        summary = excluded.summary,
        sentiment = excluded.sentiment,
        safety_flags_json = excluded.safety_flags_json,
        recommended_department = excluded.recommended_department,
        recommended_action = excluded.recommended_action,
        embedding_json = excluded.embedding_json,
        disclaimer = excluded.disclaimer,
        analyzed_at = datetime('now')`
    ).run(
      complaint.id,
      aiResult.engineMode,
      aiResult.modelName,
      aiResult.detectedLanguage,
      aiResult.predictedCategory,
      aiResult.confidenceScore,
      aiResult.priorityRecommendation,
      aiResult.priorityReason,
      aiResult.summary,
      aiResult.sentiment,
      JSON.stringify(aiResult.safetyFlags),
      aiResult.recommendedDepartment,
      aiResult.recommendedAction,
      JSON.stringify(aiResult.embedding),
      aiResult.disclaimer
    );

    logActivity(
      db,
      req.user!.id,
      req.user!.role,
      'AI_REANALYZED',
      'complaint',
      complaint.complaint_code,
      `Ran ${aiResult.engineMode} triage analysis`,
      req.ip
    );

    const row = db
      .prepare(
        `SELECT c.*, u.full_name as consumer_name
         FROM complaints c JOIN users u ON u.id = c.consumer_id
         WHERE c.id = ?`
      )
      .get(id) as Record<string, unknown>;

    res.json({ complaint: formatComplaintRow(db, row) });
  });

  return router;
}
