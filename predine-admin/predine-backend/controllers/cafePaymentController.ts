import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import type { CafeSessions } from '../middleware/cafeSession';
import {
  asyncRoute,
  bodyObject,
  CafeApiError,
  requireStudent,
  success,
  verifyCsrf,
  type CafeStore,
} from '../services/cafeApiSupport';
import { createCafeTicket, createCafeQrImage, decryptCafeTicket } from '../services/cafeQrService';

interface OrderForPayment extends RowDataPacket {
  id: number;
  student_id: number;
  order_reference: string;
  status: string;
  total_amount: string | number;
}

interface PaymentRow extends RowDataPacket {
  id: number;
  order_id: number;
  student_id: number;
  status: string;
  checkout_request_id: string;
  merchant_request_id: string;
  mpesa_receipt_number: string | null;
  order_reference: string;
  order_status: string;
  total_amount?: string | number;
}

function paymentMode(): 'demo' | 'live' {
  const environment = (process.env.MPESA_ENV || 'sandbox').trim().toLowerCase();
  if (['demo', 'sandbox'].includes(environment)) return 'demo';
  const mode = (process.env.MPESA_MODE || 'auto').trim().toLowerCase();
  if (mode === 'demo') return 'demo';
  if (mode === 'live') return 'live';
  if (mode !== 'auto') throw new Error('MPESA_MODE must be set to auto, demo, or live.');
  const required = [
    'MPESA_CONSUMER_KEY',
    'MPESA_CONSUMER_SECRET',
    'MPESA_SHORTCODE',
    'MPESA_PASSKEY',
    'MPESA_CALLBACK_URL',
  ];
  return required.every((key) => process.env[key]?.trim()) ? 'live' : 'demo';
}

function normalizePhone(value: string): string | undefined {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('254')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return /^[71]\d{8}$/.test(digits) ? `254${digits}` : undefined;
}

async function requestMpesa<T extends Record<string, unknown>>(
  path: string,
  method: 'GET' | 'POST',
  body?: Record<string, unknown>,
  token?: string,
): Promise<T> {
  const isProduction = (process.env.MPESA_ENV || 'sandbox').toLowerCase() === 'production';
  const baseUrl = isProduction ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (method === 'GET') {
    const key = process.env.MPESA_CONSUMER_KEY?.trim();
    const secret = process.env.MPESA_CONSUMER_SECRET?.trim();
    if (!key || !secret) throw new Error('M-Pesa credentials are not configured.');
    headers.Authorization = `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`;
  }
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json() as Record<string, unknown>;
  if (!response.ok) {
    const message = result.errorMessage ?? result.ResponseDescription ?? 'M-Pesa request failed.';
    throw new Error(typeof message === 'string' ? message : 'M-Pesa request failed.');
  }
  return result as T;
}

async function initiateStkPush(
  phone: string,
  amount: number,
  reference: string,
): Promise<Record<string, unknown>> {
  const shortcode = process.env.MPESA_SHORTCODE?.trim();
  const passkey = process.env.MPESA_PASSKEY?.trim();
  const callback = process.env.MPESA_CALLBACK_URL?.trim();
  if (!shortcode || !passkey || !callback) {
    throw new Error('M-Pesa shortcode, passkey or callback URL is not configured.');
  }
  const consumerToken = await requestMpesa<{ access_token?: string }>(
    '/oauth/v1/generate?grant_type=client_credentials',
    'GET',
  );
  if (!consumerToken.access_token) throw new Error('M-Pesa OAuth failed.');

  const dateParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const part = (type: string) => dateParts.find((item) => item.type === type)?.value ?? '';
  const timestamp = `${part('year')}${part('month')}${part('day')}${part('hour')}${part('minute')}${part('second')}`;
  const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
  return requestMpesa(
    '/mpesa/stkpush/v1/processrequest',
    'POST',
    {
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: 'CustomerPayBillOnline',
      Amount: Math.round(amount),
      PartyA: phone,
      PartyB: shortcode,
      PhoneNumber: phone,
      CallBackURL: callback,
      AccountReference: reference,
      TransactionDesc: 'Tharaka UniCafe order payment',
    },
    consumerToken.access_token,
  );
}

