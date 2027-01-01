import crypto from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import { getSessionOperator } from './auth';
import type { Store } from '../models/store';

const counterSessionLifetimeMs = 12 * 60 * 60 * 1000;
const counterSessionCookie = 'predine_counter_session';

function readCookie(request: Request, name: string): string | undefined {
  const value = request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

function setCounterCookie(response: Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${counterSessionCookie}=${encodeURIComponent(token)}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${counterSessionLifetimeMs / 1000}${secure}`,
  );
}

function clearCounterCookie(response: Response): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${counterSessionCookie}=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  );
}

export function createCounterAuth(store: Store) {
  const sessions = new Map<string, number>();

  const sessionExpiresAt = (request: Request): number | undefined => {
    const token = readCookie(request, counterSessionCookie);
    if (!token) return undefined;
    const expiresAt = sessions.get(token);
    if (expiresAt === undefined) return undefined;
    if (expiresAt <= Date.now()) {
      sessions.delete(token);
      return undefined;
    }
    return expiresAt;
  };

  const authenticate: RequestHandler = (request, response) => {
    const pin = request.body?.pin;
    if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
      response.status(400).json({ error: 'Enter the four-digit Counter PIN.' });
      return;
    }
    const expectedPin = process.env.COUNTER_PIN;
    if (!expectedPin || !/^\d{4}$/.test(expectedPin)) {
      response.status(503).json({ error: 'Counter PIN is not configured on the server.' });
      return;
    }
    const supplied = Buffer.from(pin);
    const expected = Buffer.from(expectedPin);
    if (!crypto.timingSafeEqual(supplied, expected)) {
      response.status(401).json({ error: 'Incorrect Counter PIN.' });
      return;
    }

    const now = Date.now();
    for (const [token, expiresAt] of sessions) {
      if (expiresAt <= now) sessions.delete(token);
    }
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = now + counterSessionLifetimeMs;
    sessions.set(token, expiresAt);
    setCounterCookie(response, token);
    response.json({ authenticated: true, expiresAt });
  };

  const checkSession: RequestHandler = (request, response) => {
    const expiresAt = sessionExpiresAt(request);
    if (expiresAt === undefined) {
      clearCounterCookie(response);
      response.status(401).json({ error: 'Enter the Counter PIN to continue.' });
      return;
    }
    response.json({ authenticated: true, expiresAt });
  };

  const logout: RequestHandler = (request, response) => {
    const token = readCookie(request, counterSessionCookie);
    if (token) sessions.delete(token);
    clearCounterCookie(response);
    response.status(204).end();
  };

  const requireOperatorOrCounter: RequestHandler = (request, response, next) => {
    if (sessionExpiresAt(request) !== undefined) {
      response.locals.counterStaffUsername = process.env.COUNTER_STAFF_USERNAME?.trim() || 'counter';
      next();
      return;
    }
    const operator = getSessionOperator(store, request);
    if (operator) {
      response.locals.operator = operator;
      next();
      return;
    }
    response.status(401).json({ error: 'Sign in or unlock the Serving Counter.' });
  };

  return { authenticate, checkSession, logout, requireOperatorOrCounter };
}
