import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { createServer as createViteServer } from 'vite';
import { getPort } from '../predine-backend/config/config';

const app = express();
const port = getPort(3000);
const projectRoot = process.cwd();

async function start() {
  app.use(helmet({
    contentSecurityPolicy: process.env.NODE_ENV === 'production'
      ? {
        directives: {
          connectSrc: ["'self'", 'http://localhost:3001', 'http://172.32.186.14:3001'],
          imgSrc: ["'self'", 'data:', 'https:', 'http://localhost:3001', 'http://172.32.186.14:3001'],
        },
      }
      : false,
  }));
  let vite: Awaited<ReturnType<typeof createViteServer>> | undefined;
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(projectRoot, 'dist')));
    app.get('*', (_request, response) => {
      response.sendFile(path.join(projectRoot, 'dist', 'index.html'));
    });
  } else {
    vite = await createViteServer({
      root: projectRoot,
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`PreDine server listening on http://0.0.0.0:${port}`);
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close((error) => {
      if (error) console.error('PreDine server shutdown error:', error);
      void vite?.close().catch((closeError: unknown) => {
        console.error('PreDine frontend shutdown error:', closeError);
        process.exitCode = 1;
      });
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

void start().catch((error: unknown) => {
  console.error('PreDine server failed to start:', error);
  process.exitCode = 1;
});
