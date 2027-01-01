import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { INITIAL_GATEWAYS } from '../../predine-frontend/src/data/seed';
import type {
  AuthenticatedOperator,
  MenuItem,
  MenuCategory,
  OrderStatus,
  StudentAccount,
  StudentOrder,
  OrderLineItem,
  PaymentGatewayId,
  PaymentGateway,
} from '../../predine-frontend/src/types';
import {
  getMySqlConfig,
  getSystemAdministratorEmail,
  getUnicafeDatabaseName,
  isProduction,
} from '../config/config';

export interface StoredOperator extends AuthenticatedOperator {
  passwordSalt: string;
  passwordHash: string;
}

export interface StoreData {
  operators: StoredOperator[];
  menuItems: MenuItem[];
  orders: StudentOrder[];
  gateways: PaymentGateway[];
}

export interface StudentFields {
  username: string;
  registrationNumber: string;
  fullName: string;
  email: string;
  phone: string | null;
}

export function ensureSystemAdministrator(
  operators: StoredOperator[],
  configuredEmail?: string,
): boolean {
  if (operators.some((operator) => operator.role === 'System Administrator' && operator.isActive)) {
    return false;
  }

  const initialAdministrator = configuredEmail
    ? operators.find((operator) => operator.email.toLowerCase() === configuredEmail)
    : operators.find((operator) => operator.isActive);
  if (!initialAdministrator) {
    throw new Error(
      configuredEmail
        ? `SYSTEM_ADMIN_EMAIL does not match an operator account: ${configuredEmail}`
        : 'No active administrator account is available to become the system administrator.',
    );
  }
  initialAdministrator.role = 'System Administrator';
  initialAdministrator.isActive = true;
  for (const operator of operators) {
    if (operator !== initialAdministrator && operator.role === 'System Administrator') {
      operator.role = 'Diner Administrator';
    }
  }
  return true;
}

export class StudentNotFoundError extends Error {
  constructor() {
    super('Student not found.');
    this.name = 'StudentNotFoundError';
  }
}

export class StudentHasOrdersError extends Error {
  constructor() {
    super('This student has order history and cannot be deleted.');
    this.name = 'StudentHasOrdersError';
  }
}

export class OrderStatusTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderStatusTransitionError';
  }
}

