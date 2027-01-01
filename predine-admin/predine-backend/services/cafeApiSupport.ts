import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import type { Store } from '../models/store';
import type { CafeSession, CafeSessions } from '../middleware/cafeSession';

export type CafeStore = Pick<Store, 'getConnection' | 'unicafeTable'>;

export class CafeApiError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly errors?: Record<string, string>,
  ) {
    super(message);
    this.name = 'CafeApiError';
  }
}

export function success(
  response: Response,
  data: unknown,
  message = 'Success',
  status = 200,
): void {
  response.status(status).json({ success: true, message, data });
}

export function fail(response: Response, status: number, message: string, errors?: Record<string, string>): void {
  response.status(status).json({
    success: false,
    message,
    ...(errors ? { errors } : {}),
  });
}

export function asyncRoute(handler: (request: Request, response: Response) => Promise<void>): RequestHandler {
  return (request, response, next) => {
    void handler(request, response).catch(next);
  };
}

export function bodyObject(request: Request): Record<string, unknown> {
  if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) {
    throw new CafeApiError('Invalid JSON request body.', 400);
  }
  return request.body as Record<string, unknown>;
}

export function isDuplicateEntry(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY';
}

export function requireStudent(
  sessions: CafeSessions,
  request: Request,
  response: Response,
): { id: number; session: CafeSession } | undefined {
  const session = sessions.requireStudent(request, response);
  if (!session?.studentId) return undefined;
  return { id: session.studentId, session };
}

export function verifyCsrf(
  sessions: CafeSessions,
  request: Request,
  response: Response,
  session: CafeSession,
  bodyToken?: unknown,
): boolean {
  return sessions.verifyCsrf(request, response, session, bodyToken);
}

export async function inTransaction<T>(
  store: CafeStore,
  callback: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  const connection = await store.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export const cafeErrorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof CafeApiError) {
    fail(response, error.status, error.message, error.errors);
    return;
  }
  if (error instanceof SyntaxError && 'body' in error) {
    fail(response, 400, 'Invalid JSON request body.');
    return;
  }
  if (isDuplicateEntry(error)) {
    fail(response, 409, 'The username, registration number or email is already registered.');
    return;
  }
  if (
    typeof error === 'object'
    && error !== null
    && 'type' in error
    && error.type === 'entity.too.large'
  ) {
    fail(response, 413, 'Profile images must be 5 MB or smaller.');
    return;
  }
  console.error('UniCafe API error:', error);
  fail(response, 500, 'An unexpected server error occurred.');
};
