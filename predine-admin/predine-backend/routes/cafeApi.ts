import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createCafeContentController } from '../controllers/cafeContentController';
import { createCafeOrderController } from '../controllers/cafeOrderController';
import { createCafePaymentController } from '../controllers/cafePaymentController';
import { createCafeStudentController } from '../controllers/cafeStudentController';
import { CafeSessions } from '../middleware/cafeSession';
import type { Store } from '../models/store';
import { cafeErrorHandler } from '../services/cafeApiSupport';

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many sign-in attempts. Try again later.' },
});

const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many registration attempts. Try again later.' },
});

export function createCafeApi(store: Store, uploadsDirectory: string): express.Router {
  const router = express.Router();
  const sessions = new CafeSessions();
  const students = createCafeStudentController(store, sessions, uploadsDirectory);
  const orders = createCafeOrderController(store, sessions);
  const payments = createCafePaymentController(store, sessions);
  const content = createCafeContentController(store, sessions);

  router.use(express.json({ limit: '100kb' }));
  router.get('/csrf', students.csrf);
  router.post('/student/register', registrationLimiter, students.register);
  router.post('/student/login', loginLimiter, students.login);
  router.post('/student/logout', students.logout);
  router.get('/student/profile', students.profile);
  router.put('/student/profile', students.updateProfile);
  router.post(
    '/student/avatar',
    express.raw({ type: 'image/*', limit: '5mb' }),
    students.uploadAvatar,
  );
  router.post('/student/recover-username', students.recoverUsername);
  router.post('/student/reset-password', students.resetPassword);

  router.get('/meals/categories', content.categories);
  router.get('/meals', content.meals);
  router.get('/meals/:id', content.meal);

  router.post('/orders', orders.create);
  router.get('/orders', orders.index);
  router.get('/orders/:id', orders.show);
  router.post('/orders/:id/cancel', orders.cancel);

  router.post('/payments/stk-push', payments.stkPush);
  router.post('/payments/callback', payments.callback);
  router.get('/payments/history', payments.history);
  router.get('/payments/status/:orderId', payments.status);

  router.get('/qr-tickets', payments.tickets);
  router.get('/qr-tickets/:orderId', payments.ticket);

  router.get('/notifications', content.notifications);
  router.put('/notifications/read-all', content.markAllRead);
  router.put('/notifications/:id/read', content.markRead);

  router.use(cafeErrorHandler);
  return router;
}
