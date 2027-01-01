import type { Request, RequestHandler } from 'express';
import type { Response } from 'express';
import type { AuthenticatedOperator } from '../../predine-frontend/src/types';
import { Store, type StoredOperator } from '../models/store';

function readCookie(request: Request, name: string): string | undefined {
  const value = request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  return value ? decodeURIComponent(value) : undefined;
}

export function getSessionOperator(store: Store, request: Request): StoredOperator | undefined {
  return store.getOperatorForSession(readCookie(request, 'predine_session'));
}

export function setSessionCookie(response: Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `predine_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${secure}`,
  );
}

export function clearSessionCookie(response: Response): void {
  response.setHeader(
    'Set-Cookie',
    'predine_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
  );
}

export function publicOperator(operator: StoredOperator): AuthenticatedOperator {
  return {
    name: operator.name,
    email: operator.email,
    role: operator.role,
    isActive: operator.isActive,
    location: operator.location,
    institutionName: operator.institutionName,
    avatarUrl: operator.avatarUrl,
    profileColor: operator.profileColor,
  };
}

export function requireAuth(store: Store): RequestHandler {
  return (request, response, next) => {
    const operator = getSessionOperator(store, request);
    if (!operator) {
      response.status(401).json({ error: 'Please sign in.' });
      return;
    }
    response.locals.operator = operator;
    next();
  };
}

export function requireSystemAdministrator(): RequestHandler {
  return (_request, response, next) => {
    const operator = response.locals.operator as StoredOperator | undefined;
    if (operator?.role !== 'System Administrator') {
      response.status(403).json({ error: 'System administrator access is required.' });
      return;
    }
    next();
  };
}

export function authenticatedOperator(response: Response): StoredOperator {
  return response.locals.operator as StoredOperator;
}
