import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { CafeSessions } from '../middleware/cafeSession';
import {
  asyncRoute,
  bodyObject,
  CafeApiError,
  inTransaction,
  requireStudent,
  success,
  verifyCsrf,
  type CafeStore,
} from '../services/cafeApiSupport';

interface MealRow extends RowDataPacket {
  id: number;
  name: string;
  price: string | number;
  stock: number;
  available: number | boolean;
}

interface OrderRow extends RowDataPacket {
  id: number;
  order_reference: string;
  status: string;
  subtotal: string | number;
  service_fee: string | number;
  total_amount: string | number;
  created_at: Date | string;
}

interface OrderItemRow extends RowDataPacket {
  order_id?: number;
  meal_id: number;
  name: string;
  quantity: number;
  unit_price: string | number;
  line_total: string | number;
}

function isPositiveInteger(value: unknown): value is number | string {
  return (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
    || (typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0);
}

function amountInCents(value: string | number): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid meal price in database.');
  return Math.round(amount * 100);
}

function centsAsDecimal(value: number): string {
  return (value / 100).toFixed(2);
}

async function loadOrder(
  store: CafeStore,
  orderId: number,
  studentId: number,
  includeMealId: boolean,
) {
  const connection = await store.getConnection();
  try {
    const [orderRows] = await connection.query<OrderRow[]>(
      `SELECT id, order_reference, status, subtotal, service_fee, total_amount, created_at
       FROM ${store.unicafeTable('orders')} WHERE id = ? AND student_id = ?`,
      [orderId, studentId],
    );
    const order = orderRows[0];
    if (!order) throw new CafeApiError('Order not found.', 404);
    const [itemRows] = await connection.query<OrderItemRow[]>(
      `SELECT oi.meal_id, m.name, oi.quantity, oi.unit_price, oi.line_total
       FROM ${store.unicafeTable('order_items')} oi
       JOIN ${store.unicafeTable('meals')} m ON m.id = oi.meal_id
       WHERE oi.order_id = ?`,
      [orderId],
    );
    return {
      ...order,
      ...(includeMealId
        ? { items: itemRows.map((item) => ({ ...item, meal_id: Number(item.meal_id) })) }
        : { items: itemRows.map(({ name, quantity, unit_price, line_total }) => ({
          name,
          quantity: Number(quantity),
          unit_price,
          line_total,
        })) }),
    };
  } finally {
    connection.release();
  }
}

