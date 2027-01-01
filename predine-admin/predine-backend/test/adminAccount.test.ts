import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createAdminAccountController } from '../controllers/adminAccountController';
import { requireSystemAdministrator } from '../middleware/auth';
import {
  ensureSystemAdministrator,
  verifyPassword,
  type Store,
  type StoredOperator,
} from '../models/store';

function account(
  name: string,
  email: string,
  role: StoredOperator['role'],
): StoredOperator {
  return {
    name,
    email,
    role,
    location: 'Main Cafeteria',
    institutionName: 'Tharaka University',
    isActive: true,
    passwordSalt: 'test-salt',
    passwordHash: 'test-hash',
  };
}

async function invoke(
  handler: (request: Request, response: Response, next: (error?: unknown) => void) => void,
  operator: StoredOperator,
  options: { body?: Record<string, unknown>; params?: Record<string, string> } = {},
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const state = { status: 200, body: undefined as unknown };
    const response = {
      locals: { operator },
      status(status: number) {
        state.status = status;
        return this;
      },
      json(body: unknown) {
        state.body = body;
        resolve(state);
        return this;
      },
    } as unknown as Response;
    handler(
      { body: options.body, params: options.params ?? {}, headers: {} } as unknown as Request,
      response,
      (error) => reject(error ?? new Error('Request did not return a response.')),
    );
  });
}

test('only a system administrator can reach account management', () => {
  const middleware = requireSystemAdministrator();
  const operator = account('Cafe Admin', 'admin@example.test', 'Diner Administrator');
  let nextCalled = false;
  let responseStatus = 0;
  const response = {
    locals: { operator },
    status(status: number) {
      responseStatus = status;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response;
  middleware({} as Request, response, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(responseStatus, 403);
});

test('upgrade bootstrap promotes the configured account or first active account', () => {
  const first = account('First', 'first@example.test', 'Diner Administrator');
  const configured = account('Configured', 'owner@example.test', 'Diner Administrator');
  assert.equal(ensureSystemAdministrator([first, configured], 'owner@example.test'), true);
  assert.equal(configured.role, 'System Administrator');
  assert.equal(first.role, 'Diner Administrator');

  const existing = [first, configured];
  assert.equal(ensureSystemAdministrator(existing), false);

  const accounts = [
    { ...account('Disabled', 'disabled@example.test', 'Diner Administrator'), isActive: false },
    account('First active', 'active@example.test', 'Diner Administrator'),
  ];
  assert.equal(ensureSystemAdministrator(accounts), true);
  assert.equal(accounts[1].role, 'System Administrator');
  assert.throws(
    () => ensureSystemAdministrator([first], 'missing@example.test'),
    /SYSTEM_ADMIN_EMAIL does not match an operator account/,
  );
});

test('system administrator can create, reset, deactivate, and list sanitized accounts', async () => {
  const owner = account('System Owner', 'owner@example.test', 'System Administrator');
  const staff = account('Diner Admin', 'staff@example.test', 'Diner Administrator');
  const deletedSessions: string[] = [];
  let saveCount = 0;
  const store = {
    data: { operators: [owner, staff], menuItems: [], orders: [], gateways: [] },
    async save() { saveCount += 1; },
    async deleteSessionsForEmail(email: string) { deletedSessions.push(email); },
  } as unknown as Store;
  const controller = createAdminAccountController(store);

  const list = await invoke(controller.list, owner);
  const listedAccounts = (list.body as { accounts: Array<Record<string, unknown>> }).accounts;
  assert.equal(list.status, 200);
  assert.equal(listedAccounts.length, 2);
  assert.equal('passwordHash' in listedAccounts[0], false);
  assert.equal('passwordSalt' in listedAccounts[0], false);

  const created = await invoke(controller.create, owner, {
    body: {
      name: 'New Administrator',
      email: 'new@example.test',
      institutionName: 'Tharaka University',
      password: 'Strong-temp-password-2027',
      role: 'System Administrator',
    },
  });
  const createdAccount = created.body as { email: string; role: string; isActive: boolean };
  assert.equal(created.status, 201);
  assert.equal(createdAccount.email, 'new@example.test');
  assert.equal(createdAccount.role, 'Diner Administrator');
  assert.equal(createdAccount.isActive, true);
  const newOperator = store.data.operators.find(
    (operator) => operator.email === 'new@example.test',
  );
  assert.ok(newOperator);
  assert.equal('passwordHash' in createdAccount, false);

  const reset = await invoke(controller.resetPassword, owner, {
    params: { email: 'new@example.test' },
    body: { password: 'Another-strong-temp-2027' },
  });
  assert.equal(reset.status, 200);
  assert.equal(await verifyPassword('Another-strong-temp-2027', newOperator), true);
  assert.deepEqual(deletedSessions, ['new@example.test']);

  const disabled = await invoke(controller.setStatus, owner, {
    params: { email: 'new@example.test' },
    body: { isActive: false },
  });
  assert.equal(disabled.status, 200);
  assert.equal(newOperator.isActive, false);
  assert.deepEqual(deletedSessions, ['new@example.test', 'new@example.test']);

  const protectedOwner = await invoke(controller.setStatus, owner, {
    params: { email: 'owner@example.test' },
    body: { isActive: false },
  });
  assert.equal(protectedOwner.status, 409);
  assert.equal(saveCount, 3);
});
