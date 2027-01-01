import type { RequestHandler } from 'express';
import {
  authenticatedOperator,
  clearSessionCookie,
  getSessionOperator,
  publicOperator,
  setSessionCookie,
} from '../middleware/auth';
import {
  isPublicRegistrationEnabled,
} from '../config/config';
import {
  Store,
  createPasswordCredentials,
  verifyPassword,
  type StoredOperator,
} from '../models/store';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createAuthController(store: Store) {
  const register: RequestHandler = async (request, response, next) => {
    try {
    if (!isPublicRegistrationEnabled()) {
      response.status(403).json({ error: 'Public account registration is disabled.' });
      return;
    }
    const name = String(request.body?.name || '').trim();
    const email = String(request.body?.email || '').trim().toLowerCase();
    const institutionName = String(request.body?.institutionName || '').trim();
    const password = String(request.body?.password || '');
    if (name.length < 2 || name.length > 150) {
      response.status(400).json({ error: 'Enter a full name of at most 150 characters.' });
      return;
    }
    if (email.length > 255 || !emailPattern.test(email)) {
      response.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (institutionName.length < 2 || institutionName.length > 150) {
      response.status(400).json({ error: 'Enter an institution name between 2 and 150 characters.' });
      return;
    }
    if (password.length < 8) {
      response.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (store.data.operators.some((operator) => operator.email.toLowerCase() === email)) {
      response.status(409).json({ error: 'An account already exists with this email.' });
      return;
    }

    const operator: StoredOperator = {
      name,
      email,
      role: 'Diner Administrator',
      location: 'Main Cafeteria',
      institutionName,
      isActive: true,
      ...await createPasswordCredentials(password),
    };
    store.data.operators.push(operator);
    await store.save();
    setSessionCookie(response, await store.createSession(email));
    response.status(201).json(publicOperator(operator));
    } catch (error) {
      next(error);
    }
  };

  const login: RequestHandler = async (request, response, next) => {
    try {
    const email = String(request.body?.email || '').trim().toLowerCase();
    const password = String(request.body?.password || '');
    const operator = store.data.operators.find((item) => item.email.toLowerCase() === email);
    if (!operator?.isActive || !await verifyPassword(password, operator)) {
      response.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    setSessionCookie(response, await store.createSession(email));
    response.json(publicOperator(operator));
    } catch (error) {
      next(error);
    }
  };

  const logout: RequestHandler = async (request, response, next) => {
    try {
    const token = request.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('predine_session='))
      ?.slice('predine_session='.length);
    if (token) await store.deleteSession(decodeURIComponent(token));
    clearSessionCookie(response);
    response.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  const me: RequestHandler = (request, response) => {
    const operator = getSessionOperator(store, request);
    if (!operator) {
      response.status(401).json({ error: 'Please sign in.' });
      return;
    }
    response.json(publicOperator(operator));
  };

  const updateProfile: RequestHandler = async (request, response, next) => {
    try {
    const operator = authenticatedOperator(response);
    const name = String(request.body?.name || '').trim();
    const email = String(request.body?.email || '').trim().toLowerCase();
    const institutionName = String(request.body?.institutionName || '').trim();
    const password = request.body?.password ? String(request.body.password) : '';
    if (name.length < 2 || name.length > 150) {
      response.status(400).json({ error: 'Enter a full name of at most 150 characters.' });
      return;
    }
    if (email.length > 255 || !emailPattern.test(email)) {
      response.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (institutionName.length < 2 || institutionName.length > 150) {
      response.status(400).json({ error: 'Enter an institution name between 2 and 150 characters.' });
      return;
    }
    if (password && password.length < 8) {
      response.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (store.data.operators.some((item) => item !== operator && item.email.toLowerCase() === email)) {
      response.status(409).json({ error: 'An account already uses that email.' });
      return;
    }
    let avatarUrl = operator.avatarUrl;
    if (request.body?.avatarUrl !== undefined) {
      if (request.body.avatarUrl === null || request.body.avatarUrl === '') {
        avatarUrl = undefined;
      } else if (typeof request.body.avatarUrl !== 'string' || !isAbsoluteHttpUrl(request.body.avatarUrl)) {
        response.status(400).json({ error: 'Profile picture URL must be an absolute HTTP or HTTPS URL.' });
        return;
      } else {
        avatarUrl = request.body.avatarUrl;
      }
    }

    const oldEmail = operator.email;
    operator.name = name;
    operator.email = email;
    operator.institutionName = institutionName;
    operator.profileColor = String(request.body?.profileColor || operator.profileColor || '#EEF2F6');
    operator.avatarUrl = avatarUrl;
    if (password) Object.assign(operator, await createPasswordCredentials(password));
    await store.updateSessionEmail(oldEmail, email);
    await store.save();
    response.json(publicOperator(operator));
    } catch (error) {
      next(error);
    }
  };

  return { register, login, logout, me, updateProfile };
}

function isAbsoluteHttpUrl(value: string): boolean {
  if (value.length > 2048 || value.trim() !== value) return false;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
}
