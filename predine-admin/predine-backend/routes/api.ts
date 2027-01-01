import express from 'express';
import type { ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import {
  getCorsOrigins,
  getUploadsDirectory,
  getUploadsPublicUrl,
  isAllowedRequestOrigin,
  isProduction,
} from '../config/config';
import { createAdminAccountController } from '../controllers/adminAccountController';
import { createAuthController } from '../controllers/authController';
import { createGatewayController } from '../controllers/gatewayController';
import { createMenuController } from '../controllers/menuController';
import { createImageUploadController } from '../controllers/menuImageController';
import { createOrderController } from '../controllers/orderController';
import { createQrTicketController } from '../controllers/qrTicketController';
import { createStudentController } from '../controllers/studentController';
import { requireAuth, requireSystemAdministrator } from '../middleware/auth';
import { createCounterAuth } from '../middleware/counterAuth';
import { Store } from '../models/store';
import { createCafeApi } from './cafeApi';

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again later.' },
});

const counterLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Too many Counter PIN attempts. Try again later.' },
});

const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many registration attempts. Try again later.' },
});

export async function createApi(storePath: string | undefined): Promise<{
  router: express.Router;
  uploadsDirectory: string;
  close: () => Promise<void>;
}> {
  const router = express.Router();
  const store = await Store.create(storePath);
  const corsOrigins = getCorsOrigins();
  const uploadsDirectory = getUploadsDirectory();
  const uploadsPublicUrl = getUploadsPublicUrl();
  const auth = createAuthController(store);
  const adminAccounts = createAdminAccountController(store);
  const menu = createMenuController(store);
  const gateways = createGatewayController(store);
  const orders = createOrderController(store);
  const qrTickets = createQrTicketController(store);
  const students = createStudentController(store);
  const counterAuth = createCounterAuth(store);
  const cafeApi = createCafeApi(store, uploadsDirectory);

  router.use(helmet());
  router.use(express.json({ limit: '100kb' }));
  router.use((request, response, next) => {
    const mutatingMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method);
    const origin = request.get('origin');
    const requestOrigin = request.get('host') ? `${request.protocol}://${request.get('host')}` : '';
    if (isProduction() && mutatingMethod && !isAllowedRequestOrigin(origin, requestOrigin, corsOrigins)) {
      response.status(403).json({ error: 'Cross-origin requests are not allowed.' });
      return;
    }
    next();
  });
  router.get('/health', async (_request, response) => {
    try {
      await store.ping();
      response.json({ status: 'ok' });
    } catch (error) {
      console.error('PreDine database health check failed:', error);
      response.status(503).json({ status: 'unavailable' });
    }
  });

  router.post('/auth/register', registrationLimiter, auth.register);
  router.post('/auth/login', loginLimiter, auth.login);
  router.post('/auth/logout', auth.logout);
  router.get('/auth/me', auth.me);
  router.post('/counter/authenticate', counterLoginLimiter, counterAuth.authenticate);
  router.get('/counter/session', counterAuth.checkSession);
  router.post('/counter/logout', counterAuth.logout);
  router.put('/auth/profile', requireAuth(store), auth.updateProfile);
  router.get('/admin-accounts', requireAuth(store), requireSystemAdministrator(), adminAccounts.list);
  router.post('/admin-accounts', requireAuth(store), requireSystemAdministrator(), adminAccounts.create);
  router.patch(
    '/admin-accounts/:email/status',
    requireAuth(store),
    requireSystemAdministrator(),
    adminAccounts.setStatus,
  );
  router.put(
    '/admin-accounts/:email/password',
    requireAuth(store),
    requireSystemAdministrator(),
    adminAccounts.resetPassword,
  );
  router.post(
    '/auth/profile/avatar',
    requireAuth(store),
    express.raw({ type: 'image/*', limit: '5mb' }),
    createImageUploadController(uploadsDirectory, uploadsPublicUrl),
  );

  router.get('/bootstrap', requireAuth(store), async (_request, response, next) => {
    try {
    response.json({
      menuItems: await store.getMenuItems(),
      orders: await store.getOrders(),
      students: await store.getStudents(),
      gateways: store.data.gateways,
    });
    } catch (error) {
      next(error);
    }
  });

  router.post('/menu-items', requireAuth(store), menu.create);
  router.post(
    '/menu-items/image',
    requireAuth(store),
    express.raw({ type: 'image/*', limit: '5mb' }),
    createImageUploadController(uploadsDirectory, uploadsPublicUrl),
  );
  router.put('/menu-items/:id', requireAuth(store), menu.replace);
  router.patch('/menu-items/:id', requireAuth(store), menu.update);
  router.delete('/menu-items/:id', requireAuth(store), menu.remove);

  router.put('/gateways/:id', requireAuth(store), gateways.update);
  router.patch('/gateways/:id/test', requireAuth(store), gateways.test);
  router.patch('/orders/:id/status', requireAuth(store), orders.updateStatus);
  router.post('/qr-tickets/verify', counterAuth.requireOperatorOrCounter, qrTickets.verify);

  router.get('/students', requireAuth(store), students.list);
  router.post('/students', requireAuth(store), students.create);
  router.put('/students/:id', requireAuth(store), students.update);
  router.delete('/students/:id', requireAuth(store), students.remove);

  router.use('/', cafeApi);

  const handleErrors: ErrorRequestHandler = (error, _request, response, _next) => {
    if (error instanceof SyntaxError && 'body' in error) {
      response.status(400).json({ error: 'Request body must be valid JSON.' });
      return;
    }
    if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.too.large') {
      response.status(413).json({ error: 'Request body is too large.' });
      return;
    }
    console.error('PreDine API error:', error);
    response.status(500).json({ error: 'An unexpected server error occurred.' });
  };
  router.use(handleErrors);

  return { router, uploadsDirectory, close: () => store.close() };
}