export function createCafeOrderController(store: CafeStore, sessions: CafeSessions) {
  const create = asyncRoute(async (request: Request, response: Response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const data = bodyObject(request);
    if (!verifyCsrf(sessions, request, response, student.session, data.csrf_token)) return;
    if (!Array.isArray(data.items) || data.items.length === 0) {
      throw new CafeApiError('The order must contain at least one meal.', 422);
    }

    const normalized = new Map<number, number>();
    for (const rawItem of data.items) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        throw new CafeApiError('Each item requires a valid meal_id and quantity.', 422);
      }
      const item = rawItem as Record<string, unknown>;
      if (!isPositiveInteger(item.meal_id) || !isPositiveInteger(item.quantity)) {
        throw new CafeApiError('Each item requires a valid meal_id and quantity.', 422);
      }
      const mealId = Number(item.meal_id);
      const quantity = Number(item.quantity);
      const combinedQuantity = (normalized.get(mealId) ?? 0) + quantity;
      if (quantity > 50 || combinedQuantity > 50) {
        throw new CafeApiError('Meal quantities must be between 1 and 50.', 422);
      }
      normalized.set(mealId, combinedQuantity);
    }

    const orderId = await inTransaction(store, async (connection) => {
      const meals = new Map<number, { meal: MealRow; quantity: number }>();
      for (const [mealId, quantity] of normalized) {
        const [rows] = await connection.query<MealRow[]>(
          `SELECT id, name, price, stock, available
           FROM ${store.unicafeTable('meals')} WHERE id = ? FOR UPDATE`,
          [mealId],
        );
        const meal = rows[0];
        if (!meal || !Boolean(meal.available)) {
          throw new CafeApiError('One of the selected meals is unavailable.', 422);
        }
        if (Number(meal.stock) < quantity) {
          throw new CafeApiError(`Insufficient stock for ${meal.name}.`, 422);
        }
        meals.set(mealId, { meal, quantity });
      }

      const subtotalCents = [...meals.values()].reduce(
        (total, item) => total + amountInCents(item.meal.price) * item.quantity,
        0,
      );
      const serviceFeeCents = 2000;
      const reference = `UC-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      const [orderResult] = await connection.query<ResultSetHeader>(
        `INSERT INTO ${store.unicafeTable('orders')}
         (student_id, order_reference, status, subtotal, service_fee, total_amount)
         VALUES (?, ?, 'pending_payment', ?, ?, ?)`,
        [
          student.id,
          reference,
          centsAsDecimal(subtotalCents),
          centsAsDecimal(serviceFeeCents),
          centsAsDecimal(subtotalCents + serviceFeeCents),
        ],
      );
      const insertedOrderId = Number(orderResult.insertId);
      for (const [mealId, { meal, quantity }] of meals) {
        const lineTotalCents = amountInCents(meal.price) * quantity;
        await connection.query(
          `INSERT INTO ${store.unicafeTable('order_items')}
           (order_id, meal_id, quantity, unit_price, line_total)
           VALUES (?, ?, ?, ?, ?)`,
          [insertedOrderId, mealId, quantity, meal.price, centsAsDecimal(lineTotalCents)],
        );
        await connection.query(
          `UPDATE ${store.unicafeTable('meals')} SET stock = stock - ? WHERE id = ?`,
          [quantity, mealId],
        );
      }
      return insertedOrderId;
    });

    success(
      response,
      await loadOrder(store, orderId, student.id, true),
      'Order created successfully.',
      201,
    );
  });

  const index = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const connection = await store.getConnection();
    try {
      const [orders] = await connection.query<OrderRow[]>(
        `SELECT id, order_reference, status, subtotal, service_fee, total_amount, created_at
         FROM ${store.unicafeTable('orders')}
         WHERE student_id = ? ORDER BY created_at DESC`,
        [student.id],
      );
      const orderIds = orders.map((order) => Number(order.id));
      const itemRows = orderIds.length > 0
        ? (await connection.query<OrderItemRow[]>(
          `SELECT oi.order_id, oi.meal_id, m.name, oi.quantity, oi.unit_price, oi.line_total
           FROM ${store.unicafeTable('order_items')} oi
           JOIN ${store.unicafeTable('meals')} m ON m.id = oi.meal_id
           WHERE oi.order_id IN (${orderIds.map(() => '?').join(',')})`,
          orderIds,
        ))[0]
        : [];
      const itemsByOrder = new Map<number, OrderItemRow[]>();
      for (const item of itemRows) {
        const list = itemsByOrder.get(Number(item.order_id)) ?? [];
        list.push(item);
        itemsByOrder.set(Number(item.order_id), list);
      }
      success(response, orders.map((order) => ({
        ...order,
        items: (itemsByOrder.get(Number(order.id)) ?? []).map(({ name, quantity, unit_price, line_total }) => ({
          name,
          quantity: Number(quantity),
          unit_price,
          line_total,
        })),
      })));
    } finally {
      connection.release();
    }
  });

  const show = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    if (!/^\d+$/.test(request.params.id)) throw new CafeApiError('Invalid order ID.', 404);
    success(response, await loadOrder(store, Number(request.params.id), student.id, true));
  });

  const cancel = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const data = bodyObject(request);
    if (!verifyCsrf(sessions, request, response, student.session, data.csrf_token)) return;
    if (!/^\d+$/.test(request.params.id)) throw new CafeApiError('Invalid order ID.', 404);
    const orderId = Number(request.params.id);
    await inTransaction(store, async (connection) => {
      const [orders] = await connection.query<RowDataPacket[]>(
        `SELECT id, status FROM ${store.unicafeTable('orders')}
         WHERE id = ? AND student_id = ? FOR UPDATE`,
        [orderId, student.id],
      );
      const order = orders[0];
      if (!order) throw new CafeApiError('Order not found.', 422);
      if (!['pending_payment', 'payment_failed', 'paid'].includes(String(order.status))) {
        throw new CafeApiError('This order cannot be cancelled.', 422);
      }
      const [items] = await connection.query<RowDataPacket[]>(
        `SELECT meal_id, quantity FROM ${store.unicafeTable('order_items')} WHERE order_id = ?`,
        [orderId],
      );
      for (const item of items) {
        await connection.query(
          `UPDATE ${store.unicafeTable('meals')} SET stock = stock + ? WHERE id = ?`,
          [Number(item.quantity), Number(item.meal_id)],
        );
      }
      await connection.query(
        `UPDATE ${store.unicafeTable('orders')} SET status = 'cancelled' WHERE id = ?`,
        [orderId],
      );
      await connection.query(
        `UPDATE ${store.unicafeTable('qr_tickets')} SET status = 'cancelled' WHERE order_id = ?`,
        [orderId],
      );
      await connection.query(
        `UPDATE ${store.unicafeTable('payments')} SET status = 'failed'
         WHERE order_id = ? AND status = 'pending'`,
        [orderId],
      );
    });
    success(response, { order_id: orderId, status: 'cancelled' }, 'Order cancelled.');
  });

  return { create, index, show, cancel };
}
