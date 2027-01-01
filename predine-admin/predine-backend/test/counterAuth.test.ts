import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createCounterAuth } from '../middleware/counterAuth';
import type { Store } from '../models/store';

function mockResponse() {
  const state: {
    statusCode: number;
    body: unknown;
    headers: Record<string, string | string[]>;
  } = { statusCode: 200, body: undefined, headers: {} };
  const response = {
    locals: {},
    status(code: number) {
      state.statusCode = code;
      return response;
    },
    json(body: unknown) {
      state.body = body;
      return response;
    },
    setHeader(name: string, value: string | string[]) {
      state.headers[name] = value;
      return response;
    },
    end() {
      return response;
    },
  } as unknown as Response;
  return { response, state };
}

test('counter PIN grants a separate session that logout invalidates', () => {
  const previousPin = process.env.COUNTER_PIN;
  const previousStaffUsername = process.env.COUNTER_STAFF_USERNAME;
  process.env.COUNTER_PIN = '1234';
  process.env.COUNTER_STAFF_USERNAME = 'counter-staff';
  try {
    const counterAuth = createCounterAuth({
      getOperatorForSession: () => undefined,
    } as unknown as Store);
    const next = () => assert.fail('Counter auth handler should finish the response.');

    const rejected = mockResponse();
    counterAuth.authenticate(
      { body: { pin: '1235' }, headers: {} } as Request,
      rejected.response,
      next,
    );
    assert.equal(rejected.state.statusCode, 401);
    assert.equal(rejected.state.headers['Set-Cookie'], undefined);

    const authenticated = mockResponse();
    counterAuth.authenticate(
      { body: { pin: '1234' }, headers: {} } as Request,
      authenticated.response,
      next,
    );
    assert.equal(authenticated.state.statusCode, 200);
    const sessionCookie = String(authenticated.state.headers['Set-Cookie']).split(';')[0];
    assert.match(String(authenticated.state.headers['Set-Cookie']), /HttpOnly/);
    assert.match(String(authenticated.state.headers['Set-Cookie']), /Path=\/api/);

    const checked = mockResponse();
    counterAuth.checkSession(
      { headers: { cookie: sessionCookie } } as Request,
      checked.response,
      next,
    );
    assert.equal(checked.state.statusCode, 200);

    const counterIdentity = mockResponse();
    let nextCalled = false;
    counterAuth.requireOperatorOrCounter(
      { headers: { cookie: sessionCookie } } as Request,
      counterIdentity.response,
      () => { nextCalled = true; },
    );
    assert.equal(nextCalled, true);
    assert.equal(counterIdentity.response.locals.counterStaffUsername, 'counter-staff');

    counterAuth.logout(
      { headers: { cookie: sessionCookie } } as Request,
      mockResponse().response,
      next,
    );
    const expired = mockResponse();
    counterAuth.checkSession(
      { headers: { cookie: sessionCookie } } as Request,
      expired.response,
      next,
    );
    assert.equal(expired.state.statusCode, 401);
  } finally {
    if (previousPin === undefined) delete process.env.COUNTER_PIN;
    else process.env.COUNTER_PIN = previousPin;
    if (previousStaffUsername === undefined) delete process.env.COUNTER_STAFF_USERNAME;
    else process.env.COUNTER_STAFF_USERNAME = previousStaffUsername;
  }
});

test('counter rejects malformed PINs and reports missing server configuration', () => {
  const previousPin = process.env.COUNTER_PIN;
  process.env.COUNTER_PIN = '1234';
  try {
    const counterAuth = createCounterAuth({} as Store);
    const next = () => assert.fail('Counter auth handler should finish the response.');
    const malformed = mockResponse();
    counterAuth.authenticate(
      { body: { pin: '12x4' }, headers: {} } as Request,
      malformed.response,
      next,
    );
    assert.equal(malformed.state.statusCode, 400);

    delete process.env.COUNTER_PIN;
    const unconfigured = mockResponse();
    counterAuth.authenticate(
      { body: { pin: '1234' }, headers: {} } as Request,
      unconfigured.response,
      next,
    );
    assert.equal(unconfigured.state.statusCode, 503);
  } finally {
    if (previousPin === undefined) delete process.env.COUNTER_PIN;
    else process.env.COUNTER_PIN = previousPin;
  }
});

test('counter PIN identity takes precedence over a simultaneous admin session', () => {
  const previousPin = process.env.COUNTER_PIN;
  const previousStaffUsername = process.env.COUNTER_STAFF_USERNAME;
  process.env.COUNTER_PIN = '1234';
  process.env.COUNTER_STAFF_USERNAME = 'counter-staff';
  try {
    const counterAuth = createCounterAuth({
      getOperatorForSession: () => ({ email: 'admin@example.test' }),
    } as unknown as Store);
    const authenticated = mockResponse();
    counterAuth.authenticate(
      { body: { pin: '1234' }, headers: {} } as Request,
      authenticated.response,
      () => assert.fail('Counter auth handler should finish the response.'),
    );
    const counterCookie = String(authenticated.state.headers['Set-Cookie']).split(';')[0];

    const counterRequest = {
      headers: { cookie: `predine_session=admin-session; ${counterCookie}` },
    } as Request;
    const counterIdentity = mockResponse();
    counterAuth.requireOperatorOrCounter(counterRequest, counterIdentity.response, () => undefined);
    assert.equal(counterIdentity.response.locals.counterStaffUsername, 'counter-staff');
    assert.equal(counterIdentity.response.locals.operator, undefined);

    const adminIdentity = mockResponse();
    counterAuth.requireOperatorOrCounter(
      { headers: { cookie: 'predine_session=admin-session' } } as Request,
      adminIdentity.response,
      () => undefined,
    );
    assert.equal(adminIdentity.response.locals.operator?.email, 'admin@example.test');
  } finally {
    if (previousPin === undefined) delete process.env.COUNTER_PIN;
    else process.env.COUNTER_PIN = previousPin;
    if (previousStaffUsername === undefined) delete process.env.COUNTER_STAFF_USERNAME;
    else process.env.COUNTER_STAFF_USERNAME = previousStaffUsername;
  }
});
