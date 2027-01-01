import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export function getPort(defaultPort: number): number {
  const value = Number(process.env.PORT || defaultPort);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error('PORT must be a valid TCP port.');
  }
  return value;
}

export function getCorsOrigins(): Set<string> {
  return new Set(
    (process.env.CORS_ORIGIN ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
}

export function isAllowedRequestOrigin(
  origin: string | undefined,
  requestOrigin: string,
  corsOrigins: ReadonlySet<string>,
): boolean {
  return !origin || origin === requestOrigin || corsOrigins.has(origin);
}

export const port = getPort(3001);

export function getTrustProxyHops(): number {
  const value = Number(process.env.TRUST_PROXY_HOPS || 0);
  if (!Number.isInteger(value) || value < 0 || value > 10) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 10.');
  }
  return value;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function isPublicRegistrationEnabled(): boolean {
  return !isProduction() || process.env.ALLOW_PUBLIC_REGISTRATION === 'true';
}

export function getSystemAdministratorEmail(): string | undefined {
  const email = process.env.SYSTEM_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) return undefined;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    throw new Error('SYSTEM_ADMIN_EMAIL must be a valid email address.');
  }
  return email;
}

export function getStorePath(): string | undefined {
  const configuredPath = process.env.PREDINE_LEGACY_DATA_FILE || process.env.PREDINE_DATA_FILE;
  if (configuredPath) return path.resolve(configuredPath);
  if (isProduction()) return undefined;
  return path.resolve(process.cwd(), 'data', 'store.json');
}

export function getMySqlConfig() {
  if (isProduction()) {
    const required = ['MYSQL_HOST', 'MYSQL_USER', 'MYSQL_PASSWORD', 'MYSQL_DATABASE'];
    const missing = required.filter((name) => !process.env[name]?.trim());
    if (missing.length > 0) {
      throw new Error(`Missing required production database settings: ${missing.join(', ')}`);
    }
    if (process.env.MYSQL_USER?.trim().toLowerCase() === 'root') {
      throw new Error('Production must use a dedicated MySQL user, not root.');
    }
    if (process.env.MYSQL_SSL !== 'true') {
      throw new Error('Production MySQL connections must use certificate-validated TLS (MYSQL_SSL=true).');
    }
  }

  const ssl = process.env.MYSQL_SSL === 'true'
    ? {
      rejectUnauthorized: true,
      ...(process.env.MYSQL_SSL_CA
        ? { ca: fs.readFileSync(path.resolve(process.env.MYSQL_SSL_CA), 'utf8') }
        : {}),
    }
    : undefined;

  const database = process.env.MYSQL_DATABASE || 'predine';
  if (!/^[a-zA-Z0-9_$]+$/.test(database)) {
    throw new Error('MYSQL_DATABASE may contain only letters, numbers, underscores, and dollar signs.');
  }

  const mysqlPort = Number(process.env.MYSQL_PORT || 3306);
  if (!Number.isInteger(mysqlPort) || mysqlPort < 1 || mysqlPort > 65535) {
    throw new Error('MYSQL_PORT must be a valid TCP port.');
  }
  const connectionLimit = Number(process.env.MYSQL_CONNECTION_LIMIT || 10);
  if (!Number.isInteger(connectionLimit) || connectionLimit < 1 || connectionLimit > 100) {
    throw new Error('MYSQL_CONNECTION_LIMIT must be an integer between 1 and 100.');
  }

  return {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: mysqlPort,
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database,
    ssl,
    connectionLimit,
  };
}

export function getUnicafeDatabaseName(): string {
  const database = process.env.UNICAFE_DATABASE || 'unicafe';
  if (!/^[a-zA-Z0-9_$]+$/.test(database)) {
    throw new Error('UNICAFE_DATABASE may contain only letters, numbers, underscores, and dollar signs.');
  }
  return database;
}

export function getUploadsDirectory(): string {
  return fileURLToPath(new URL('../uploads/', import.meta.url));
}

export function getUploadsPublicUrl(): string | undefined {
  const configuredUrl = process.env.UPLOADS_PUBLIC_URL?.trim();
  if (!configuredUrl) return undefined;
  const url = new URL(configuredUrl);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('UPLOADS_PUBLIC_URL must use HTTP or HTTPS.');
  }
  return url.origin;
}

export function getUnifiedStaticDirectories(): {
  cafeFrontend: string;
  predineDist: string;
  legacyCafeUploads: string;
} {
  const backendDirectory = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
  const projectRoot = path.resolve(backendDirectory, '..', '..');
  const resolveConfiguredPath = (name: string, defaultPath: string) => (
    path.resolve(projectRoot, process.env[name] || defaultPath)
  );
  return {
    cafeFrontend: resolveConfiguredPath(
      'CAFE_FRONTEND_DIR',
      path.resolve(projectRoot, '..', 'cafeteria-system', 'cafe frontend'),
    ),
    predineDist: resolveConfiguredPath(
      'PREDINE_FRONTEND_DIST',
      path.resolve(projectRoot, 'predine-admin', 'predine-frontend', 'dist'),
    ),
    legacyCafeUploads: resolveConfiguredPath(
      'LEGACY_CAFE_UPLOADS_DIR',
      path.resolve(projectRoot, '..', 'cafeteria-system', 'backend cafe', 'uploads'),
    ),
  };
}
