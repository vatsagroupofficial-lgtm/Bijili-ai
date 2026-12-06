import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { createApp } from './server/app.ts';
import { PORT } from './server/config.ts';
import { getDb } from './server/db.ts';
import { seedDatabase } from './server/seed.ts';
import { checkAndEscalateSlaBreaches } from './server/sla.ts';

async function startServer() {
  const db = getDb();
  seedDatabase(db);
  checkAndEscalateSlaBreaches(db);

  setInterval(() => {
    try {
      checkAndEscalateSlaBreaches(db);
    } catch {
      // Keep periodic SLA check resilient
    }
  }, 5 * 60 * 1000);

  const app = createApp(db);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BijliAI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BijliAI server:', err);
  process.exit(1);
});
