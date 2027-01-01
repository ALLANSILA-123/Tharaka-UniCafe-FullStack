import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import type { Request, Response } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { createCafeContentController } from '../controllers/cafeContentController';
import { createCafePaymentController } from '../controllers/cafePaymentController';
import { verifyCafePassword } from '../controllers/cafeStudentController';
import { CafeSessions } from '../middleware/cafeSession';
import { createCafeQrImage, createCafeTicket, decryptCafeTicket } from '../services/cafeQrService';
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

test('student meal availability includes portions reserved by unpaid orders', async () => {
  let mealQuery = '';
  let responseBody: unknown;
  const connection = {
    async query(sql: string) {
      mealQuery = sql;
      return [[{ id: 3, stock: 12, image_url: null }], []];
    },
    release() {},
  };
  const store = {
    getConnection: async () => connection,
    unicafeTable: (table: string) => `\`unicafe\`.\`${table}\``,
  } as unknown as CafeStore;

  await new Promise<void>((resolve, reject) => {
    const response = {
      status() {
        return this;
      },
      json(body: unknown) {
        responseBody = body;
        resolve();
        return this;
      },
    } as unknown as Response;
    createCafeContentController(store, new CafeSessions()).meals(
      { query: {}, params: {} } as Request,
      response,
      reject,
    );
  });

  assert.match(mealQuery, /m\.stock \+ COALESCE/);
  assert.match(mealQuery, /o\.status IN \('pending_payment', 'payment_failed'\)/);
  assert.equal((responseBody as { data: Array<{ stock: number }> }).data[0].stock, 12);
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

test('pickup ticket QR images are generated locally as PNG data URLs', async () => {
  const image = await createCafeQrImage('paid-ticket-token');
  assert.match(image, /^data:image\/png;base64,/);
});

test('student pickup ticket list includes the current order status', async () => {
  let ticketQuery = '';
  let responseBody: unknown;
  const connection = {
    async query(sql: string) {
      ticketQuery = sql;
      return [[{
        id: 17,
        order_id: 12,
        order_reference: 'UC-TEST-12',
        order_status: 'awaiting_collection',
        status: 'active',
        expires_at: '2027-01-02 08:00:00',
        served_at: null,
      }], []];
    },
    release() {},
  } as unknown as PoolConnection;
  const store = {
    getConnection: async () => connection,
    unicafeTable: (table: string) => `\`unicafe\`.\`${table}\``,
  } as CafeStore;
  const sessions = new CafeSessions();
  const headers: Record<string, string> = {};
  const loginResponse = {
    setHeader(name: string, value: string) {
      headers[name] = value;
      return this;
    },
  } as unknown as Response;
  sessions.login({ headers: {} } as Request, loginResponse, 8);

  await new Promise<void>((resolve, reject) => {
    const response = {
      status() {
        return this;
      },
      json(body: unknown) {
        responseBody = body;
        resolve();
        return this;
      },
    } as unknown as Response;
    createCafePaymentController(store, sessions).tickets(
      { headers: { cookie: headers['Set-Cookie'].split(';')[0] } } as unknown as Request,
      response,
      reject,
    );
  });

  assert.match(ticketQuery, /o\.status AS order_status/);
  assert.equal(
    (responseBody as { data: Array<{ order_status: string }> }).data[0].order_status,
    'awaiting_collection',
  );
});

test('paid pickup ticket endpoint returns its order ID and matching QR image', async () => {
  const previousKey = process.env.QR_TOKEN_KEY;
  process.env.QR_TOKEN_KEY = 'test-qr-token-key';
  let ticketRow: Record<string, unknown> | undefined;
  let ciphertext = '';
  let nonce = '';
  const connection = {
    async query(sql: string, values: unknown[] = []) {
      if (sql.includes('SELECT id, status, token_ciphertext')) return [[], []];
      if (sql.includes('DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 12 HOUR)')) {
        return [[{ expires_at: '2026-03-05 12:00:00' }], []];
      }
      if (sql.includes('INSERT INTO')) {
        ciphertext = String(values[3]);
        nonce = String(values[4]);
        return [{ insertId: 17 }, []];
      }
      if (sql.includes('SELECT qt.order_id')) return [[ticketRow], []];
      return [[], []];
    },
    release() {},
  } as unknown as PoolConnection;
  const store = {
    getConnection: async () => connection,
    unicafeTable: (table: string) => `\`unicafe\`.\`${table}\``,
  } as CafeStore;

  try {
    const sessions = new CafeSessions();
    const createdTicket = await createCafeTicket(store, connection, 12, 8);
    ticketRow = {
      order_id: 12,
      token_ciphertext: ciphertext,
      token_nonce: nonce,
      status: 'active',
      expires_at: '2027-01-02 08:00:00',
      order_reference: 'UC-TEST-12',
      order_status: 'pending_collection',
      payment_status: 'successful',
      is_expired: 0,
    };
    const sessionHeaders: Record<string, string> = {};
    const loginResponse = {
      setHeader(name: string, value: string) {
        sessionHeaders[name] = value;
        return this;
      },
    } as unknown as Response;
    sessions.login({ headers: {} } as Request, loginResponse, 8);
    const cookie = sessionHeaders['Set-Cookie'].split(';')[0];
    let responseStatus = 0;
    let responseBody: unknown;
    await new Promise<void>((resolve, reject) => {
      const response = {
        status(statusCode: number) {
          responseStatus = statusCode;
          return this;
        },
        json(body: unknown) {
          responseBody = body;
          resolve();
          return this;
        },
      } as unknown as Response;
      createCafePaymentController(store, sessions).ticket(
        { headers: { cookie }, params: { orderId: '12' } } as unknown as Request,
        response,
        reject,
      );
    });

    assert.equal(responseStatus, 200);
    const data = (responseBody as {
      data: { order_id: number; order_reference: string; token: string; qr_image: string };
    }).data;
    assert.equal(data.order_id, 12);
    assert.equal(data.order_reference, 'UC-TEST-12');
    assert.equal(data.token, createdTicket.token);
    assert.match(data.qr_image, /^data:image\/png;base64,/);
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