function derivePasswordHash(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export async function createPasswordCredentials(password: string) {
  const passwordSalt = crypto.randomBytes(16).toString('hex');
  const passwordHash = (await derivePasswordHash(password, passwordSalt)).toString('hex');
  return { passwordSalt, passwordHash };
}

export async function verifyPassword(password: string, operator: StoredOperator): Promise<boolean> {
  const candidate = await derivePasswordHash(password, operator.passwordSalt);
  const stored = Buffer.from(operator.passwordHash, 'hex');
  return candidate.length === stored.length && crypto.timingSafeEqual(candidate, stored);
}

export class Store {
  readonly data: StoreData;
  private readonly sessions = new Map<string, string>();
  private readonly unicafeDatabase: string;

  private constructor(
    private readonly filePath: string | undefined,
    private readonly pool: Pool,
  ) {
    this.unicafeDatabase = getUnicafeDatabaseName();
    this.data = {
      operators: [],
      menuItems: [],
      orders: [],
      gateways: [],
    };
  }

  static async create(filePath: string | undefined): Promise<Store> {
    const config = getMySqlConfig();
    if (!isProduction()) {
      const admin = await mysql.createConnection({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
      });
      await admin.query(`CREATE DATABASE IF NOT EXISTS \`${config.database}\``);
      await admin.end();
    }

    const pool = mysql.createPool({
      ...config,
      waitForConnections: true,
      enableKeepAlive: true,
    });
    const store = new Store(filePath, pool);
    try {
      await store.initialize();
      return store;
    } catch (error) {
      await pool.end();
      throw error;
    }
  }

  private async initialize(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS app_state (
        id TINYINT UNSIGNED PRIMARY KEY,
        operators JSON NOT NULL,
        menu_items JSON NOT NULL,
        orders JSON NOT NULL,
        gateways JSON NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS operators (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        role VARCHAR(100) NOT NULL,
        location VARCHAR(100) NOT NULL,
        institution_name VARCHAR(150) NOT NULL,
        avatar_url VARCHAR(2048) NULL,
        profile_color VARCHAR(7) NOT NULL DEFAULT '#EEF2F6',
        password_salt CHAR(32) NOT NULL,
        password_hash CHAR(128) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    const [operatorColumns] = await this.pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'operators'`,
    );
    if (!operatorColumns.some((row) => row.COLUMN_NAME === 'is_active')) {
      await this.pool.query('ALTER TABLE operators ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE');
    }
    const [appStateColumns] = await this.pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_state'`,
    );
    const appStateColumnNames = new Set(appStateColumns.map((row) => String(row.COLUMN_NAME)));
    if (appStateColumnNames.has('menu_items')) {
      await this.pool.query('ALTER TABLE app_state DROP COLUMN menu_items');
    }
    if (appStateColumnNames.has('orders')) {
      await this.pool.query('ALTER TABLE app_state DROP COLUMN orders');
    }
    const [appStateGatewayColumns] = await this.pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_state' AND COLUMN_NAME = 'gateways'`,
    );
    if (appStateGatewayColumns.length === 0) {
      await this.pool.query('ALTER TABLE app_state ADD COLUMN gateways JSON NOT NULL');
    }
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        token CHAR(64) PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP NULL
      )
    `);
    const [sessionColumns] = await this.pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sessions' AND COLUMN_NAME = 'expires_at'`,
    );
    if (sessionColumns.length === 0) {
      await this.pool.query('ALTER TABLE sessions ADD COLUMN expires_at TIMESTAMP NULL');
    }
    await this.pool.query(
      'UPDATE sessions SET expires_at = DATE_ADD(created_at, INTERVAL 12 HOUR) WHERE expires_at IS NULL',
    );
    await this.pool.query('DELETE FROM sessions WHERE expires_at <= CURRENT_TIMESTAMP');

    const [rows] = await this.pool.query<RowDataPacket[]>(
      'SELECT operators, gateways FROM app_state WHERE id = 1',
    );
    let shouldSaveState = rows.length === 0;
    if (rows.length > 0) {
      Object.assign(this.data, this.normalizeState(rows[0]));
    } else {
      Object.assign(this.data, await this.loadLegacyData());
    }
    const [operatorRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT name, email, role, location, institution_name, avatar_url, profile_color, password_salt, password_hash, is_active FROM operators ORDER BY id',
    );
    if (operatorRows.length > 0) {
      this.data.operators = operatorRows.map((row) => this.operatorFromRow(row));
    } else {
      this.data.operators = this.normalizeOperators(this.data.operators);
      shouldSaveState = true;
    }
    if (this.ensureSystemAdministrator()) shouldSaveState = true;
    if (shouldSaveState) await this.save();
    await this.rejectDemoCredentials();

    const [sessionRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT token, email FROM sessions WHERE expires_at > CURRENT_TIMESTAMP',
    );
    for (const session of sessionRows) {
      this.sessions.set(String(session.token), String(session.email));
    }
  }

  private async rejectDemoCredentials(): Promise<void> {
    if (!isProduction()) return;
    const demoOperator = this.data.operators.find(
      (operator) => operator.email.toLowerCase() === 'dana.mercer@predine.ke',
    );
    if (demoOperator && await verifyPassword('PreDine@2026', demoOperator)) {
      throw new Error(
        'The production database contains the default demo password. Change it before deploying.',
      );
    }
  }

  private normalizeState(row: RowDataPacket): StoreData {
    return {
      operators: this.normalizeOperators(this.parseJson(row.operators, [])),
      menuItems: [],
      orders: [],
      gateways: this.parseJson(row.gateways, []),
    };
  }

  private normalizeOperators(operators: StoredOperator[]): StoredOperator[] {
    return operators.map((operator) => ({
      ...operator,
      role: operator.role === 'System Administrator' ? 'System Administrator' : 'Diner Administrator',
      institutionName: operator.institutionName || operator.location || 'Main Cafeteria',
      avatarUrl: operator.avatarUrl || undefined,
      isActive: operator.isActive !== false,
    }));
  }

  private operatorFromRow(row: RowDataPacket): StoredOperator {
    return {
      name: String(row.name),
      email: String(row.email),
      role: row.role === 'System Administrator' ? 'System Administrator' : 'Diner Administrator',
      location: 'Main Cafeteria',
      institutionName: String(row.institution_name),
      avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined,
      profileColor: String(row.profile_color || '#EEF2F6'),
      passwordSalt: String(row.password_salt),
      passwordHash: String(row.password_hash),
      isActive: Boolean(row.is_active),
    };
  }

  private ensureSystemAdministrator(): boolean {
    return ensureSystemAdministrator(this.data.operators, getSystemAdministratorEmail());
  }

  private parseJson<T>(value: unknown, fallback: T): T {
    if (typeof value === 'string') return JSON.parse(value) as T;
    return (value as T) ?? fallback;
  }

  private async loadLegacyData(): Promise<StoreData> {
    if (this.filePath) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    }
    if (this.filePath && fs.existsSync(this.filePath)) {
      const saved = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as StoreData;
      if (
        !Array.isArray(saved.operators)
        || !Array.isArray(saved.gateways)
      ) {
        throw new Error(`Invalid PreDine data file: ${this.filePath}`);
      }
      saved.menuItems = [];
      saved.orders = [];
      return saved;
    }
    if (isProduction()) {
      const name = String(process.env.INITIAL_ADMIN_NAME || '').trim();
      const email = String(process.env.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase();
      const institutionName = String(process.env.INITIAL_ADMIN_INSTITUTION || 'Main Cafeteria').trim();
      const password = String(process.env.INITIAL_ADMIN_PASSWORD || '');
      if (
        name.length < 2
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        || institutionName.length < 2
        || institutionName.length > 150
        || password.length < 16
      ) {
        throw new Error(
          'A new production database requires valid INITIAL_ADMIN_NAME and INITIAL_ADMIN_EMAIL, an INITIAL_ADMIN_PASSWORD of at least 16 characters, and an INITIAL_ADMIN_INSTITUTION of 2-150 characters.',
        );
      }
      return {
        operators: [{
          name,
          email,
          role: 'System Administrator',
          location: 'Main Cafeteria',
          institutionName,
          isActive: true,
          ...(await createPasswordCredentials(password)),
        }],
        menuItems: [],
        orders: [],
        gateways: [],
      };
    }
    return {
      operators: [{
        name: 'Dana Mercer',
        email: 'dana.mercer@predine.ke',
        role: 'System Administrator',
        location: 'Main Cafeteria',
        institutionName: 'Main Cafeteria',
        isActive: true,
        ...(await createPasswordCredentials('PreDine@2026')),
      }],
      menuItems: [],
      orders: [],
      gateways: INITIAL_GATEWAYS,
    };
  }

  async save(): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(`
        INSERT INTO app_state (id, operators, gateways)
        VALUES (1, CAST(? AS JSON), CAST(? AS JSON))
        ON DUPLICATE KEY UPDATE
          operators = VALUES(operators),
          gateways = VALUES(gateways)
      `, [
        JSON.stringify(this.data.operators),
        JSON.stringify(this.data.gateways),
      ]);
      await connection.query('DELETE FROM operators');
      for (const operator of this.data.operators) {
        await connection.query(`
          INSERT INTO operators
            (name, email, role, location, institution_name, avatar_url, profile_color, password_salt, password_hash, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          operator.name,
          operator.email,
          operator.role,
          operator.location,
          operator.institutionName,
          operator.avatarUrl ?? null,
          operator.profileColor ?? '#EEF2F6',
          operator.passwordSalt,
          operator.passwordHash,
          operator.isActive,
        ]);
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  private table(table: string): string {
    return `\`${this.unicafeDatabase}\`.\`${table}\``;
  }

  unicafeTable(table: string): string {
    if (!/^[a-z_]+$/.test(table)) {
      throw new Error('Invalid UniCafe table name.');
    }
    return this.table(table);
  }

  getConnection() {
    return this.pool.getConnection();
  }

  private menuCategory(item: MenuItem): MenuCategory {
    const category = String(item.category || '');
    if (['Breakfast', 'Lunch', 'Supper', 'Snacks', 'Drinks'].includes(category)) {
      return category as MenuCategory;
    }
    return 'Lunch';
  }

  private menuItemDefaults(row: RowDataPacket): MenuItem {
    const id = String(row.id);
    const category = this.menuCategory({ category: row.category } as MenuItem);
    const stations: Record<MenuCategory, string> = {
      Breakfast: 'Morning Bar',
      Lunch: 'Harvest Line',
      Supper: 'Harvest Line',
      Snacks: 'Grab & Go',
      Drinks: 'Espresso Bar',
    };
    return {
      id,
      name: String(row.name),
      sku: `MN-${id.padStart(4, '0')}`,
      category,
      description: row.description ? String(row.description) : '',
      price: Number(row.price),
      cost: 0,
      calories: 0,
      prepMinutes: 10,
      stock: Number(row.stock),
      lowStockThreshold: 10,
      available: Boolean(Number(row.available)),
      station: stations[category],
      hall: 'Main Cafeteria',
      dietary: [],
      imageUrl: row.image_url ? String(row.image_url) : undefined,
      soldToday: 0,
    };
  }

  async getMenuItems(): Promise<MenuItem[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(`
      SELECT m.id, m.name, m.description, m.price, m.image_url, m.stock, m.available,
             c.name AS category
      FROM ${this.table('meals')} m
      JOIN ${this.table('meal_categories')} c ON c.id = m.category_id
      ORDER BY c.name, m.name
    `);
    return rows.map((row) => this.menuItemDefaults(row));
  }

  private async getCategoryId(category: MenuCategory): Promise<number> {
    const allowed: MenuCategory[] = ['Breakfast', 'Lunch', 'Supper', 'Snacks', 'Drinks'];
    if (!allowed.includes(category)) {
      throw new Error('Invalid meal category.');
    }
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM ${this.table('meal_categories')} WHERE name = ?`,
      [category],
    );
    if (rows.length > 0) return Number(rows[0].id);
    await this.pool.query(
      `INSERT INTO ${this.table('meal_categories')} (name) VALUES (?)`,
      [category],
    );
    const [inserted] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM ${this.table('meal_categories')} WHERE name = ?`,
      [category],
    );
    return Number(inserted[0].id);
  }

  async createMenuItem(item: MenuItem): Promise<MenuItem> {
    const category = this.menuCategory(item);
    const categoryId = await this.getCategoryId(category);
    const [result] = await this.pool.query(
      `INSERT INTO ${this.table('meals')}
       (category_id, name, description, price, image_url, stock, available)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        categoryId,
        item.name.trim(),
        item.description || null,
        item.price,
        item.imageUrl || null,
        item.stock,
        item.available ? 1 : 0,
      ],
    );
    const insertResult = result as { insertId: number };
    const saved = await this.getMenuItemById(insertResult.insertId);
    if (!saved) throw new Error('Menu item could not be loaded.');
    return saved;
  }

  async replaceMenuItem(id: string, item: MenuItem): Promise<MenuItem> {
    if (!/^\d+$/.test(id)) throw new Error('Menu item not found.');
    const category = this.menuCategory(item);
    const categoryId = await this.getCategoryId(category);
    const [result] = await this.pool.query(
      `UPDATE ${this.table('meals')}
       SET category_id = ?, name = ?, description = ?, price = ?, image_url = ?, stock = ?, available = ?
       WHERE id = ?`,
      [
        categoryId,
        item.name.trim(),
        item.description || null,
        item.price,
        item.imageUrl || null,
        item.stock,
        item.available ? 1 : 0,
        Number(id),
      ],
    );
    const affected = (result as { affectedRows: number }).affectedRows;
    if (affected === 0) throw new Error('Menu item not found.');
    const saved = await this.getMenuItemById(Number(id));
    if (!saved) throw new Error('Menu item not found.');
    return saved;
  }

  async patchMenuItem(id: string, patch: Record<string, unknown>): Promise<MenuItem> {
    if (!/^\d+$/.test(id)) throw new Error('Menu item not found.');
    const fields: string[] = [];
    const values: unknown[] = [];
    if ('available' in patch) {
      fields.push('available = ?');
      values.push(patch.available ? 1 : 0);
    }
    if ('stock' in patch) {
      fields.push('stock = ?');
      values.push(patch.stock);
    }
    values.push(Number(id));
    const [result] = await this.pool.query(
      `UPDATE ${this.table('meals')} SET ${fields.join(', ')} WHERE id = ?`,
      values,
    );
    if ((result as { affectedRows: number }).affectedRows === 0) {
      throw new Error('Menu item not found.');
    }
    const saved = await this.getMenuItemById(Number(id));
    if (!saved) throw new Error('Menu item not found.');
    return saved;
  }

  async deleteMenuItem(id: string): Promise<MenuItem> {
    if (!/^\d+$/.test(id)) throw new Error('Menu item not found.');
    const existing = await this.getMenuItemById(Number(id));
    if (!existing) throw new Error('Menu item not found.');
    await this.pool.query(`DELETE FROM ${this.table('meals')} WHERE id = ?`, [Number(id)]);
    return existing;
  }

  private async getMenuItemById(id: number): Promise<MenuItem | undefined> {
    const [rows] = await this.pool.query<RowDataPacket[]>(`
      SELECT m.id, m.name, m.description, m.price, m.image_url, m.stock, m.available,
             c.name AS category
      FROM ${this.table('meals')} m
      JOIN ${this.table('meal_categories')} c ON c.id = m.category_id
      WHERE m.id = ?
    `, [id]);
    return rows[0] ? this.menuItemDefaults(rows[0]) : undefined;
  }

  private translateOrderStatus(status: string): OrderStatus {
    switch (status) {
      case 'pending_payment':
      case 'payment_failed':
        return 'pending';
      case 'paid':
        return 'preparing';
      case 'awaiting_collection':
        return 'ready';
      case 'verified':
      case 'served':
        return 'completed';
      case 'cancelled':
        return 'cancelled';
      default:
        return 'pending';
    }
  }

  private toUnicafeStatus(status: OrderStatus): string {
    switch (status) {
      case 'pending':
        return 'pending_payment';
      case 'preparing':
        return 'paid';
      case 'ready':
        return 'awaiting_collection';
      case 'completed':
        throw new OrderStatusTransitionError(
          'Orders can only be marked collected after a successful QR ticket scan.',
        );
      case 'cancelled':
        return 'cancelled';
    }
  }

  async getOrders(): Promise<StudentOrder[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(`
      SELECT o.id, o.order_reference, o.status, o.subtotal, o.service_fee,
             o.total_amount, o.created_at,
             s.full_name AS student_name, s.registration_number AS student_id,
             p.mpesa_receipt_number, p.status AS payment_status
      FROM ${this.table('orders')} o
      JOIN ${this.table('students')} s ON s.id = o.student_id
      LEFT JOIN ${this.table('payments')} p ON p.order_id = o.id
      ORDER BY o.created_at DESC
    `);
    const orders: StudentOrder[] = [];
    for (const row of rows) {
      const [itemRows] = await this.pool.query<RowDataPacket[]>(`
        SELECT oi.meal_id, m.name, oi.quantity, oi.unit_price, oi.line_total
        FROM ${this.table('order_items')} oi
        JOIN ${this.table('meals')} m ON m.id = oi.meal_id
        WHERE oi.order_id = ?
      `, [row.id]);
      const items: OrderLineItem[] = itemRows.map((item) => ({
        menuItemId: String(item.meal_id),
        name: String(item.name),
        quantity: Number(item.quantity),
        unitPrice: Number(item.unit_price),
        notes: undefined,
      }));
      const subtotal = Number(row.subtotal);
      const tax = Number(row.service_fee);
      orders.push({
        id: String(row.order_reference),
        studentName: String(row.student_name),
        studentId: String(row.student_id),
        hall: 'Main Cafeteria',
        channel: 'Mobile App',
        pickupWindow: 'Within 30-45 minutes',
        createdAt: new Date(row.created_at).toISOString(),
        status: this.translateOrderStatus(String(row.status)),
        items,
        subtotal,
        discount: 0,
        tax,
        tip: 0,
        total: Number(row.total_amount),
        gatewayId: 'mpesa' as PaymentGatewayId,
        paymentStatus: String(row.payment_status).toLowerCase() === 'successful' ? 'Paid' : 'Pending',
        paymentRef: row.mpesa_receipt_number ? String(row.mpesa_receipt_number) : '',
        gatewayFee: 0,
        prepMinutes: 15,
        specialInstructions: undefined,
      });
    }
    return orders;
  }

  async updateOrderStatus(id: string, status: OrderStatus): Promise<StudentOrder> {
    const unicafeStatus = this.toUnicafeStatus(status);
    const connection = await this.pool.getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT id, status FROM ${this.table('orders')} WHERE order_reference = ? FOR UPDATE`,
        [id],
      );
      const existing = rows[0];
      if (!existing) throw new Error('Order not found.');
      if (String(existing.status) === 'awaiting_collection' && status !== 'ready') {
        throw new OrderStatusTransitionError(
          'Ready-for-pickup orders can only be collected by scanning their QR ticket.',
        );
      }
      if (String(existing.status) === 'served') {
        throw new OrderStatusTransitionError('Collected orders cannot be changed.');
      }
      await connection.query(
        `UPDATE ${this.table('orders')} SET status = ? WHERE id = ?`,
        [unicafeStatus, Number(existing.id)],
      );
      await connection.commit();
      transactionStarted = false;
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    const orders = await this.getOrders();
    const order = orders.find((item) => item.id === id);
    if (!order) throw new Error('Order not found.');
    return order;
  }

  private async queryStudents(whereClause = '', values: (string | number)[] = []): Promise<StudentAccount[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(`
      SELECT s.id, s.username, s.registration_number, s.full_name, s.email, s.phone, s.created_at,
             COUNT(DISTINCT o.id) AS order_count,
             COALESCE(SUM(
               CASE
                 WHEN o.status IN ('paid', 'awaiting_collection', 'verified', 'served')
                 THEN o.total_amount
                 ELSE 0
               END
             ), 0) AS total_spent
      FROM ${this.table('students')} s
      LEFT JOIN ${this.table('orders')} o ON o.student_id = s.id
      WHERE s.role_id = 2 ${whereClause}
      GROUP BY s.id, s.username, s.registration_number, s.full_name, s.email, s.phone, s.created_at
      ORDER BY s.created_at DESC, s.id DESC
    `, values);
    return rows.map((row) => {
      const createdAt = row.created_at instanceof Date
        ? row.created_at
        : new Date(String(row.created_at));
      return {
        id: Number(row.id),
        username: String(row.username),
        registrationNumber: String(row.registration_number),
        fullName: String(row.full_name),
        email: String(row.email),
        phone: row.phone === null ? null : String(row.phone),
        orderCount: Number(row.order_count),
        totalSpent: Number(row.total_spent),
        createdAt: createdAt.toISOString(),
      };
    });
  }

  async getStudents(): Promise<StudentAccount[]> {
    return this.queryStudents();
  }

  private async getStudentById(id: number): Promise<StudentAccount | undefined> {
    const students = await this.queryStudents('AND s.id = ?', [id]);
    return students[0];
  }

  async createStudent(student: StudentFields, passwordHash: string): Promise<StudentAccount> {
    const [result] = await this.pool.query<ResultSetHeader>(
      `INSERT INTO ${this.table('students')}
       (role_id, username, registration_number, full_name, email, phone, password_hash)
       VALUES (2, ?, ?, ?, ?, ?, ?)`,
      [
        student.username,
        student.registrationNumber,
        student.fullName,
        student.email,
        student.phone,
        passwordHash,
      ],
    );
    const saved = await this.getStudentById(result.insertId);
    if (!saved) throw new Error('Student account could not be loaded.');
    return saved;
  }

  async updateStudent(
    id: number,
    student: StudentFields,
    passwordHash?: string,
  ): Promise<StudentAccount> {
    const fields = [
      'full_name = ?',
      'username = ?',
      'registration_number = ?',
      'email = ?',
      'phone = ?',
    ];
    const values: (string | number | null)[] = [
      student.fullName,
      student.username,
      student.registrationNumber,
      student.email,
      student.phone,
    ];
    if (passwordHash) {
      fields.push('password_hash = ?');
      values.push(passwordHash);
    }
    values.push(id);
    await this.pool.query(
      `UPDATE ${this.table('students')} SET ${fields.join(', ')} WHERE id = ? AND role_id = 2`,
      values,
    );
    const saved = await this.getStudentById(id);
    if (!saved) throw new StudentNotFoundError();
    return saved;
  }

  async deleteStudent(id: number): Promise<void> {
    const connection = await this.pool.getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [students] = await connection.query<RowDataPacket[]>(
        `SELECT id FROM ${this.table('students')} WHERE id = ? AND role_id = 2 FOR UPDATE`,
        [id],
      );
      if (students.length === 0) throw new StudentNotFoundError();

      const [orders] = await connection.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS order_count FROM ${this.table('orders')} WHERE student_id = ?`,
        [id],
      );
      if (Number(orders[0].order_count) > 0) throw new StudentHasOrdersError();

      await connection.query(`DELETE FROM ${this.table('notifications')} WHERE student_id = ?`, [id]);
      await connection.query(`DELETE FROM ${this.table('students')} WHERE id = ? AND role_id = 2`, [id]);
      await connection.commit();
      transactionStarted = false;
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async createSession(email: string): Promise<string> {
    const token = crypto.randomBytes(32).toString('hex');
    await this.pool.query(
      `INSERT INTO sessions (token, email, expires_at)
       VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 12 HOUR))
       ON DUPLICATE KEY UPDATE email = VALUES(email), expires_at = VALUES(expires_at)`,
      [token, email],
    );
    this.sessions.set(token, email);
    return token;
  }

  async deleteSession(token: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token = ?', [token]);
    this.sessions.delete(token);
  }

  async deleteSessionsForEmail(email: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE LOWER(email) = LOWER(?)', [email]);
    for (const [token, sessionEmail] of this.sessions) {
      if (sessionEmail.toLowerCase() === email.toLowerCase()) this.sessions.delete(token);
    }
  }

  getOperatorForSession(token: string | undefined): StoredOperator | undefined {
    const email = token ? this.sessions.get(token) : undefined;
    if (!email) return undefined;
    const operator = this.data.operators.find(
      (item) => item.email.toLowerCase() === email.toLowerCase(),
    );
    return operator?.isActive ? operator : undefined;
  }

  async updateSessionEmail(oldEmail: string, newEmail: string): Promise<void> {
    await this.pool.query('UPDATE sessions SET email = ? WHERE LOWER(email) = LOWER(?)', [newEmail, oldEmail]);
    for (const [token, email] of this.sessions) {
      if (email.toLowerCase() === oldEmail.toLowerCase()) {
        this.sessions.set(token, newEmail);
      }
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }
}
