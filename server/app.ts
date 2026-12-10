import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { getActiveDbProvider, getStore } from './store.js';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import emergencyRoutes from './routes/emergencies.js';
import iotRoutes from './routes/iot.js';
import tileRoutes from './routes/tiles.js';

export async function createApp(): Promise<express.Express> {
  await getStore();

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.use('/api', (req, res, next) => {
    if (!req.path.startsWith('/tiles')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
    next();
  });

  app.use('/api/tiles', tileRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'SmartRoute API',
      dbProvider: getActiveDbProvider(),
      demoMode: process.env.DEMO_MODE === 'true',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', emergencyRoutes);
  app.use('/api/iot', iotRoutes);

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const message = err instanceof Error ? err.message : 'Internal server error.';
      res.status(400).json({ error: message });
    }
  );

  // Serve built React frontend in standalone Node mode (Vercel serves dist/ directly via CDN)
  if (process.env.VERCEL !== '1') {
    const distDir = path.resolve('./dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}
