import { OrderStatus, PaymentGatewayId, StudentOrder } from '../types';

export const formatCurrency = (value: number): string => {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
};

export const formatCompactCurrency = (value: number): string => {
  if (value >= 10000) {
    return `KSh ${(value / 1000).toFixed(1)}k`;
  }
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0,
  }).format(value);
};

export const formatTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
};

export const formatRelativeTime = (iso: string, nowTs: number = Date.now()): string => {
  const diffSec = Math.max(0, Math.floor((nowTs - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
};

export const ORDER_STATUS_META: Record<
  OrderStatus,
  {
    label: string;
    nextStatus?: OrderStatus;
    nextLabel?: string;
    textClass: string;
    dotClass: string;
    surfaceClass: string;
  }
> = {
  pending: {
    label: 'Pending',
    nextStatus: 'preparing',
    nextLabel: 'Start Prep',
    textClass: 'text-[#0369A1] dark:text-[#38BDF8]',
    dotClass: 'bg-[#0369A1] dark:bg-[#38BDF8]',
    surfaceClass: 'bg-[#F0F9FF] dark:bg-[#0C2536]',
  },
  preparing: {
    label: 'Preparing',
    nextStatus: 'ready',
    nextLabel: 'Mark Ready',
    textClass: 'text-[#B45309] dark:text-[#FBBF24]',
    dotClass: 'bg-[#B45309] dark:bg-[#FBBF24]',
    surfaceClass: 'bg-[#FFFBEB] dark:bg-[#2B2009]',
  },
  ready: {
    label: 'Ready for Pickup',
    nextStatus: 'completed',
    nextLabel: 'Complete',
    textClass: 'text-[#0F766E] dark:text-[#2DD4BF]',
    dotClass: 'bg-[#0F766E] dark:bg-[#2DD4BF]',
    surfaceClass: 'bg-[#F0FDFA] dark:bg-[#0B2926]',
  },
  completed: {
    label: 'Collected',
    textClass: 'text-[#059669] dark:text-[#34D399]',
    dotClass: 'bg-[#059669] dark:bg-[#34D399]',
    surfaceClass: 'bg-[#ECFDF5] dark:bg-[#09281D]',
  },
  cancelled: {
    label: 'Cancelled',
    textClass: 'text-[#B91C1C] dark:text-[#F87171]',
    dotClass: 'bg-[#B91C1C] dark:bg-[#F87171]',
    surfaceClass: 'bg-[#FEF2F2] dark:bg-[#2B1214]',
  },
};

export const GATEWAY_SHORT_LABELS: Record<PaymentGatewayId, string> = {
  mpesa: 'M-Pesa',
  airtel_money: 'Airtel Money',
  pesapal: 'Pesapal',
  dpo: 'DPO Pay',
  flutterwave: 'Flutterwave',
};

export const generateOrderId = (existingOrders: StudentOrder[]): string => {
  const maxNum = existingOrders.reduce((max, order) => {
    const parsed = parseInt(order.id.replace(/\D/g, ''), 10);
    return Number.isFinite(parsed) && parsed > max ? parsed : max;
  }, 4820);
  return `PD-${maxNum + 1}`;
};

export const generatePaymentRef = (gatewayId: PaymentGatewayId): string => {
  const prefixMap: Record<PaymentGatewayId, string> = {
    mpesa: 'MP',
    airtel_money: 'ATM',
    pesapal: 'PSP',
    dpo: 'DPO',
    flutterwave: 'FLT',
  };
  const suffix = Math.floor(100000 + Math.random() * 899999);
  return `${prefixMap[gatewayId]}-${suffix}`;
};

export const exportOrdersToCsv = (orders: StudentOrder[], filename: string): void => {
  const headers = [
    'Order ID',
    'Timestamp',
    'Student Name',
    'Student ID',
    'Dining Hall',
    'Channel',
    'Status',
    'Payment Gateway',
    'Payment Status',
    'Reference',
    'Items',
    'Subtotal',
    'Discount',
    'Tax',
    'Tip',
    'Total',
    'Gateway Fee',
    'Net Revenue',
  ];

  const escapeCsv = (value: string | number) => {
    const str = String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = orders.map((order) => [
    order.id,
    order.createdAt,
    order.studentName,
    order.studentId,
    order.hall,
    order.channel,
    ORDER_STATUS_META[order.status].label,
    GATEWAY_SHORT_LABELS[order.gatewayId],
    order.paymentStatus,
    order.paymentRef,
    order.items.map((i) => `${i.quantity}x ${i.name}`).join('; '),
    order.subtotal.toFixed(2),
    order.discount.toFixed(2),
    order.tax.toFixed(2),
    order.tip.toFixed(2),
    order.total.toFixed(2),
    order.gatewayFee.toFixed(2),
    (order.total - order.gatewayFee).toFixed(2),
  ]);

  const csv = [headers, ...rows]
    .map((line) => line.map(escapeCsv).join(','))
    .join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
