import crypto from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import type { CafeSessions } from '../middleware/cafeSession';
import {
  asyncRoute,
  bodyObject,
  CafeApiError,
  fail,
  requireStudent,
  success,
  verifyCsrf,
  type CafeStore,
} from '../services/cafeApiSupport';
import { normalizeCafeUploadUrl } from '../services/cafeAssetUrl';

interface StudentRow extends RowDataPacket {
  id: number;
  role_id: number;
  username: string;
  registration_number: string;
  full_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  password_hash: string;
  role_name?: string;
  created_at?: Date | string;
}

export async function verifyCafePassword(password: string, passwordHash: string): Promise<boolean> {
  const compatibleHash = passwordHash.replace(/^\$2y\$/, '$2b$');
  return bcrypt.compare(password, compatibleHash);
}

function studentTable(store: CafeStore): string {
  return store.unicafeTable('students');
}

function validPhone(value: string): string | null {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('254')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return /^[71]\d{8}$/.test(digits) ? `254${digits}` : null;
}

function normalizedImageType(buffer: Buffer): { mime: string; extension: string } | undefined {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', extension: '.jpg' };
  }
  if (
    buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { mime: 'image/png', extension: '.png' };
  }
  if (
    buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { mime: 'image/webp', extension: '.webp' };
  }
  return undefined;
}

function recoveryIdentity(data: Record<string, unknown>): {
  registrationNumber: string;
  email: string;
} {
  const registrationNumber = typeof data.registration_number === 'string'
    ? data.registration_number.trim()
    : '';
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  const errors: Record<string, string> = {};
  if (!registrationNumber) errors.registration_number = 'Enter your registration number.';
  else if (!/^[A-Za-z0-9 -]{3,50}$/.test(registrationNumber)) {
    errors.registration_number = 'Enter a valid registration number.';
  }
  if (!email) errors.email = 'Enter your email address.';
  else if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (Object.keys(errors).length > 0) throw new CafeApiError('Validation failed.', 422, errors);
  return { registrationNumber, email };
}

