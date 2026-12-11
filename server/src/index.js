import http from 'http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { env } from './config/env.js';
import { initDatabase, pool } from './db/index.js';
import { h } from './utils/asyncHandler.js';
import { initSocket } from './sockets/index.js';
import publicRoutes from './routes/public.js';
import adminRoutes from './routes/admin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

try {
  await initDatabase();
  console.log('[DB] PostgreSQL connected and schema ready.');
} catch (err) {
  console.error('[DB] Could not connect/initialise PostgreSQL:', err.message);
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
initSocket(server);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
);
app.use(
  cors({
    origin: env.clientOrigin,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));

// Uploaded dish images are stored in PostgreSQL (permanent), not on disk
app.get(
  '/uploads/:name',
  h(async (req, res) => {
    const { rows } = await pool.query('SELECT mime, data FROM uploaded_images WHERE id = $1', [
      req.params.name,
    ]);
    if (!rows[0]) return res.status(404).end();
    res.set({
      'Content-Type': rows[0].mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(rows[0].data);
  })
);

// API routes
app.use('/api', publicRoutes);
app.use('/api/admin', adminRoutes);

// Serve built client in production
const clientDist = path.resolve(__dirname, '../../client/dist');
if (env.nodeEnv === 'production' && fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      return next();
    }
    return res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Global error handler
app.use((err, _req, res, _next) => {
  if (err?.message === 'Only image files are allowed.') {
    return res.status(400).json({ error: err.message });
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Uploaded image must be under 5 MB.' });
  }
  console.error('[Server Error]', err);
  return res.status(500).json({ error: 'An unexpected server error occurred.' });
});

server.listen(env.port, () => {
  console.log(`Restaurant server listening on http://localhost:${env.port}`);
});
