import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import { getCorsOrigins, getStorePath, getTrustProxyHops, port } from './config/config';
import { createApi } from './routes/api';

const app = express();
const corsOrigins = getCorsOrigins();

async function start() {
  const api = await createApi(getStorePath());
  app.set('trust proxy', getTrustProxyHops());
  app.use((request, response, next) => {
    const origin = request.get('origin');
    if (origin && corsOrigins.has(origin)) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Credentials', 'true');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      response.setHeader('Vary', 'Origin');
      if (request.method === 'OPTIONS') {
        response.sendStatus(204);
        return;
      }
    }
    next();
  });
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use('/uploads', express.static(api.uploadsDirectory, { dotfiles: 'deny', index: false }));
  app.use('/api', api.router);
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`PreDine API listening on http://0.0.0.0:${port}`);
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

void start().catch((error: unknown) => {
  console.error('PreDine API failed to start:', error);
  process.exitCode = 1;
});
