import bcrypt from 'bcryptjs';
import type { RequestHandler } from 'express';
import {
  Store,
  StudentHasOrdersError,
  StudentNotFoundError,
  type StudentFields,
} from '../models/store';

interface StudentInput extends StudentFields {
  password?: string;
}

function normalizePhone(value: string): string | null {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('254')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return /^[71]\d{8}$/.test(digits) ? `254${digits}` : null;
}

function parseStudentInput(body: unknown, requirePassword: boolean): StudentInput | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Student details must be an object.';
  }
  const input = body as Record<string, unknown>;
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const registrationNumber = typeof input.registrationNumber === 'string'
    ? input.registrationNumber.trim()
    : '';
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!/^[A-Za-z0-9_.-]{3,50}$/.test(username)) {
    return 'Use 3-50 letters, numbers, dots, underscores or hyphens for the username.';
  }
  if (!/^[A-Za-z0-9 -]{3,50}$/.test(registrationNumber)) {
    return 'Enter a valid registration number (3-50 letters, numbers, spaces or hyphens).';
  }
  if (fullName.length < 3 || fullName.length > 150) {
    return 'Enter a full name of 3-150 characters.';
  }
  if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter a valid email address of at most 150 characters.';
  }

  let phone: string | null = null;
  if (input.phone !== undefined && input.phone !== null) {
    if (typeof input.phone !== 'string') return 'Phone must be a string or null.';
    const rawPhone = input.phone.trim();
    if (rawPhone) {
      phone = normalizePhone(rawPhone);
      if (!phone) return 'Enter a valid Kenyan mobile phone number.';
    }
  }

  let password: string | undefined;
  if (input.password !== undefined && input.password !== null) {
    if (typeof input.password !== 'string') return 'Password must be a string.';
    if (input.password !== '') {
      if (input.password.length < 8) return 'Password must contain at least 8 characters.';
      if (Buffer.byteLength(input.password, 'utf8') > 72) {
        return 'Password must not exceed 72 UTF-8 bytes for PHP bcrypt compatibility.';
      }
      password = input.password;
    }
  }
  if (requirePassword && !password) return 'A password of at least 8 characters is required.';

  return { username, registrationNumber, fullName, email, phone, password };
}

async function hashStudentPassword(password: string): Promise<string> {
  const hash = await bcrypt.hash(password, 12);
  if (!hash.startsWith('$2a$') && !hash.startsWith('$2b$')) {
    throw new Error('bcryptjs returned an unsupported password hash.');
  }
  return `$2y$${hash.slice(4)}`;
}

function isDuplicateEntry(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === 'ER_DUP_ENTRY';
}

function parseId(value: string): number | undefined {
  if (!/^[1-9]\d*$/.test(value)) return undefined;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : undefined;
}

export function createStudentController(store: Store) {
  const list: RequestHandler = async (_request, response, next) => {
    try {
      response.json(await store.getStudents());
    } catch (error) {
      next(error);
    }
  };

  const create: RequestHandler = async (request, response, next) => {
    const input = parseStudentInput(request.body, true);
    if (typeof input === 'string') {
      response.status(400).json({ error: input });
      return;
    }
    if (!input.password) {
      response.status(400).json({ error: 'A password of at least 8 characters is required.' });
      return;
    }
    try {
      const { password, ...student } = input;
      const saved = await store.createStudent(student, await hashStudentPassword(password));
      response.status(201).json(saved);
    } catch (error) {
      if (isDuplicateEntry(error)) {
        response.status(409).json({ error: 'Username, registration number, or email is already in use.' });
        return;
      }
      next(error);
    }
  };

  const update: RequestHandler = async (request, response, next) => {
    const id = parseId(request.params.id);
    if (!id) {
      response.status(400).json({ error: 'Student ID must be a positive integer.' });
      return;
    }
    const input = parseStudentInput(request.body, false);
    if (typeof input === 'string') {
      response.status(400).json({ error: input });
      return;
    }
    try {
      const { password, ...student } = input;
      const passwordHash = password ? await hashStudentPassword(password) : undefined;
      response.json(await store.updateStudent(id, student, passwordHash));
    } catch (error) {
      if (error instanceof StudentNotFoundError) {
        response.status(404).json({ error: error.message });
        return;
      }
      if (isDuplicateEntry(error)) {
        response.status(409).json({ error: 'Username, registration number, or email is already in use.' });
        return;
      }
      next(error);
    }
  };

  const remove: RequestHandler = async (request, response, next) => {
    const id = parseId(request.params.id);
    if (!id) {
      response.status(400).json({ error: 'Student ID must be a positive integer.' });
      return;
    }
    try {
      await store.deleteStudent(id);
      response.status(204).end();
    } catch (error) {
      if (error instanceof StudentNotFoundError) {
        response.status(404).json({ error: error.message });
        return;
      }
      if (error instanceof StudentHasOrdersError) {
        response.status(409).json({ error: error.message });
        return;
      }
      next(error);
    }
  };

  return { list, create, update, remove };
}
