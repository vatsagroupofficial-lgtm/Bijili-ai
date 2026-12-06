import path from 'node:path';
import express, { type Express } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { UPLOAD_DIR } from './config.ts';
import { createAdminRoutes } from './routes/adminRoutes.ts';
import { createAnalyticsRoutes } from './routes/analyticsRoutes.ts';
import { createAuthRoutes } from './routes/authRoutes.ts';
import { createComplaintRoutes } from './routes/complaintRoutes.ts';
import { createNoticeAdminRoutes } from './routes/noticeAdminRoutes.ts';
import { createNotificationRoutes } from './routes/notificationRoutes.ts';
import { createOfficerRoutes } from './routes/officerRoutes.ts';
import { createPublicRoutes } from './routes/publicRoutes.ts';

export function createApp(db: DatabaseSync): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (origin && host) {
      try {
        const originUrl = new URL(origin);
        if (originUrl.host === host) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Access-Control-Allow-Credentials', 'true');
          res.setHeader('Vary', 'Origin');
        }
      } catch {
        // Ignore malformed Origin header
      }
    }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/uploads/:filename', (req, res) => {
    const safeName = path.basename(String(req.params.filename || ''));
    const resolved = path.resolve(UPLOAD_DIR, safeName);
    if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(403).json({ error: 'Invalid file path.' });
      return;
    }
    res.sendFile(resolved, (err) => {
      if (err) {
        res.status(404).json({ error: 'Attachment not found.' });
      }
    });
  });

  app.get('/api/health', (_req, res) => {
    try {
      const row = db.prepare('SELECT 1 as ok').get() as { ok: number };
      const geminiConfigured = Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      );
      res.json({
        status: 'ok',
        database: row?.ok === 1 ? 'connected' : 'error',
        aiEngine: geminiConfigured ? 'gemini-3-flash-preview' : 'rule_based_fallback',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(500).json({ status: 'error', database: 'disconnected' });
    }
  });

  app.use('/api/auth', createAuthRoutes(db));
  app.use('/api/complaints', createComplaintRoutes(db));
  app.use('/api/officer', createOfficerRoutes(db));
  app.use('/api/admin/notices', createNoticeAdminRoutes(db));
  app.use('/api/admin', createAdminRoutes(db));
  app.use('/api/analytics', createAnalyticsRoutes(db));
  app.use('/api/notifications', createNotificationRoutes(db));
  app.use('/api/public', createPublicRoutes(db));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
