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
  process.env.COUNTER_PIN = '1234';
  try {
    const counterAuth = createCounterAuth({} as Store);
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

    const checked = mockResponse();
    counterAuth.checkSession(
      { headers: { cookie: sessionCookie } } as Request,
      checked.response,
      next,
    );
    assert.equal(checked.state.statusCode, 200);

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
  }
});