export function createCafeStudentController(
  store: CafeStore,
  sessions: CafeSessions,
  uploadsDirectory: string,
) {
  const table = studentTable(store);

  const csrf = asyncRoute(async (request, response) => {
    const session = sessions.ensure(request, response);
    success(response, { csrf_token: session.csrfToken });
  });

  const register = asyncRoute(async (request, response) => {
    const data = bodyObject(request);
    const session = sessions.ensure(request, response);
    if (!verifyCsrf(sessions, request, response, session, data.csrf_token)) return;

    const username = typeof data.username === 'string' ? data.username.trim() : '';
    const registrationNumber = typeof data.registration_number === 'string' ? data.registration_number.trim() : '';
    const fullName = typeof data.full_name === 'string' ? data.full_name.trim() : '';
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = typeof data.password === 'string' ? data.password : '';
    const phone = typeof data.phone === 'string' ? validPhone(data.phone) : null;
    const errors: Record<string, string> = {};

    if (!username) errors.username = 'This field is required.';
    else if (!/^[A-Za-z0-9_.-]{3,50}$/.test(username)) {
      errors.username = 'Use 3-50 letters, numbers, dots, underscores or hyphens.';
    }
    if (!registrationNumber) errors.registration_number = 'This field is required.';
    else if (!/^[A-Za-z0-9 -]{3,50}$/.test(registrationNumber)) {
      errors.registration_number = 'Enter a valid registration number.';
    }
    if (!fullName) errors.full_name = 'This field is required.';
    else if (fullName.length < 3 || fullName.length > 150) errors.full_name = 'Enter your full name.';
    if (!email) errors.email = 'This field is required.';
    else if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!password) errors.password = 'This field is required.';
    else if (password.length < 8) errors.password = 'Password must contain at least 8 characters.';
    if (data.phone !== undefined && (typeof data.phone !== 'string' || phone === null)) {
      errors.phone = 'Enter a valid Kenyan Safaricom number.';
    }
    if (Object.keys(errors).length > 0) {
      throw new CafeApiError('Validation failed.', 422, errors);
    }

    const checkConnection = await store.getConnection();
    let accountExists = false;
    try {
      const [existing] = await checkConnection.query<RowDataPacket[]>(
        `SELECT id FROM ${table}
         WHERE username = ? OR registration_number = ? OR email = ? LIMIT 1`,
        [username, registrationNumber, email],
      );
      accountExists = existing.length > 0;
    } finally {
      checkConnection.release();
    }
    if (accountExists) {
      throw new CafeApiError('The username, registration number or email is already registered.', 409);
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const connection = await store.getConnection();
    let studentId: number;
    try {
      const [result] = await connection.query(
        `INSERT INTO ${table}
         (role_id, username, registration_number, full_name, email, phone, password_hash)
         VALUES (2, ?, ?, ?, ?, ?, ?)`,
        [username, registrationNumber, fullName, email, phone, passwordHash],
      );
      studentId = Number((result as { insertId: number }).insertId);
    } finally {
      connection.release();
    }

    const authenticatedSession = sessions.login(request, response, studentId);
    success(response, {
      id: studentId,
      full_name: fullName,
      username,
      registration_number: registrationNumber,
      email,
      phone,
      avatar_url: null,
      csrf_token: authenticatedSession.csrfToken,
    }, 'Student registered successfully.', 201);
  });

  const login = asyncRoute(async (request, response) => {
    const data = bodyObject(request);
    const session = sessions.ensure(request, response);
    if (!verifyCsrf(sessions, request, response, session, data.csrf_token)) return;

    const identifierValue = data.identifier ?? data.username;
    const identifier = typeof identifierValue === 'string' ? identifierValue.trim() : '';
    const password = typeof data.password === 'string' ? data.password : '';
    const errors: Record<string, string> = {};
    if (!identifier) errors.identifier = 'Enter a username, email address or registration number.';
    if (!password) errors.password = 'Enter your password.';
    if (Object.keys(errors).length > 0) throw new CafeApiError('Validation failed.', 422, errors);

    const connection = await store.getConnection();
    let student: StudentRow | undefined;
    try {
      const [rows] = await connection.query<StudentRow[]>(
        `SELECT s.*, r.name AS role_name FROM ${table} s
         JOIN ${store.unicafeTable('roles')} r ON r.id = s.role_id
         WHERE (s.username = ? OR s.email = ? OR s.registration_number = ?)
         AND s.role_id = 2 LIMIT 1`,
        [identifier, identifier.toLowerCase(), identifier],
      );
      student = rows[0];
    } finally {
      connection.release();
    }

    if (!student || !(await verifyCafePassword(password, student.password_hash))) {
      throw new CafeApiError('Incorrect username, email, registration number or password.', 401);
    }

    const authenticatedSession = sessions.login(request, response, Number(student.id));
    const { password_hash: _passwordHash, ...account } = student;
    success(response, {
      ...account,
      avatar_url: normalizeCafeUploadUrl(account.avatar_url),
      csrf_token: authenticatedSession.csrfToken,
    }, 'Signed in successfully.');
  });

  const logout = asyncRoute(async (request, response) => {
    const session = requireStudent(sessions, request, response);
    if (!session) return;
    const data = bodyObject(request);
    if (!verifyCsrf(sessions, request, response, session.session, data.csrf_token)) return;
    sessions.logout(request, response);
    success(response, null, 'Signed out successfully.');
  });

  const profile = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const profileConnection = await store.getConnection();
    try {
      const [rows] = await profileConnection.query<RowDataPacket[]>(
        `SELECT id, username, registration_number, full_name, email, phone, avatar_url, created_at
         FROM ${table} WHERE id = ? AND role_id = 2`,
        [student.id],
      );
      const account = rows[0];
      if (!account) throw new CafeApiError('Student not found.', 404);
      success(response, {
        ...account,
        avatar_url: normalizeCafeUploadUrl(account.avatar_url),
        csrf_token: student.session.csrfToken,
      });
    } finally {
      profileConnection.release();
    }
  });

  const updateProfile = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const data = bodyObject(request);
    if (!verifyCsrf(sessions, request, response, student.session, data.csrf_token)) return;

    const updates: string[] = [];
    const values: (string | null | number)[] = [];
    if (Object.hasOwn(data, 'full_name')) {
      const fullName = typeof data.full_name === 'string' ? data.full_name.trim() : '';
      if (fullName.length < 3 || fullName.length > 150) throw new CafeApiError('Enter a valid full name.', 422);
      updates.push('full_name = ?');
      values.push(fullName);
    }
    if (Object.hasOwn(data, 'email')) {
      const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
      if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new CafeApiError('Enter a valid email address.', 422);
      }
      updates.push('email = ?');
      values.push(email);
    }
    if (Object.hasOwn(data, 'phone')) {
      const phoneValue = typeof data.phone === 'string' ? data.phone.trim() : '';
      const phone = phoneValue === '' ? null : validPhone(phoneValue);
      if (phoneValue !== '' && phone === null) {
        throw new CafeApiError('Enter a valid Kenyan phone number.', 422);
      }
      updates.push('phone = ?');
      values.push(phone);
    }
    if (data.current_password !== undefined || data.new_password !== undefined) {
      const currentPassword = typeof data.current_password === 'string' ? data.current_password : '';
      const newPassword = typeof data.new_password === 'string' ? data.new_password : '';
      if (!currentPassword || newPassword.length < 8) {
        throw new CafeApiError(
          'Enter your current password and a new password with at least 8 characters.',
          422,
        );
      }
      const connection = await store.getConnection();
      let passwordHash: string | undefined;
      try {
        const [rows] = await connection.query<StudentRow[]>(
          `SELECT password_hash FROM ${table} WHERE id = ? AND role_id = 2`,
          [student.id],
        );
        passwordHash = rows[0]?.password_hash;
      } finally {
        connection.release();
      }
      if (!passwordHash || !(await verifyCafePassword(currentPassword, passwordHash))) {
        throw new CafeApiError('The current password is incorrect.', 403);
      }
      updates.push('password_hash = ?');
      values.push(await bcrypt.hash(newPassword, 12));
    }
    if (updates.length === 0) throw new CafeApiError('No profile changes supplied.', 422);

    const connection = await store.getConnection();
    try {
      await connection.query(
        `UPDATE ${table} SET ${updates.join(', ')} WHERE id = ? AND role_id = 2`,
        [...values, student.id],
      );
    } finally {
      connection.release();
    }
    const profileConnection = await store.getConnection();
    try {
      const [rows] = await profileConnection.query<RowDataPacket[]>(
        `SELECT id, username, registration_number, full_name, email, phone, avatar_url, created_at
         FROM ${table} WHERE id = ? AND role_id = 2`,
        [student.id],
      );
      const account = rows[0];
      if (!account) throw new CafeApiError('Student not found.', 404);
      success(response, {
        ...account,
        avatar_url: normalizeCafeUploadUrl(account.avatar_url),
        csrf_token: student.session.csrfToken,
      });
    } finally {
      profileConnection.release();
    }
  });

  const uploadAvatar = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    if (!verifyCsrf(sessions, request, response, student.session)) return;
    if (!Buffer.isBuffer(request.body) || request.body.length === 0) {
      throw new CafeApiError('Choose an image to upload.', 422);
    }
    if (request.body.length > 5 * 1024 * 1024) {
      throw new CafeApiError('Profile images must be 5 MB or smaller.', 413);
    }
    const contentType = (request.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const imageType = normalizedImageType(request.body);
    if (!imageType || contentType !== imageType.mime) {
      throw new CafeApiError('Upload a valid JPEG, PNG, or WebP image.', 422);
    }

    const avatarDirectory = path.join(uploadsDirectory, 'avatars');
    await mkdir(avatarDirectory, { recursive: true });
    const filename = `${crypto.randomBytes(16).toString('hex')}${imageType.extension}`;
    const filePath = path.join(avatarDirectory, filename);
    await writeFile(filePath, request.body, { flag: 'wx' });
    const avatarUrl = `/uploads/avatars/${filename}`;
    const connection = await store.getConnection();
    try {
      const [result] = await connection.query(
        `UPDATE ${table} SET avatar_url = ? WHERE id = ? AND role_id = 2`,
        [avatarUrl, student.id],
      );
      if ((result as { affectedRows: number }).affectedRows !== 1) {
        throw new CafeApiError('Student account not found.', 404);
      }
    } catch (error) {
      await unlink(filePath).catch((cleanupError: unknown) => {
        console.error('Unable to remove an orphaned student avatar:', cleanupError);
      });
      throw error;
    } finally {
      connection.release();
    }
    success(response, { avatar_url: avatarUrl }, 'Profile photo updated.');
  });

  const recoverUsername = asyncRoute(async (request, response) => {
    const data = bodyObject(request);
    const session = sessions.ensure(request, response);
    if (!verifyCsrf(sessions, request, response, session, data.csrf_token)) return;
    const { registrationNumber, email } = recoveryIdentity(data);
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT username FROM ${table}
         WHERE role_id = 2 AND registration_number = ? AND email = ? LIMIT 1`,
        [registrationNumber, email],
      );
      if (!rows[0]) throw new CafeApiError('No student account matched those details.', 404);
      success(response, { username: String(rows[0].username) }, 'Username recovered.');
    } finally {
      connection.release();
    }
  });

  const resetPassword = asyncRoute(async (request, response) => {
    const data = bodyObject(request);
    const session = sessions.ensure(request, response);
    if (!verifyCsrf(sessions, request, response, session, data.csrf_token)) return;
    const { registrationNumber, email } = recoveryIdentity(data);

    if (data.verification_code === undefined && data.new_password === undefined) {
      const environment = process.env.NODE_ENV === 'production'
        ? 'production'
        : (process.env.APP_ENV ?? process.env.NODE_ENV ?? 'development').toLowerCase();
      if (!['development', 'dev', 'local'].includes(environment)) {
        throw new CafeApiError(
          'Password reset code delivery is not configured. Please contact the cafeteria administrator.',
          503,
        );
      }
      const connection = await store.getConnection();
      let studentId: number | undefined;
      try {
        const [rows] = await connection.query<RowDataPacket[]>(
          `SELECT id FROM ${table}
           WHERE role_id = 2 AND registration_number = ? AND email = ? LIMIT 1`,
          [registrationNumber, email],
        );
        if (rows[0]) studentId = Number(rows[0].id);
      } finally {
        connection.release();
      }
      if (!studentId) throw new CafeApiError('No student account matched those details.', 404);
      const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
      session.passwordReset = {
        studentId,
        registrationNumber,
        email,
        codeHash: crypto.createHash('sha256').update(code).digest('hex'),
        expiresAt: Date.now() + 10 * 60 * 1000,
        attempts: 0,
      };
      success(
        response,
        { verification_code: code, expires_in: 600 },
        'Verification code generated. Use it within 10 minutes.',
      );
      return;
    }

    const code = typeof data.verification_code === 'string' ? data.verification_code.trim() : '';
    const newPassword = typeof data.new_password === 'string' ? data.new_password : '';
    if (!/^\d{6}$/.test(code) || newPassword.length < 8) {
      throw new CafeApiError('Enter the 6-digit verification code and a password with at least 8 characters.', 422);
    }
    const reset = session.passwordReset;
    if (
      !reset
      || reset.registrationNumber !== registrationNumber
      || reset.email !== email
    ) {
      throw new CafeApiError('Request a new password reset code and try again.', 410);
    }
    if (reset.expiresAt < Date.now()) {
      delete session.passwordReset;
      throw new CafeApiError('The verification code expired. Request a new code.', 410);
    }
    reset.attempts += 1;
    if (reset.attempts > 5) {
      delete session.passwordReset;
      throw new CafeApiError('Too many incorrect attempts. Request a new code.', 429);
    }
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(reset.codeHash), Buffer.from(codeHash))) {
      if (reset.attempts >= 5) {
        delete session.passwordReset;
        throw new CafeApiError('Too many incorrect attempts. Request a new code.', 429);
      }
      throw new CafeApiError('The verification code is incorrect.', 422);
    }

    const connection = await store.getConnection();
    try {
      const [result] = await connection.query(
        `UPDATE ${table} SET password_hash = ?
         WHERE id = ? AND role_id = 2 AND registration_number = ? AND email = ?`,
        [await bcrypt.hash(newPassword, 12), reset.studentId, registrationNumber, email],
      );
      if ((result as { affectedRows: number }).affectedRows !== 1) {
        delete session.passwordReset;
        throw new CafeApiError('No student account matched those details.', 404);
      }
    } finally {
      connection.release();
    }
    delete session.passwordReset;
    success(response, null, 'Password reset successfully. You can now sign in.');
  });

  return {
    csrf,
    register,
    login,
    logout,
    profile,
    updateProfile,
    uploadAvatar,
    recoverUsername,
    resetPassword,
  };
}
