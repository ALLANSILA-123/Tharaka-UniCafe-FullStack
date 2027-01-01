import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  getMySqlConfig,
  getCorsOrigins,
  getPort,
  getSystemAdministratorEmail,
  getStorePath,
  getTrustProxyHops,
  isAllowedRequestOrigin,
  isPublicRegistrationEnabled,
} from '../config/config';

const originalEnvironment = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnvironment)) delete process.env[key];
  }
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value !== undefined) process.env[key] = value;
  }
});

test('production requires dedicated MySQL credentials', () => {
  process.env.NODE_ENV = 'production';
  delete process.env.MYSQL_HOST;
  delete process.env.MYSQL_USER;
  delete process.env.MYSQL_PASSWORD;
  delete process.env.MYSQL_DATABASE;
  assert.throws(() => getMySqlConfig(), /Missing required production database settings/);

  process.env.MYSQL_HOST = 'db.example.test';
  process.env.MYSQL_USER = 'root';
  process.env.MYSQL_PASSWORD = 'a-secret';
  process.env.MYSQL_DATABASE = 'predine';
  process.env.MYSQL_SSL = 'true';
  assert.throws(() => getMySqlConfig(), /dedicated MySQL user/);
});

test('production public registration is disabled unless explicitly enabled', () => {
  process.env.NODE_ENV = 'production';
  delete process.env.ALLOW_PUBLIC_REGISTRATION;
  assert.equal(isPublicRegistrationEnabled(), false);
  process.env.ALLOW_PUBLIC_REGISTRATION = 'true';
  assert.equal(isPublicRegistrationEnabled(), true);
});

test('system administrator bootstrap email is normalized and validated', () => {
  process.env.SYSTEM_ADMIN_EMAIL = ' Owner@Example.Test ';
  assert.equal(getSystemAdministratorEmail(), 'owner@example.test');
  process.env.SYSTEM_ADMIN_EMAIL = 'not-an-email';
  assert.throws(() => getSystemAdministratorEmail(), /SYSTEM_ADMIN_EMAIL must be a valid email address/);
  delete process.env.SYSTEM_ADMIN_EMAIL;
  assert.equal(getSystemAdministratorEmail(), undefined);
});

test('production does not import the implicit local JSON data file', () => {
  process.env.NODE_ENV = 'production';
  delete process.env.PREDINE_LEGACY_DATA_FILE;
  delete process.env.PREDINE_DATA_FILE;
  assert.equal(getStorePath(), undefined);
});

test('server port and trusted proxy hops reject invalid values', () => {
  process.env.PORT = '70000';
  assert.throws(() => getPort(3000), /valid TCP port/);
  process.env.TRUST_PROXY_HOPS = '-1';
  assert.throws(() => getTrustProxyHops(), /integer between 0 and 10/);
});

test('CORS origins are trimmed and split from the environment variable', () => {
  process.env.CORS_ORIGIN = 'http://localhost:3000, http://172.32.186.14:3000,';
  assert.deepEqual(
    [...getCorsOrigins()],
    ['http://localhost:3000', 'http://172.32.186.14:3000'],
  );
});

test('same-origin and configured frontend requests pass API origin checks', () => {
  const allowed = new Set(['https://cafe.example']);
  assert.equal(isAllowedRequestOrigin('https://admin.example', 'https://admin.example', allowed), true);
  assert.equal(isAllowedRequestOrigin('https://cafe.example', 'https://admin.example', allowed), true);
  assert.equal(isAllowedRequestOrigin('https://attacker.example', 'https://admin.example', allowed), false);
});
