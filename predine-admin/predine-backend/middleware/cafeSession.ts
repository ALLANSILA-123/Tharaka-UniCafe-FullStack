import crypto from 'node:crypto';
import type { Request, Response } from 'express';

const COOKIE_NAME = 'unicafe.sid';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface PasswordResetSession {
  studentId: number;
  registrationNumber: string;
  email: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

export interface CafeSession {
  studentId?: number;
  csrfToken: string;
  expiresAt: number;
  passwordReset?: PasswordResetSession;
}

function sendError(response: Response, status: number, message: string): void {
  response.status(status).json({ success: false, message });
}

export class CafeSessions {
  private readonly sessions = new Map<string, CafeSession>();

  private cookieOptions(maxAgeMs: number): string {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`;
  }

  private tokenFrom(request: Request): string | undefined {
    const cookieHeader = request.headers.cookie;
    if (!cookieHeader) return undefined;
    for (const part of cookieHeader.split(';')) {
      const [name, ...valueParts] = part.trim().split('=');
      if (name === COOKIE_NAME) {
        const value = valueParts.join('=');
        return /^[a-f0-9]{64}$/i.test(value) ? value : undefined;
      }
    }
    return undefined;
  }

  private create(response: Response, studentId?: number): { token: string; session: CafeSession } {
    const token = crypto.randomBytes(32).toString('hex');
    const session: CafeSession = {
      ...(studentId === undefined ? {} : { studentId }),
      csrfToken: crypto.randomBytes(32).toString('hex'),
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    this.sessions.set(token, session);
    response.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`,
    );
    return { token, session };
  }

  get(request: Request): CafeSession | undefined {
    const token = this.tokenFrom(request);
    if (!token) return undefined;
    const session = this.sessions.get(token);
    if (!session) return undefined;
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(token);
      return undefined;
    }
    return session;
  }

  ensure(request: Request, response: Response): CafeSession {
    const session = this.get(request);
    if (session) return session;
    return this.create(response).session;
  }

  requireStudent(request: Request, response: Response): CafeSession | undefined {
    const session = this.get(request);
    if (!session?.studentId) {
      sendError(response, 401, 'Please sign in to continue.');
      return undefined;
    }
    return session;
  }

  verifyCsrf(request: Request, response: Response, session: CafeSession, bodyToken?: unknown): boolean {
    const provided = bodyToken ?? request.get('x-csrf-token');
    if (typeof provided !== 'string') {
      sendError(response, 419, 'Invalid CSRF token.');
      return false;
    }
    const expectedBuffer = Buffer.from(session.csrfToken);
    const providedBuffer = Buffer.from(provided);
    if (
      expectedBuffer.length !== providedBuffer.length
      || !crypto.timingSafeEqual(expectedBuffer, providedBuffer)
    ) {
      sendError(response, 419, 'Invalid CSRF token.');
      return false;
    }
    return true;
  }

  login(request: Request, response: Response, studentId: number): CafeSession {
    const oldToken = this.tokenFrom(request);
    if (oldToken) this.sessions.delete(oldToken);
    return this.create(response, studentId).session;
  }

  logout(request: Request, response: Response): void {
    const token = this.tokenFrom(request);
    if (token) this.sessions.delete(token);
    response.setHeader('Set-Cookie', this.cookieOptions(0));
  }
}
