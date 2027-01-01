import type { RequestHandler } from 'express';
import {
  authenticatedOperator,
} from '../middleware/auth';
import {
  createPasswordCredentials,
  Store,
  type StoredOperator,
} from '../models/store';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface AdminAccountSummary {
  name: string;
  email: string;
  role: StoredOperator['role'];
  institutionName: string;
  isActive: boolean;
}

function accountSummary(operator: StoredOperator): AdminAccountSummary {
  return {
    name: operator.name,
    email: operator.email,
    role: operator.role,
    institutionName: operator.institutionName,
    isActive: operator.isActive,
  };
}

function findAccount(store: Store, email: string): StoredOperator | undefined {
  return store.data.operators.find(
    (operator) => operator.email.toLowerCase() === email.toLowerCase(),
  );
}

export function createAdminAccountController(store: Store) {
  const list: RequestHandler = (_request, response) => {
    response.json({ accounts: store.data.operators.map(accountSummary) });
  };

  const create: RequestHandler = async (request, response, next) => {
    try {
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
      if (password.length < 12) {
        response.status(400).json({ error: 'Set an initial password of at least 12 characters.' });
        return;
      }
      if (findAccount(store, email)) {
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
      try {
        await store.save();
      } catch (error) {
        store.data.operators.pop();
        throw error;
      }
      response.status(201).json(accountSummary(operator));
    } catch (error) {
      next(error);
    }
  };

  const setStatus: RequestHandler = async (request, response, next) => {
    try {
      const target = findAccount(store, String(request.params.email || ''));
      if (!target) {
        response.status(404).json({ error: 'Administrator account not found.' });
        return;
      }
      if (typeof request.body?.isActive !== 'boolean') {
        response.status(400).json({ error: 'Choose whether this account is active.' });
        return;
      }
      if (target.role === 'System Administrator') {
        response.status(409).json({ error: 'The system administrator cannot be disabled here.' });
        return;
      }

      const previousStatus = target.isActive;
      target.isActive = request.body.isActive;
      try {
        await store.save();
      } catch (error) {
        target.isActive = previousStatus;
        throw error;
      }
      if (!target.isActive) await store.deleteSessionsForEmail(target.email);
      response.json(accountSummary(target));
    } catch (error) {
      next(error);
    }
  };

  const resetPassword: RequestHandler = async (request, response, next) => {
    try {
      const target = findAccount(store, String(request.params.email || ''));
      if (!target) {
        response.status(404).json({ error: 'Administrator account not found.' });
        return;
      }
      if (target.role === 'System Administrator') {
        response.status(409).json({ error: 'The system administrator must change their own password in Profile.' });
        return;
      }
      const password = String(request.body?.password || '');
      if (password.length < 12) {
        response.status(400).json({ error: 'Set a password of at least 12 characters.' });
        return;
      }

      const previousCredentials = {
        passwordSalt: target.passwordSalt,
        passwordHash: target.passwordHash,
      };
      Object.assign(target, await createPasswordCredentials(password));
      try {
        await store.save();
      } catch (error) {
        Object.assign(target, previousCredentials);
        throw error;
      }
      await store.deleteSessionsForEmail(target.email);
      response.json(accountSummary(target));
    } catch (error) {
      next(error);
    }
  };

  return { list, create, setStatus, resetPassword };
}
