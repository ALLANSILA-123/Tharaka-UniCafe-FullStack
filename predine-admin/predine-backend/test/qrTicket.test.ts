import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import type { PoolConnection } from 'mysql2/promise';
import { verifyQrTicket, type QrTicketStore } from '../services/qrTicketService';

function createTicketFixture() {
  const statements: string[] = [];
  const verifications: string[] = [];
  const state = {
    ticketStatus: 'active',
    orderStatus: 'awaiting_collection',
    expired: 0,
    servedAt: null as string | null,
  };
  let commits = 0;
  let rollbacks = 0;
  let starts = 0;

  const connection = {
    beginTransaction: async () => { starts += 1; },
    commit: async () => { commits += 1; },
    rollback: async () => { rollbacks += 1; },
    release: () => undefined,
    query: async (sql: string, values: unknown[] = []) => {
      statements.push(sql);
      if (sql.includes('FROM `unicafe`.`staff`')) {
        return [[{ id: 8 }], []];
      }
      if (sql.includes('FROM `unicafe`.`qr_tickets` qt')) {
        const byToken = sql.includes('WHERE qt.token_hash = ?');
        const matches = byToken
          ? values[0] === crypto.createHash('sha256').update('qr-token').digest('hex')
          : values[0] === 'UC-ORDER-1';
        const rows = matches ? [{
          ticket_id: 11,
          order_id: 21,
          order_reference: 'UC-ORDER-1',
          ticket_status: state.ticketStatus,
          order_status: state.orderStatus,
          is_expired: state.expired,
          served_at: state.servedAt,
          last_order_update: '2027-01-01 10:00:00',
          student_name: 'Student Example',
          registration_number: 'STU-001',
        }] : [];
        return [rows, []];
      }
      if (sql.includes("SET status = 'served'")) {
        if (sql.includes('qr_tickets')) {
          state.ticketStatus = 'served';
          state.servedAt = '2027-01-01 10:15:00';
        } else {
          state.orderStatus = 'served';
        }
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('FROM `unicafe`.`order_items`')) {
        return [[{ meal_id: 4, name: 'Pilau', quantity: 2 }], []];
      }
      if (sql.includes('INSERT INTO `unicafe`.`order_verifications`')) {
        verifications.push(String(values[2] ?? 'served'));
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 1 }, []];
    },
  } as unknown as PoolConnection;

  const store: QrTicketStore = {
    getConnection: async () => connection,
    unicafeTable: (table) => `\`unicafe\`.\`${table}\``,
  };

  return {
    store,
    state,
    statements,
    verifications,
    get commits() { return commits; },
    get rollbacks() { return rollbacks; },
    get starts() { return starts; },
  };
}

test('verification atomically serves the order and rejects a replay as used', async () => {
  const fixture = createTicketFixture();

  const firstScan = await verifyQrTicket(fixture.store, 'qr-token', 'staff@example.test');
  assert.equal(firstScan.status, 200);
  assert.equal(firstScan.body.valid, true);
  if (!firstScan.body.valid) return;
  assert.equal(firstScan.body.order.student.fullName, 'Student Example');
  assert.equal(firstScan.body.order.student.registrationNumber, 'STU-001');
  assert.deepEqual(firstScan.body.order.items, [{ mealId: 4, name: 'Pilau', quantity: 2 }]);
  assert.equal(fixture.state.ticketStatus, 'served');
  assert.equal(fixture.state.orderStatus, 'served');
  assert.deepEqual(fixture.verifications, ['served']);
  assert.equal(fixture.commits, 1);
  assert.equal(fixture.rollbacks, 0);
  assert.equal(fixture.starts, 1);
  assert.ok(fixture.statements.some((sql) => sql.includes('FOR UPDATE')));

  const replay = await verifyQrTicket(fixture.store, 'qr-token', 'staff@example.test');
  assert.equal(replay.status, 409);
  assert.deepEqual(replay.body, {
    valid: false,
    code: 'USED',
    message: 'ALREADY USED! Collected at 2027-01-01 10:15:00',
  });
  assert.deepEqual(fixture.verifications, ['served', 'duplicate']);
  assert.equal(fixture.commits, 2);
});

test('unknown tokens roll back without updating an order', async () => {
  const fixture = createTicketFixture();
  const result = await verifyQrTicket(fixture.store, 'forged-token', 'staff@example.test');

  assert.deepEqual(result, {
    status: 404,
    body: { valid: false, code: 'INVALID', message: 'Invalid or forged QR ticket' },
  });
  assert.equal(fixture.commits, 0);
  assert.equal(fixture.rollbacks, 1);
  assert.deepEqual(fixture.verifications, []);
});

test('order references are accepted as a fallback for active paid tickets', async () => {
  const fixture = createTicketFixture();
  const result = await verifyQrTicket(fixture.store, 'UC-ORDER-1', 'staff@example.test');

  assert.equal(result.status, 200);
  assert.ok(fixture.statements.some((sql) => sql.includes('WHERE o.order_reference = ?')));
  assert.equal(fixture.state.orderStatus, 'served');
});

test('unpaid orders are rejected and logged without being served', async () => {
  const fixture = createTicketFixture();
  fixture.state.orderStatus = 'pending_payment';
  const result = await verifyQrTicket(fixture.store, 'qr-token', 'staff@example.test');

  assert.deepEqual(result, {
    status: 400,
    body: { valid: false, code: 'UNPAID', message: 'Order is not paid' },
  });
  assert.equal(fixture.state.ticketStatus, 'active');
  assert.equal(fixture.state.orderStatus, 'pending_payment');
  assert.deepEqual(fixture.verifications, ['rejected']);
  assert.equal(fixture.commits, 1);
});
