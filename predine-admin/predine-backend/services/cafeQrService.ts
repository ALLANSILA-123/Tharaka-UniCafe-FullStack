import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import QRCode from 'qrcode';
import type sodiumModule from 'libsodium-wrappers';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { CafeStore } from './cafeApiSupport';

const sodium = createRequire(import.meta.url)('libsodium-wrappers') as typeof sodiumModule;

export function createCafeQrImage(token: string): Promise<string> {
  return QRCode.toDataURL(token, { errorCorrectionLevel: 'M', margin: 2, width: 280 });
}

interface TicketRow extends RowDataPacket {
  id: number;
  status: string;
  token_ciphertext: string | null;
  token_nonce: string | null;
  expires_at: Date | string;
}

function ticketKey(): Buffer {
  const configured = process.env.QR_TOKEN_KEY || process.env.APP_KEY;
  if (!configured && process.env.NODE_ENV === 'production') {
    throw new Error('QR_TOKEN_KEY or APP_KEY must be configured in production.');
  }
  return crypto.createHash('sha256').update(configured || 'change-this-qr-key').digest();
}

export async function decryptCafeTicket(ciphertext: string, nonce: string): Promise<string> {
  await sodium.ready;
  const encrypted = Buffer.from(ciphertext, 'base64');
  const nonceBytes = Buffer.from(nonce, 'base64');
  if (
    encrypted.length <= sodium.crypto_secretbox_MACBYTES
    || nonceBytes.length !== sodium.crypto_secretbox_NONCEBYTES
  ) {
    throw new Error('Stored QR ticket encryption data is invalid.');
  }
  const plain = sodium.crypto_secretbox_open_easy(encrypted, nonceBytes, ticketKey());
  if (!plain) throw new Error('QR ticket could not be decrypted.');
  return Buffer.from(plain).toString('utf8');
}

export async function createCafeTicket(
  store: CafeStore,
  connection: PoolConnection,
  orderId: number,
  studentId: number,
): Promise<{ ticketId: number; token: string; expiresAt: Date | string }> {
  await sodium.ready;
  const [existingRows] = await connection.query<TicketRow[]>(
    `SELECT id, status, token_ciphertext, token_nonce, expires_at
     FROM ${store.unicafeTable('qr_tickets')} WHERE order_id = ? FOR UPDATE`,
    [orderId],
  );
  const existing = existingRows[0];
  if (existing) {
    if (
      existing.status !== 'active'
      || !existing.token_ciphertext
      || !existing.token_nonce
    ) {
      throw new Error('A non-active QR ticket already exists for this order.');
    }
    return {
      ticketId: Number(existing.id),
      token: await decryptCafeTicket(existing.token_ciphertext, existing.token_nonce),
      expiresAt: existing.expires_at,
    };
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const nonce = crypto.randomBytes(sodium.crypto_secretbox_NONCEBYTES);
  const ciphertext = sodium.crypto_secretbox_easy(Buffer.from(token), nonce, ticketKey());
  const [expiryRows] = await connection.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 12 HOUR), '%Y-%m-%d %H:%i:%s') AS expires_at`,
  );
  const expiresAt = String(expiryRows[0]?.expires_at);
  const [result] = await connection.query(
    `INSERT INTO ${store.unicafeTable('qr_tickets')}
     (order_id, student_id, token_hash, token_ciphertext, token_nonce, expires_at, status)
     VALUES (?, ?, ?, ?, ?, ?, 'active')`,
    [
      orderId,
      studentId,
      tokenHash,
      Buffer.from(ciphertext).toString('base64'),
      Buffer.from(nonce).toString('base64'),
      expiresAt,
    ],
  );
  const ticketId = Number((result as { insertId: number }).insertId);
  return { ticketId, token, expiresAt };
}
