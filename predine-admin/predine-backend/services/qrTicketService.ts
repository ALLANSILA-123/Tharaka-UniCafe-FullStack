import crypto from 'node:crypto';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

type VerificationBody =
  | {
    valid: true;
    message: string;
    order: {
      id: number;
      orderReference: string;
      status: 'served';
      student: {
        fullName: string;
        registrationNumber: string;
      };
      items: {
        mealId: number;
        name: string;
        quantity: number;
      }[];
    };
  }
  | {
    valid: false;
    code: string;
    message: string;
  };

export interface VerificationResult {
  status: number;
  body: VerificationBody;
}

export interface QrTicketStore {
  getConnection(): Promise<PoolConnection>;
  unicafeTable(table: string): string;
}

interface TicketRow extends RowDataPacket {
  ticket_id: number;
  order_id: number;
  order_reference: string;
  ticket_status: string;
  order_status: string;
  is_expired: number;
  served_at: string | null;
  last_order_update: string;
  student_name: string;
  registration_number: string;
}

export async function verifyQrTicket(
  store: QrTicketStore,
  token: string,
  operatorIdentity: string,
): Promise<VerificationResult> {
  const username = operatorIdentity.split('@')[0].trim();
  if (!username) {
    return {
      status: 403,
      body: {
        valid: false,
        code: 'STAFF_NOT_MAPPED',
        message: 'Your PreDine account is not linked to a UniCafe staff account.',
      },
    };
  }

  const connection = await store.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [staffRows] = await connection.query<RowDataPacket[]>(
      `SELECT id FROM ${store.unicafeTable('staff')}
       WHERE LOWER(username) = LOWER(?) LIMIT 2 FOR UPDATE`,
      [username],
    );
    if (staffRows.length !== 1) {
      await connection.rollback();
      transactionStarted = false;
      return {
        status: 403,
        body: {
          valid: false,
          code: 'STAFF_NOT_MAPPED',
          message: 'Your PreDine account is not linked to a unique UniCafe staff account.',
        },
      };
    }
    const staffId = Number(staffRows[0].id);

    const ticketQuery = `
      SELECT qt.id AS ticket_id, qt.order_id, qt.status AS ticket_status,
             o.order_reference, o.status AS order_status,
             DATE_FORMAT(o.updated_at, '%Y-%m-%d %H:%i:%s') AS last_order_update,
             DATE_FORMAT(COALESCE(qt.served_at, o.updated_at), '%Y-%m-%d %H:%i:%s') AS served_at,
             s.full_name AS student_name, s.registration_number,
             (qt.expires_at <= CURRENT_TIMESTAMP) AS is_expired
      FROM ${store.unicafeTable('qr_tickets')} qt
      JOIN ${store.unicafeTable('orders')} o ON o.id = qt.order_id
      JOIN ${store.unicafeTable('students')} s ON s.id = o.student_id
      WHERE qt.token_hash = ?
      FOR UPDATE`;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    let [ticketRows] = await connection.query<TicketRow[]>(ticketQuery, [tokenHash]);
    if (ticketRows.length === 0) {
      [ticketRows] = await connection.query<TicketRow[]>(
        ticketQuery.replace('WHERE qt.token_hash = ?', 'WHERE o.order_reference = ?'),
        [token],
      );
    }

    const ticket = ticketRows[0];
    if (!ticket) {
      await connection.rollback();
      transactionStarted = false;
      return {
        status: 404,
        body: {
          valid: false,
          code: 'INVALID',
          message: 'Invalid or forged QR ticket',
        },
      };
    }

    const logVerification = async (
      result: 'rejected' | 'duplicate',
      reason: string,
    ) => {
      await connection.query(
        `INSERT INTO ${store.unicafeTable('order_verifications')}
         (qr_ticket_id, staff_id, result, reason) VALUES (?, ?, ?, ?)`,
        [ticket.ticket_id, staffId, result, reason],
      );
    };

    if (ticket.ticket_status === 'served' || ticket.order_status === 'served') {
      await logVerification('duplicate', 'Ticket or order was already served');
      await connection.commit();
      transactionStarted = false;
      return {
        status: 409,
        body: {
          valid: false,
          code: 'USED',
          message: `ALREADY USED! Collected at ${ticket.served_at ?? ticket.last_order_update}`,
        },
      };
    }

    if (ticket.is_expired || ticket.ticket_status === 'expired') {
      if (ticket.ticket_status === 'active') {
        await connection.query(
          `UPDATE ${store.unicafeTable('qr_tickets')} SET status = 'expired' WHERE id = ?`,
          [ticket.ticket_id],
        );
      }
      await logVerification('rejected', 'Ticket expired');
      await connection.commit();
      transactionStarted = false;
      return {
        status: 409,
        body: { valid: false, code: 'EXPIRED', message: 'QR ticket has expired.' },
      };
    }

    if (ticket.ticket_status !== 'active') {
      await logVerification('rejected', 'Ticket is not active');
      await connection.commit();
      transactionStarted = false;
      return {
        status: 409,
        body: { valid: false, code: 'INVALID', message: 'QR ticket is not active.' },
      };
    }

    if (!['awaiting_collection', 'paid'].includes(ticket.order_status)) {
      await logVerification('rejected', 'Order is not paid');
      await connection.commit();
      transactionStarted = false;
      return {
        status: 400,
        body: { valid: false, code: 'UNPAID', message: 'Order is not paid' },
      };
    }

    const [ticketUpdate] = await connection.query<ResultSetHeader>(
      `UPDATE ${store.unicafeTable('qr_tickets')}
       SET status = 'served', served_at = NOW()
       WHERE id = ? AND status = 'active'`,
      [ticket.ticket_id],
    );
    if (ticketUpdate.affectedRows !== 1) {
      throw new Error('QR ticket changed while it was being verified.');
    }
    const [orderUpdate] = await connection.query<ResultSetHeader>(
      `UPDATE ${store.unicafeTable('orders')} SET status = 'served' WHERE id = ?`,
      [ticket.order_id],
    );
    if (orderUpdate.affectedRows !== 1) {
      throw new Error('Order changed while its QR ticket was being verified.');
    }

    const [itemRows] = await connection.query<RowDataPacket[]>(
      `SELECT oi.meal_id, m.name, oi.quantity
       FROM ${store.unicafeTable('order_items')} oi
       JOIN ${store.unicafeTable('meals')} m ON m.id = oi.meal_id
       WHERE oi.order_id = ?`,
      [ticket.order_id],
    );
    await connection.query(
      `INSERT INTO ${store.unicafeTable('order_verifications')}
       (qr_ticket_id, staff_id, result, reason) VALUES (?, ?, 'served', NULL)`,
      [ticket.ticket_id, staffId],
    );

    await connection.commit();
    transactionStarted = false;
    return {
      status: 200,
      body: {
        valid: true,
        message: 'Verified! Order marked as Collected',
        order: {
          id: Number(ticket.order_id),
          orderReference: String(ticket.order_reference),
          status: 'served',
          student: {
            fullName: String(ticket.student_name),
            registrationNumber: String(ticket.registration_number),
          },
          items: itemRows.map((item) => ({
            mealId: Number(item.meal_id),
            name: String(item.name),
            quantity: Number(item.quantity),
          })),
        },
      },
    };
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
