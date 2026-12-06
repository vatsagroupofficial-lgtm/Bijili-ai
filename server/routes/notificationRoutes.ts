import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { type AuthRequest, createAuthMiddleware } from '../auth.ts';

export function createNotificationRoutes(db: DatabaseSync): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  router.use(requireAuth);

  router.get('/', (req: AuthRequest, res) => {
    const items = db
      .prepare(
        `SELECT n.*, c.complaint_code
         FROM notifications n
         LEFT JOIN complaints c ON c.id = n.complaint_id
         WHERE n.user_id = ?
         ORDER BY n.id DESC
         LIMIT 50`
      )
      .all(req.user!.id);
    res.json({ notifications: items });
  });

  router.patch('/:id/read', (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    res.json({ message: 'Notification marked as read.' });
  });

  router.post('/read-all', (req: AuthRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
    res.json({ message: 'All notifications marked as read.' });
  });

  return router;
}
