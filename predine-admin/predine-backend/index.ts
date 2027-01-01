import 'dotenv/config';
import path from 'node:path';
import { stat } from 'node:fs/promises';
import express from 'express';
import helmet from 'helmet';
import {
  getCorsOrigins,
  getStorePath,
  getTrustProxyHops,
  getUnifiedStaticDirectories,
  port,
} from './config/config';
import { createApi } from './routes/api';

const app = express();
const corsOrigins = getCorsOrigins();

async function start() {
  const staticDirectories = getUnifiedStaticDirectories();
  await Promise.all([
    requireDirectory(staticDirectories.cafeFrontend, 'Cafe frontend'),
    requireDirectory(staticDirectories.predineDist, 'PreDine frontend build'),
  ]);
  const legacyUploadsAvailable = await directoryExists(staticDirectories.legacyCafeUploads);
  const api = await createApi(getStorePath());
  app.set('trust proxy', getTrustProxyHops());
  app.use((request, response, next) => {
    const origin = request.get('origin');
    if (origin && corsOrigins.has(origin)) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Credentials', 'true');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token');
      response.setHeader('Vary', 'Origin');
      if (request.method === 'OPTIONS') {
        response.sendStatus(204);
        return;
      }
    }
    next();
  });
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          'https://cdnjs.cloudflare.com',
          'https://cdn.jsdelivr.net',
          'https://unpkg.com',
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://cdnjs.cloudflare.com',
          'https://cdn.jsdelivr.net',
          'https://fonts.googleapis.com',
          'https://unpkg.com',
        ],
        fontSrc: [
          "'self'",
          'data:',
          'https://cdnjs.cloudflare.com',
          'https://cdn.jsdelivr.net',
          'https://fonts.gstatic.com',
        ],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
        connectSrc: ["'self'", 'https://generativelanguage.googleapis.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
  }));
  app.use((_request, response, next) => {
    response.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    next();
  });
  app.use('/uploads', express.static(api.uploadsDirectory, { dotfiles: 'deny', index: false }));
  if (legacyUploadsAvailable) {
    app.use('/uploads', express.static(staticDirectories.legacyCafeUploads, { dotfiles: 'deny', index: false }));
  }
  app.use('/api', api.router);
  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'API route not found.' });
  });
  app.get(/^\/cafe$/, (_request, response) => response.redirect(308, '/cafe/'));
  app.use('/cafe', express.static(staticDirectories.cafeFrontend, { dotfiles: 'deny' }));
  app.use('/cafe', (_request, response) => response.sendStatus(404));
  app.use('/uploads', (_request, response) => response.sendStatus(404));
  app.use(express.static(staticDirectories.predineDist, { dotfiles: 'deny' }));
  app.get('*', (request, response, next) => {
    if (request.path.startsWith('/cafe/') || request.path.startsWith('/uploads/')) {
      next();
      return;
    }
    response.sendFile(path.join(staticDirectories.predineDist, 'index.html'), (error) => {
      if (error) next(error);
    });
  });

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Unified PreDine and UniCafe server listening on http://0.0.0.0:${port}`);
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close((error) => {
      if (error) console.error('PreDine API shutdown error:', error);
      void api.close().catch((closeError: unknown) => {
        console.error('PreDine database shutdown error:', closeError);
        process.exitCode = 1;
      });
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

async function requireDirectory(directory: string, label: string): Promise<void> {
  const details = await stat(directory).catch((error: unknown) => {
    throw new Error(`${label} directory is unavailable at ${directory}. Build or configure it before starting.`, {
      cause: error,
    });
  });
  if (!details.isDirectory()) throw new Error(`${label} path is not a directory: ${directory}`);
}

async function directoryExists(directory: string): Promise<boolean> {
  try {
    return (await stat(directory)).isDirectory();
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

void start().catch((error: unknown) => {
  console.error('PreDine API failed to start:', error);
  process.exitCode = 1;
});
