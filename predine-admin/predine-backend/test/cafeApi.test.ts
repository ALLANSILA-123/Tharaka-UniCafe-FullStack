import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import type { Request, Response } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { verifyCafePassword } from '../controllers/cafeStudentController';
import { CafeSessions } from '../middleware/cafeSession';
import { createCafeTicket, decryptCafeTicket } from '../services/cafeQrService';
import { normalizeCafeUploadUrl } from '../services/cafeAssetUrl';
import type { CafeStore } from '../services/cafeApiSupport';

test('student authentication accepts PHP bcrypt $2y$ hashes', async () => {
  const bcrypt = await import('bcryptjs');
  const hash = await bcrypt.default.hash('student-password', 4);
  assert.match(hash, /^\$2[aby]\$/);
  assert.equal(await verifyCafePassword('student-password', hash.replace(/^\$2[ab]\$/, '$2y$')), true);
  assert.equal(await verifyCafePassword('wrong-password', hash.replace(/^\$2[ab]\$/, '$2y$')), false);
});

test('Cafe sessions use HttpOnly cookies and verify the session CSRF token', () => {
  const sessions = new CafeSessions();
  const headers: Record<string, string> = {};
  let responseStatus = 0;
  let responseBody: unknown;
  const response = {
    setHeader(name: string, value: string) {
      headers[name] = value;
      return this;
    },
    status(statusCode: number) {
      responseStatus = statusCode;
      return this;
    },
    json(body: unknown) {
      responseBody = body;
      return this;
    },
  } as unknown as Response;
  const request = { headers: {} } as Request;
  const session = sessions.ensure(request, response);
  assert.match(headers['Set-Cookie'], /HttpOnly/);

  const token = headers['Set-Cookie'].match(/unicafe\.sid=([a-f0-9]{64})/)?.[1];
  assert.ok(token);
  request.headers.cookie = `unicafe.sid=${token}`;
  assert.equal(sessions.get(request), session);
  assert.equal(sessions.verifyCsrf(request, response, session, session.csrfToken), true);
  assert.equal(sessions.verifyCsrf(request, response, session, 'invalid'), false);
  assert.equal(responseStatus, 419);
  assert.deepEqual(responseBody, { success: false, message: 'Invalid CSRF token.' });
});

test('paid orders receive an encrypted, unique 12-hour QR token', async () => {
  const previousKey = process.env.QR_TOKEN_KEY;
  process.env.QR_TOKEN_KEY = 'test-qr-token-key';
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  const connection = {
    async query(sql: string, values: unknown[] = []) {
      queries.push({ sql, values });
      if (sql.includes('DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 12 HOUR)')) {
        return [[{ expires_at: '2026-03-05 12:00:00' }], []];
      }
      if (sql.includes('INSERT INTO')) return [{ insertId: 17 }, []];
      return [[], []];
    },
  } as unknown as PoolConnection;
  const store = {
    unicafeTable: (table: string) => `\`unicafe\`.\`${table}\``,
  } as CafeStore;

  try {
    const ticket = await createCafeTicket(store, connection, 4, 8);
    const insert = queries.find(({ sql }) => sql.includes('INSERT INTO `unicafe`.`qr_tickets`'));
    assert.ok(insert);
    assert.equal(insert.values[2], crypto.createHash('sha256').update(ticket.token).digest('hex'));
    assert.equal(
      await decryptCafeTicket(String(insert.values[3]), String(insert.values[4])),
      ticket.token,
    );
    assert.equal(ticket.ticketId, 17);
    assert.equal(ticket.expiresAt, '2026-03-05 12:00:00');
    assert.equal(ticket.token.length, 43);
  } finally {
    if (previousKey === undefined) delete process.env.QR_TOKEN_KEY;
    else process.env.QR_TOKEN_KEY = previousKey;
  }
});

test('legacy Cafe upload URLs map to the unified uploads route', () => {
  assert.equal(
    normalizeCafeUploadUrl('http://localhost/Cafe/backend%20cafe/uploads/avatar.jpg'),
    '/uploads/avatar.jpg',
  );
  assert.equal(
    normalizeCafeUploadUrl('https://cdn.example.test/uploads/photo.jpg'),
    'https://cdn.example.test/uploads/photo.jpg',
  );
});
