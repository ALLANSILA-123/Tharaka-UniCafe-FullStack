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
import { normalizeCafeUploadUrl } from '../services/cafeAssetUrl';

function queryValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function createCafeContentController(store: CafeStore, sessions: CafeSessions) {
  const availableStock = `m.stock + COALESCE((
    SELECT SUM(oi.quantity)
    FROM ${store.unicafeTable('order_items')} oi
    JOIN ${store.unicafeTable('orders')} o ON o.id = oi.order_id
    WHERE oi.meal_id = m.id AND o.status IN ('pending_payment', 'payment_failed')
  ), 0)`;

  const meals = asyncRoute(async (request: Request, response: Response) => {
    const category = queryValue(request.query.category);
    const search = queryValue(request.query.search);
    let sql = `SELECT m.id, m.name, m.description, m.price, m.image_url,
                      ${availableStock} AS stock, m.available,
                      c.name AS category
               FROM ${store.unicafeTable('meals')} m
               JOIN ${store.unicafeTable('meal_categories')} c ON c.id = m.category_id
               WHERE m.available = 1`;
    const parameters: string[] = [];
    if (category) {
      sql += ' AND c.name = ?';
      parameters.push(category);
    }
    if (search) {
      sql += ' AND (m.name LIKE ? OR m.description LIKE ?)';
      parameters.push(`%${search}%`, `%${search}%`);
    }
    sql += ' ORDER BY c.name, m.name';
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(sql, parameters);
      success(response, rows.map((row) => ({
        ...row,
        image_url: normalizeCafeUploadUrl(row.image_url),
      })));
    } finally {
      connection.release();
    }
  });

  const meal = asyncRoute(async (request, response) => {
    if (!/^\d+$/.test(request.params.id)) throw new CafeApiError('Invalid meal ID.', 404);
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT m.id, m.name, m.description, m.price, m.image_url,
                ${availableStock} AS stock, m.available,
                c.name AS category
         FROM ${store.unicafeTable('meals')} m
         JOIN ${store.unicafeTable('meal_categories')} c ON c.id = m.category_id
         WHERE m.id = ?`,
        [Number(request.params.id)],
      );
      if (!rows[0]) throw new CafeApiError('Meal not found.', 404);
      success(response, {
        ...rows[0],
        image_url: normalizeCafeUploadUrl(rows[0].image_url),
      });
    } finally {
      connection.release();
    }
  });

  const categories = asyncRoute(async (_request, response) => {
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT id, name FROM ${store.unicafeTable('meal_categories')} ORDER BY name`,
      );
      success(response, rows);
    } finally {
      connection.release();
    }
  });

  const notifications = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const connection = await store.getConnection();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT id, type, title, message, is_read, created_at
         FROM ${store.unicafeTable('notifications')}
         WHERE student_id = ? ORDER BY created_at DESC`,
        [student.id],
      );
      success(response, rows);
    } finally {
      connection.release();
    }
  });

  const markRead = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const data = bodyObject(request);
    if (!verifyCsrf(sessions, request, response, student.session, data.csrf_token)) return;
    if (!/^\d+$/.test(request.params.id)) throw new CafeApiError('Invalid notification ID.', 404);
    const connection = await store.getConnection();
    try {
      const [result] = await connection.query(
        `UPDATE ${store.unicafeTable('notifications')} SET is_read = 1
         WHERE id = ? AND student_id = ?`,
        [Number(request.params.id), student.id],
      );
      if ((result as { affectedRows: number }).affectedRows === 0) {
        throw new CafeApiError('Notification not found.', 404);
      }
      success(response, { id: Number(request.params.id), is_read: true }, 'Notification marked as read.');
    } finally {
      connection.release();
    }
  });

  const markAllRead = asyncRoute(async (request, response) => {
    const student = requireStudent(sessions, request, response);
    if (!student) return;
    const data = bodyObject(request);
    if (!verifyCsrf(sessions, request, response, student.session, data.csrf_token)) return;
    const connection = await store.getConnection();
    try {
      const [result] = await connection.query(
        `UPDATE ${store.unicafeTable('notifications')} SET is_read = 1
         WHERE student_id = ? AND is_read = 0`,
        [student.id],
      );
      success(
        response,
        { updated: (result as { affectedRows: number }).affectedRows, is_read: true },
        'Notifications marked as read.',
      );
    } finally {
      connection.release();
    }
  });

  return { meals, meal, categories, notifications, markRead, markAllRead };
}
