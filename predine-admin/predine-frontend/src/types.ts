export type NavView =
  | 'overview'
  | 'orders'
  | 'menu'
  | 'students'
  | 'sales'
  | 'gateways'
  | 'accounts';

export type DiningHall = 'Main Cafeteria';

export interface AuthenticatedOperator {
  name: string;
  email: string;
  role: 'System Administrator' | 'Diner Administrator';
  isActive: boolean;
  location: DiningHall;
  institutionName: string;
  avatarUrl?: string;
  profileColor?: string;
}

export type MenuCategory =
  | 'Breakfast'
  | 'Lunch'
  | 'Supper'
  | 'Snacks'
  | 'Drinks';

export type DietaryTag = 'Vegetarian' | 'Vegan' | 'Halal' | 'Gluten-Free' | 'Dairy-Free';

export type OrderStatus =
  | 'pending'
  | 'preparing'
  | 'ready'
  | 'completed'
  | 'cancelled';

export type PaymentGatewayId =
  | 'mpesa'
  | 'airtel_money'
  | 'pesapal'
  | 'dpo'
  | 'flutterwave';

export type Timeframe = 'today' | '7d' | '30d';

export interface MenuItem {
  id: string;
  name: string;
  sku: string;
  category: MenuCategory;
  description: string;
  price: number;
  cost: number;
  calories: number;
  prepMinutes: number;
  stock: number;
  lowStockThreshold: number;
  available: boolean;
  station: string;
  hall: DiningHall;
  dietary: DietaryTag[];
  imageUrl?: string;
  soldToday: number;
}

export interface OrderLineItem {
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  notes?: string;
}

export interface StudentOrder {
  id: string;
  studentName: string;
  studentId: string;
  hall: DiningHall;
  channel: 'Mobile App' | 'Kiosk';
  pickupWindow: string;
  createdAt: string; // ISO string
  status: OrderStatus;
  items: OrderLineItem[];
  subtotal: number;
  discount: number;
  tax: number;
  tip: number;
  total: number;
  gatewayId: PaymentGatewayId;
  paymentStatus: 'Paid' | 'Pending';
  paymentRef: string;
  gatewayFee: number;
  prepMinutes: number;
  specialInstructions?: string;
}

export interface StudentAccount {
  id: number;
  username: string;
  registrationNumber: string;
  fullName: string;
  email: string;
  phone: string | null;
  orderCount: number;
  totalSpent: number;
  createdAt: string;
}

export interface StudentAccountInput {
  username: string;
  registrationNumber: string;
  fullName: string;
  email: string;
  phone: string | null;
  password?: string;
}

export interface PaymentGateway {
  id: PaymentGatewayId;
  name: string;
  provider: string;
  description: string;
  enabled: boolean;
  feePercent: number;
  feeFixed: number;
  settlementSchedule: string;
  dailyLimit: number;
  lastChecked: string;
  merchantRef: string;
  environment: 'Live' | 'Test';
}

export interface HourlyPoint {
  label: string;
  revenue: number;
  orders: number;
}

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  tone?: 'success' | 'info' | 'warning' | 'danger';
}

export interface StudentProfile {
  studentId: string;
  name: string;
  planName: string;
  mealBalance: number;
  email: string;
}
