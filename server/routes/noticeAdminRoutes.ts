import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { type AuthRequest, createAuthMiddleware, logActivity, requireRole } from '../auth.ts';
import { NOTICE_TYPES, ODISHA_DISTRICTS, ODISHA_KNOWN_LOCALITIES } from '../config.ts';
import { liveEventBus } from '../liveEvents.ts';
import { queueEmailStub } from '../sla.ts';

function resolveCoords(locality: string, district: string, lat?: unknown, lng?: unknown): { lat: number; lng: number } {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (Number.isFinite(numLat) && numLat >= 17 && numLat <= 23 && Number.isFinite(numLng) && numLng >= 81 && numLng <= 88) {
    return { lat: numLat, lng: numLng };
  }
  const knownLoc = ODISHA_KNOWN_LOCALITIES.find(
    (item) => item.locality.toLowerCase() === locality.trim().toLowerCase()
  );
  if (knownLoc) {
    return { lat: knownLoc.lat, lng: knownLoc.lng };
  }
  const dist = ODISHA_DISTRICTS.find((d) => d.name === district.trim()) || ODISHA_DISTRICTS[0];
  return { lat: dist.lat, lng: dist.lng };
}

export function createNoticeAdminRoutes(db: DatabaseSync): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  router.use(requireAuth, requireRole('admin', 'officer'));

  router.get('/', (_req, res) => {
    const notices = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n
         LEFT JOIN users u ON u.id = n.posted_by
         ORDER BY n.id DESC`
      )
      .all();
    res.json({ notices });
  });

  router.post('/', (req: AuthRequest, res) => {
    const {
      title,
      body,
      noticeType,
      locality,
      district,
      latitude,
      longitude,
      startsAt,
      endsAt,
      affectedConsumers,
      helpline,
    } = req.body ?? {};

    if (
      typeof title !== 'string' ||
      title.trim().length < 5 ||
      typeof body !== 'string' ||
      body.trim().length < 10 ||
      typeof locality !== 'string' ||
      !locality.trim() ||
      typeof district !== 'string' ||
      !district.trim() ||
      typeof startsAt !== 'string' ||
      !startsAt.trim()
    ) {
      res.status(400).json({
        error: 'Title, detailed notice body, locality, district, and start time are required.',
      });
      return;
    }

    const safeType = (NOTICE_TYPES as readonly string[]).includes(String(noticeType))
      ? String(noticeType)
      : 'general';

    const parsedStart = Date.parse(startsAt);
    if (Number.isNaN(parsedStart)) {
      res.status(400).json({ error: 'Invalid start date/time format.' });
      return;
    }
    const isoStart = new Date(parsedStart).toISOString();

    let isoEnd: string | null = null;
    if (typeof endsAt === 'string' && endsAt.trim()) {
      const parsedEnd = Date.parse(endsAt);
      if (Number.isNaN(parsedEnd)) {
        res.status(400).json({ error: 'Invalid end date/time format.' });
        return;
      }
      isoEnd = new Date(parsedEnd).toISOString();
    }

    const coords = resolveCoords(locality, district, latitude, longitude);
    const safeAffected =
      affectedConsumers !== undefined && affectedConsumers !== null && affectedConsumers !== ''
        ? Math.max(0, Math.round(Number(affectedConsumers)))
        : null;

    const result = db
      .prepare(
        `INSERT INTO notices (
          title, body, notice_type, locality, district, latitude, longitude,
          starts_at, ends_at, affected_consumers, helpline, is_active, is_demo, posted_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        title.trim(),
        body.trim(),
        safeType,
        locality.trim(),
        district.trim(),
        coords.lat,
        coords.lng,
        isoStart,
        isoEnd,
        Number.isFinite(safeAffected as number) ? safeAffected : null,
        typeof helpline === 'string' && helpline.trim() ? helpline.trim() : '1912',
        req.user!.isDemo ? 1 : 0,
        req.user!.id
      );

    const noticeId = Number(result.lastInsertRowid);

    // Queue notification stubs for locality subscribers
    const subs = db
      .prepare(`SELECT contact_value, channel FROM notice_subscriptions WHERE LOWER(locality) = LOWER(?)`)
      .all(locality.trim()) as Array<{ contact_value: string; channel: string }>;

    for (const sub of subs) {
      queueEmailStub(
        db,
        sub.contact_value,
        `[BijliAI Notice · ${locality.trim()}] ${title.trim()}`,
        `${safeType.toUpperCase()} alert for ${locality.trim()}: ${body.trim().slice(0, 140)}`,
        `notice_${sub.channel}`
      );
    }

    logActivity(
      db,
      req.user!.id,
      req.user!.role,
      'NOTICE_CREATED',
      'notice',
      noticeId,
      `Published ${safeType} notice for ${locality.trim()}, ${district.trim()}: ${title.trim()}`,
      req.ip
    );

    liveEventBus.publishNoticeUpdate({
      id: `notice-new-${noticeId}-${Date.now()}`,
      eventType: 'notice_created',
      locality: locality.trim(),
      district: district.trim(),
      noticeId,
      noticeType: safeType,
      title: title.trim(),
      timestamp: new Date().toISOString(),
    });

    const created = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.id = ?`
      )
      .get(noticeId);

    res.status(201).json({ notice: created });
  });

  router.put('/:id', (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM notices WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Notice not found.' });
      return;
    }

    const { title, body, noticeType, locality, district, startsAt, endsAt, affectedConsumers, helpline, isActive } =
      req.body ?? {};

    const nextType =
      typeof noticeType === 'string' && (NOTICE_TYPES as readonly string[]).includes(noticeType)
        ? noticeType
        : String(existing.notice_type);

    const nextLocality = typeof locality === 'string' && locality.trim() ? locality.trim() : String(existing.locality);
    const nextDistrict = typeof district === 'string' && district.trim() ? district.trim() : String(existing.district);
    const coords = resolveCoords(nextLocality, nextDistrict);

    const nextStart =
      typeof startsAt === 'string' && !Number.isNaN(Date.parse(startsAt))
        ? new Date(startsAt).toISOString()
        : String(existing.starts_at);
    const nextEnd =
      endsAt === null || endsAt === ''
        ? null
        : typeof endsAt === 'string' && !Number.isNaN(Date.parse(endsAt))
          ? new Date(endsAt).toISOString()
          : (existing.ends_at as string | null);

    db.prepare(
      `UPDATE notices
       SET title = ?, body = ?, notice_type = ?, locality = ?, district = ?,
           latitude = ?, longitude = ?, starts_at = ?, ends_at = ?,
           affected_consumers = ?, helpline = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      typeof title === 'string' && title.trim() ? title.trim() : String(existing.title),
      typeof body === 'string' && body.trim() ? body.trim() : String(existing.body),
      nextType,
      nextLocality,
      nextDistrict,
      coords.lat,
      coords.lng,
      nextStart,
      nextEnd,
      affectedConsumers !== undefined
        ? affectedConsumers === null || affectedConsumers === ''
          ? null
          : Math.max(0, Math.round(Number(affectedConsumers)))
        : (existing.affected_consumers as number | null),
      typeof helpline === 'string' && helpline.trim() ? helpline.trim() : String(existing.helpline),
      typeof isActive === 'boolean' ? (isActive ? 1 : 0) : Number(existing.is_active),
      id
    );

    logActivity(db, req.user!.id, req.user!.role, 'NOTICE_UPDATED', 'notice', id, `Updated notice #${id}`, req.ip);

    liveEventBus.publishNoticeUpdate({
      id: `notice-upd-${id}-${Date.now()}`,
      eventType: 'notice_updated',
      locality: nextLocality,
      district: nextDistrict,
      noticeId: id,
      noticeType: nextType,
      title: typeof title === 'string' && title.trim() ? title.trim() : String(existing.title),
      timestamp: new Date().toISOString(),
    });

    const updated = db
      .prepare(
        `SELECT n.*, u.full_name as posted_by_name, u.role as posted_by_role
         FROM notices n LEFT JOIN users u ON u.id = n.posted_by
         WHERE n.id = ?`
      )
      .get(id);

    res.json({ notice: updated });
  });

  router.delete('/:id', (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, locality, district, title FROM notices WHERE id = ?').get(id) as
      | { id: number; locality: string; district: string; title: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Notice not found.' });
      return;
    }

    db.prepare(`UPDATE notices SET is_active = 0, updated_at = datetime('now') WHERE id = ?`).run(id);

    logActivity(
      db,
      req.user!.id,
      req.user!.role,
      'NOTICE_DEACTIVATED',
      'notice',
      id,
      `Deactivated notice #${id} (${existing.title})`,
      req.ip
    );

    liveEventBus.publishNoticeUpdate({
      id: `notice-del-${id}-${Date.now()}`,
      eventType: 'notice_deactivated',
      locality: existing.locality,
      district: existing.district,
      noticeId: id,
      title: existing.title,
      timestamp: new Date().toISOString(),
    });

    res.json({ message: 'Notice deactivated.' });
  });

  return router;
}