export function createCafePaymentController(store: CafeStore, sessions: CafeSessions) {
  const paymentsTable = store.unicafeTable('payments');
  const ordersTable = store.unicafeTable('orders');
  const ticketsTable = store.unicafeTable('qr_tickets');

  const stkPush = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const data = bodyObject(request);
    if (!verifyCsrf(sessions, request, response, student.session, data.csrf_token)) return;
    const orderId = Number(data.order_id);
    const phone = typeof data.phone === 'string' ? normalizePhone(data.phone) : undefined;
    if (!Number.isSafeInteger(orderId) || orderId < 1) {
      throw new CafeApiError('A valid order_id is required.', 422);
    }
    if (!phone) throw new CafeApiError('Enter a valid Kenyan phone number.', 422);

    const connection = await store.getConnection();
    let order: OrderForPayment | undefined;
    try {
      const [rows] = await connection.query<OrderForPayment[]>(
        `SELECT id, student_id, order_reference, status, total_amount
         FROM ${ordersTable} WHERE id = ? AND student_id = ?`,
        [orderId, student.id],
      );
      order = rows[0];
    } finally {
      connection.release();
    }
    if (!order) throw new CafeApiError('Order not found.', 404);
    if (!['pending_payment', 'payment_failed'].includes(order.status)) {
      throw new CafeApiError('This order is not awaiting payment.', 409);
    }

    let mode: 'demo' | 'live';
    try {
      mode = paymentMode();
    } catch (error) {
      throw new CafeApiError(error instanceof Error ? error.message : 'Invalid M-Pesa configuration.', 500);
    }
    let result: Record<string, unknown>;
    if (mode === 'demo') {
      result = {
        CheckoutRequestID: `ws_CO_DEMO_${crypto.randomBytes(8).toString('hex').toUpperCase()}`,
        MerchantRequestID: `ws_DEMO_${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        ResponseCode: '0',
        ResponseDescription: 'Demo STK Push initiated.',
      };
    } else {
      try {
        result = await initiateStkPush(phone, Number(order.total_amount), order.order_reference);
      } catch (error) {
        throw new CafeApiError(error instanceof Error ? error.message : 'M-Pesa request failed.', 502);
      }
    }
    const checkoutRequestId = result.CheckoutRequestID;
    const merchantRequestId = result.MerchantRequestID;
    if (typeof checkoutRequestId !== 'string' || typeof merchantRequestId !== 'string') {
      const message = result.errorMessage ?? 'M-Pesa could not initiate the payment.';
      throw new CafeApiError(typeof message === 'string' ? message : 'M-Pesa could not initiate the payment.', 502);
    }

    const connectionForInsert = await store.getConnection();
    try {
      await connectionForInsert.query(
        `INSERT INTO ${paymentsTable}
         (order_id, phone, amount, merchant_request_id, checkout_request_id, status)
         VALUES (?, ?, ?, ?, ?, 'pending')
         ON DUPLICATE KEY UPDATE phone = VALUES(phone), amount = VALUES(amount),
           merchant_request_id = VALUES(merchant_request_id),
           checkout_request_id = VALUES(checkout_request_id),
           result_code = NULL, result_desc = NULL, status = 'pending'`,
        [orderId, phone, order.total_amount, merchantRequestId, checkoutRequestId],
      );
      const [payments] = await connectionForInsert.query<RowDataPacket[]>(
        `SELECT id FROM ${paymentsTable} WHERE order_id = ?`,
        [orderId],
      );
      const paymentId = Number(payments[0]?.id);
      await connectionForInsert.query(
        `INSERT INTO ${store.unicafeTable('transactions')}
         (payment_id, transaction_type, result_code, result_desc, raw_payload)
         VALUES (?, 'stk_push', NULL, ?, ?)`,
        [paymentId, 'STK Push initiated', JSON.stringify(result)],
      );
    } finally {
      connectionForInsert.release();
    }
    success(response, {
      order_id: orderId,
      checkout_request_id: checkoutRequestId,
      merchant_request_id: merchantRequestId,
      amount: Number(order.total_amount),
      mode,
      demo_mode: mode === 'demo',
      message: mode === 'demo'
        ? 'Demo STK Push is ready. Confirm the simulated payment to complete checkout.'
        : 'Check your phone and enter your M-Pesa PIN.',
    });
  });

  async function processCallback(
    callback: Record<string, unknown>,
    rawBody: string,
  ): Promise<Record<string, unknown>> {
    const checkoutRequestId = callback.CheckoutRequestID;
    if (typeof checkoutRequestId !== 'string' || checkoutRequestId.length === 0) {
      return { message: 'Callback acknowledged' };
    }
    const connection = await store.getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [paymentRows] = await connection.query<PaymentRow[]>(
        `SELECT p.*, o.student_id, o.order_reference, o.status AS order_status
         FROM ${paymentsTable} p
         JOIN ${ordersTable} o ON o.id = p.order_id
         WHERE p.checkout_request_id = ? FOR UPDATE`,
        [checkoutRequestId],
      );
      const payment = paymentRows[0];
      if (!payment) {
        await connection.commit();
        transactionStarted = false;
        return { message: 'Unknown transaction acknowledged' };
      }
      if (payment.status === 'successful') {
        await connection.commit();
        transactionStarted = false;
        return {
          message: 'Duplicate callback ignored',
          order_id: Number(payment.order_id),
          payment_status: 'successful',
          receipt_number: payment.mpesa_receipt_number,
        };
      }

      const resultCode = Number(callback.ResultCode ?? -1);
      const resultDescription = String(callback.ResultDesc ?? 'Payment failed');
      const metadata = callback.CallbackMetadata;
      const metadataItems = metadata && typeof metadata === 'object'
        ? (metadata as Record<string, unknown>).Item
        : [];
      const receiptItem = Array.isArray(metadataItems)
        ? metadataItems.find((item) => (
          item
          && typeof item === 'object'
          && (item as Record<string, unknown>).Name === 'MpesaReceiptNumber'
        )) as Record<string, unknown> | undefined
        : undefined;
      const receipt = receiptItem?.Value === undefined ? null : String(receiptItem.Value);

      let qrTicket: { ticketId: number; token: string; expiresAt: Date | string } | undefined;
      if (resultCode === 0) {
        await connection.query(
          `UPDATE ${paymentsTable} SET status = 'successful', result_code = ?,
           result_desc = ?, mpesa_receipt_number = ? WHERE id = ?`,
          [resultCode, resultDescription, receipt, payment.id],
        );
        if (!['cancelled', 'served'].includes(payment.order_status)) {
          await connection.query(
            `UPDATE ${ordersTable} SET status = 'awaiting_collection' WHERE id = ?`,
            [payment.order_id],
          );
          qrTicket = await createCafeTicket(
            store,
            connection,
            Number(payment.order_id),
            Number(payment.student_id),
          );
        }
        await connection.query(
          `INSERT INTO ${store.unicafeTable('notifications')}
           (student_id, type, title, message)
           VALUES (?, 'payment_success', 'Payment successful',
                   'Your M-Pesa payment was received and your pickup QR is ready.')`,
          [payment.student_id],
        );
        if (qrTicket) {
          await connection.query(
            `INSERT INTO ${store.unicafeTable('notifications')}
             (student_id, type, title, message)
             VALUES (?, 'qr_generated', 'Pickup QR generated',
                     'Your paid order ticket is ready for collection.')`,
            [payment.student_id],
          );
        }
      } else {
        await connection.query(
          `UPDATE ${paymentsTable} SET status = 'failed', result_code = ?, result_desc = ? WHERE id = ?`,
          [resultCode, resultDescription, payment.id],
        );
        if (!['cancelled', 'served', 'awaiting_collection'].includes(payment.order_status)) {
          await connection.query(
            `UPDATE ${ordersTable} SET status = 'payment_failed' WHERE id = ?`,
            [payment.order_id],
          );
        }
        await connection.query(
          `INSERT INTO ${store.unicafeTable('notifications')}
           (student_id, type, title, message)
           VALUES (?, 'payment_failed', 'Payment failed', ?)`,
          [payment.student_id, resultDescription],
        );
      }

      await connection.query(
        `INSERT INTO ${store.unicafeTable('transactions')}
         (payment_id, transaction_type, mpesa_transaction_id, result_code, result_desc, raw_payload)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          payment.id,
          resultCode === 0 ? 'payment_success' : 'payment_failed',
          receipt,
          resultCode,
          resultDescription,
          rawBody,
        ],
      );
      await connection.commit();
      transactionStarted = false;
      return {
        message: 'Callback processed',
        order_id: Number(payment.order_id),
        payment_status: resultCode === 0 ? 'successful' : 'failed',
        receipt_number: receipt,
        ...(qrTicket
          ? {
            qr_ticket: {
              ticket_id: qrTicket.ticketId,
              token: qrTicket.token,
              expires_at: qrTicket.expiresAt,
            },
          }
          : {}),
      };
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  const callback = asyncRoute(async (request, response) => {
    const data = bodyObject(request);
    if (data.demo_confirmation === true) {
      const student = requireStudent(sessions, request, response);
      if (!student) return;
      if (!verifyCsrf(sessions, request, response, student.session, data.csrf_token)) return;
      if (paymentMode() !== 'demo') {
        throw new CafeApiError('Demo payment confirmation is disabled.', 403);
      }
      const checkoutRequestId = typeof data.checkout_request_id === 'string'
        ? data.checkout_request_id
        : '';
      const pin = typeof data.pin === 'string' ? data.pin : '';
      if (!checkoutRequestId || !/^\d{4,6}$/.test(pin)) {
        throw new CafeApiError('Enter a 4- to 6-digit demo PIN and retry the payment.', 422);
      }
      const connection = await store.getConnection();
      let payment: PaymentRow | undefined;
      try {
        const [rows] = await connection.query<PaymentRow[]>(
          `SELECT p.id, p.order_id, p.status, p.checkout_request_id,
                  p.merchant_request_id, p.mpesa_receipt_number,
                  o.student_id, o.order_reference, o.status AS order_status
           FROM ${paymentsTable} p JOIN ${ordersTable} o ON o.id = p.order_id
           WHERE p.checkout_request_id = ? AND o.student_id = ?`,
          [checkoutRequestId, student.id],
        );
        payment = rows[0];
      } finally {
        connection.release();
      }
      if (!payment) throw new CafeApiError('Demo payment not found.', 404);
      if (payment.status === 'successful') {
        success(response, {
          order_id: Number(payment.order_id),
          payment_status: 'successful',
          receipt_number: payment.mpesa_receipt_number,
        }, 'Demo payment was already completed.');
        return;
      }
      if (payment.status !== 'pending') {
        throw new CafeApiError('This demo payment is no longer pending.', 409);
      }
      const receipt = `SIM${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const demoCallback = {
        CheckoutRequestID: checkoutRequestId,
        ResultCode: 0,
        ResultDesc: 'Demo M-Pesa payment completed successfully.',
        CallbackMetadata: { Item: [{ Name: 'MpesaReceiptNumber', Value: receipt }] },
      };
      const result = await processCallback(demoCallback, JSON.stringify({ Body: { stkCallback: demoCallback } }));
      success(response, result, 'Demo payment completed successfully.');
      return;
    }

    if (paymentMode() === 'demo') {
      response.json({ success: true, message: 'Daraja callback ignored in demo mode' });
      return;
    }
    const body = data.Body;
    const callbackBody = body && typeof body === 'object'
      ? (body as Record<string, unknown>).stkCallback
      : undefined;
    if (!callbackBody || typeof callbackBody !== 'object') {
      response.json({ success: true, message: 'Callback acknowledged' });
      return;
    }
    try {
      const result = await processCallback(
        callbackBody as Record<string, unknown>,
        JSON.stringify(data),
      );
      response.json({ success: true, message: result.message });
    } catch (error) {
      console.error('M-Pesa callback processing failed:', error);
      response.status(500).json({ success: false, message: 'Callback processing failed' });
    }
  });

  const status = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    if (!/^\d+$/.test(request.params.orderId)) throw new CafeApiError('Invalid order ID.', 404);
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT p.status, p.amount, p.phone, p.mpesa_receipt_number, p.result_code,
                p.result_desc, p.checkout_request_id, p.created_at, p.updated_at
         FROM ${paymentsTable} p JOIN ${ordersTable} o ON o.id = p.order_id
         WHERE p.order_id = ? AND o.student_id = ?`,
        [Number(request.params.orderId), student.id],
      );
      if (!rows[0]) throw new CafeApiError('Payment not found.', 404);
      success(response, rows[0]);
    } finally {
      connection.release();
    }
  });

  const history = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT p.id, p.order_id, o.order_reference, p.status, p.amount,
                p.mpesa_receipt_number, p.result_desc, p.created_at, p.updated_at
         FROM ${paymentsTable} p JOIN ${ordersTable} o ON o.id = p.order_id
         WHERE o.student_id = ? ORDER BY p.created_at DESC`,
        [student.id],
      );
      success(response, rows);
    } finally {
      connection.release();
    }
  });

  const tickets = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT qt.id, qt.order_id, o.order_reference, o.status AS order_status,
                qt.status, qt.expires_at, qt.served_at
         FROM ${ticketsTable} qt JOIN ${ordersTable} o ON o.id = qt.order_id
         WHERE qt.student_id = ? ORDER BY qt.created_at DESC`,
        [student.id],
      );
      success(response, rows);
    } finally {
      connection.release();
    }
  });

  const ticket = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    if (!/^\d+$/.test(request.params.orderId)) throw new CafeApiError('Invalid order ID.', 404);
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT qt.order_id, qt.token_ciphertext, qt.token_nonce, qt.status,
                qt.expires_at, o.order_reference, o.status AS order_status, p.status AS payment_status,
                (qt.expires_at <= CURRENT_TIMESTAMP) AS is_expired
         FROM ${ticketsTable} qt
         JOIN ${ordersTable} o ON o.id = qt.order_id
         JOIN ${paymentsTable} p ON p.order_id = o.id
         WHERE qt.order_id = ? AND qt.student_id = ?`,
        [Number(request.params.orderId), student.id],
      );
      const row = rows[0];
      if (!row) throw new CafeApiError('QR ticket not found.', 404);
      if (row.payment_status !== 'successful') {
        throw new CafeApiError('QR ticket is only available after successful payment.', 409);
      }
      if (row.status !== 'active' || !row.token_ciphertext || !row.token_nonce) {
        throw new CafeApiError('This QR ticket is no longer active.', 409);
      }
      if (Boolean(row.is_expired)) throw new CafeApiError('This QR ticket has expired.', 410);
      const token = await decryptCafeTicket(String(row.token_ciphertext), String(row.token_nonce));
      success(response, {
        order_id: Number(row.order_id),
        order_reference: row.order_reference,
        token,
        qr_image: await createCafeQrImage(token),
        expires_at: row.expires_at,
      });
    } finally {
      connection.release();
    }
  });

  return { stkPush, callback, status, history, tickets, ticket };
}
