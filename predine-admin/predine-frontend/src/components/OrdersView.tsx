import { useMemo, useState } from 'react';
import {
  LayoutGrid,
  List,
  Search,
  X,
} from 'lucide-react';
import {
  OrderStatus,
  PaymentGateway,
  PaymentGatewayId,
  StudentOrder,
} from '../types';
import {
  formatCurrency,
  formatRelativeTime,
  formatTime,
  GATEWAY_SHORT_LABELS,
  ORDER_STATUS_META,
} from '../utils/format';

function downloadReceipt(order: StudentOrder) {
  const lines = [
    'PreDine Receipt',
    '----------------',
    `Order: ${order.id}`,
    `Student: ${order.studentName}`,
    `Student ID: ${order.studentId}`,
    `Dining Hall: ${order.hall}`,
    `Channel: ${order.channel}`,
    `Pickup Window: ${order.pickupWindow}`,
    `Status: ${ORDER_STATUS_META[order.status].label}`,
    '',
    'Items',
  ];

  order.items.forEach((item) => {
    lines.push(`${item.quantity} x ${item.name} - ${formatCurrency(item.unitPrice * item.quantity)}`);
  });

  lines.push(
    '',
    `Subtotal: ${formatCurrency(order.subtotal)}`,
  );
  if (order.discount > 0) lines.push(`Discount: -${formatCurrency(order.discount)}`);
  lines.push(`Tax: ${formatCurrency(order.tax)}`);
  if (order.tip > 0) lines.push(`Tip: ${formatCurrency(order.tip)}`);
  lines.push(
    `Total: ${formatCurrency(order.total)}`,
    `Payment: ${GATEWAY_SHORT_LABELS[order.gatewayId]} (${order.paymentStatus})`,
    `Reference: ${order.paymentRef}`,
  );
  if (order.specialInstructions) {
    lines.push('', `Kitchen Note: ${order.specialInstructions}`);
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `receipt-${order.id}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

interface OrdersViewProps {
  orders: StudentOrder[];
  gateways: PaymentGateway[];
  onSelectOrder: (order: StudentOrder) => void;
  onOpenReceipt: (order: StudentOrder) => void;
  onUpdateStatus: (orderId: string, status: OrderStatus) => void;
  nowTs: number;
}

const STATUS_TABS: { id: 'all' | OrderStatus; label: string }[] = [
  { id: 'all', label: 'All Orders' },
  { id: 'pending', label: 'Pending' },
  { id: 'preparing', label: 'Preparing' },
  { id: 'ready', label: 'Ready for Pickup' },
  { id: 'completed', label: 'Collected' },
  { id: 'cancelled', label: 'Cancelled' },
];

export function OrdersView({
  orders,
  gateways,
  onSelectOrder,
  onOpenReceipt,
  onUpdateStatus,
  nowTs,
}: OrdersViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [gatewayFilter, setGatewayFilter] = useState<'all' | PaymentGatewayId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'board'>('table');

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: orders.length };
    orders.forEach((o) => {
      map[o.status] = (map[o.status] ?? 0) + 1;
    });
    return map;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (gatewayFilter !== 'all' && order.gatewayId !== gatewayFilter) return false;
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.studentName.toLowerCase().includes(q) ||
        order.studentId.toLowerCase().includes(q) ||
        order.paymentRef.toLowerCase().includes(q) ||
        order.items.some((item) => item.name.toLowerCase().includes(q))
      );
    });
  }, [orders, statusFilter, gatewayFilter, searchQuery]);

  const boardColumns: OrderStatus[] = ['pending', 'preparing', 'ready'];

  return (
    <div className="space-y-5">
      {/* Status Tabs + Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Order status filter"
          className="flex items-center gap-1 overflow-x-auto rounded-lg border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-1"
        >
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]'
                  : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
              }`}
            >
              {tab.label}{' '}
              <span className="ml-1 font-mono text-[11px] opacity-75 tabular-nums">
                {counts[tab.id] ?? 0}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-none sm:w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order or student"
              aria-label="Search orders"
              className="h-9 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#131A22] pl-9 pr-3 text-[13px] text-[#111827] dark:text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
            />
          </div>

          <select
            value={gatewayFilter}
            onChange={(e) =>
              setGatewayFilter(e.target.value as 'all' | PaymentGatewayId)
            }
            aria-label="Filter by payment gateway"
            className="h-9 rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#131A22] px-3 text-[13px] text-[#111827] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
          >
            <option value="all">All Gateways</option>
            {gateways.map((gw) => (
              <option key={gw.id} value={gw.id}>
                {GATEWAY_SHORT_LABELS[gw.id]}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]'
                  : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8]'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('board')}
              aria-label="Kitchen board view"
              className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                viewMode === 'board'
                  ? 'bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]'
                  : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Kitchen Tablet Board View */}
      {viewMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {boardColumns.map((status) => {
            const colOrders = filteredOrders.filter((o) => o.status === status);
            const meta = ORDER_STATUS_META[status];
            return (
              <div
                key={status}
                className="flex flex-col rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden"
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C]">
                  <span className={`text-[13px] font-semibold ${meta.textClass}`}>
                    {meta.label}
                  </span>
                  <span className="font-mono text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {colOrders.length}
                  </span>
                </div>

                <div className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B] flex-1">
                  {colOrders.length === 0 ? (
                    <p className="px-4 py-8 text-center text-[13px] text-[#64748B] dark:text-[#94A3B8]">
                      No orders in {meta.label.toLowerCase()}
                    </p>
                  ) : (
                    colOrders.map((order) => (
                      <div key={order.id} className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <button
                              type="button"
                              onClick={() => onSelectOrder(order)}
                              className="font-mono text-[14px] font-semibold text-[#111827] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#2DD4BF]"
                            >
                              {order.id}
                            </button>
                            <p className="text-[12px] text-[#525B68] dark:text-[#94A3B8]">
                              {order.studentName} · {order.pickupWindow}
                            </p>
                          </div>
                          <span className="font-mono text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                            {formatRelativeTime(order.createdAt, nowTs)}
                          </span>
                        </div>

                        <ul className="space-y-1 text-[13px] text-[#334155] dark:text-[#CBD5E1]">
                          {order.items.map((item) => (
                            <li
                              key={`${order.id}-${item.menuItemId}`}
                              className="flex justify-between gap-2"
                            >
                              <span className="truncate">
                                {item.quantity}× {item.name}
                              </span>
                            </li>
                          ))}
                        </ul>

                        {order.specialInstructions && (
                          <p className="text-[12px] italic text-[#64748B] dark:text-[#94A3B8]">
                            Note: {order.specialInstructions}
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="font-mono text-[12px] font-medium text-[#111827] dark:text-[#F1F5F9] tabular-nums">
                            {formatCurrency(order.total)} · {GATEWAY_SHORT_LABELS[order.gatewayId]}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {meta.nextStatus && (
                              <button
                                type="button"
                                onClick={() => onUpdateStatus(order.id, meta.nextStatus!)}
                                className="rounded-md bg-[#0F766E] px-2.5 py-1.5 text-[12px] font-medium text-white"
                              >
                                {meta.nextLabel}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenReceipt(order)}
                              className="rounded-md border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-2.5 py-1.5 text-[12px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F0FDFA] dark:hover:bg-[#102927]"
                            >
                              View
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* High-Density Table View */
        <section className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden">
          {filteredOrders.length === 0 ? (
            <div className="px-6 py-16 text-center space-y-3">
              <p className="text-[15px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
                {orders.length === 0 ? 'No orders yet' : 'No matching student orders'}
              </p>
              <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8]">
                {orders.length === 0
                  ? 'New student orders will appear here.'
                  : 'Try changing the status or search filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-3 pl-5 pr-3">Order ID</th>
                    <th className="py-3 px-3">Student</th>
                    <th className="py-3 px-3 hidden md:table-cell">Items</th>
                    <th className="py-3 px-3 hidden lg:table-cell">Hall / Channel</th>
                    <th className="py-3 px-3">Payment</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Total</th>
                    <th className="py-3 pl-3 pr-5 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B] text-[13px]">
                  {filteredOrders.map((order) => {
                    const meta = ORDER_STATUS_META[order.status];
                    return (
                      <tr
                        key={order.id}
                        className="hover:bg-[#F8FAFC] dark:hover:bg-[#17202A] transition-colors"
                      >
                        <td className="py-3 pl-5 pr-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectOrder(order)}
                            className="font-mono font-semibold text-[#111827] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#2DD4BF]"
                          >
                            {order.id}
                          </button>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                            {formatTime(order.createdAt)} · {order.pickupWindow}
                          </p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <p className="font-medium text-[#111827] dark:text-[#F1F5F9]">
                            {order.studentName}
                          </p>
                          <p className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            {order.studentId}
                          </p>
                        </td>
                        <td className="py-3 px-3 hidden md:table-cell max-w-[240px]">
                          <p className="truncate text-[#334155] dark:text-[#CBD5E1]">
                            {order.items
                              .map((i) => `${i.quantity}× ${i.name}`)
                              .join(', ')}
                          </p>
                        </td>
                        <td className="py-3 px-3 hidden lg:table-cell whitespace-nowrap text-[#525B68] dark:text-[#94A3B8]">
                          <p>{order.hall}</p>
                          <p className="text-[11px]">{order.channel}</p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <p className="font-medium text-[#111827] dark:text-[#F1F5F9]">
                            {GATEWAY_SHORT_LABELS[order.gatewayId]}
                          </p>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            {order.paymentStatus}
                          </p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`text-[12px] font-semibold ${meta.textClass}`}>
                            {meta.label}
                          </span>
                          {meta.nextStatus && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(order.id, meta.nextStatus!)}
                              className="ml-2 rounded-md border border-[#0F766E]/30 px-2 py-1 text-[11px] font-medium text-[#0F766E] dark:text-[#2DD4BF]"
                            >
                              {meta.nextLabel}
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-medium text-[#111827] dark:text-[#F1F5F9] tabular-nums whitespace-nowrap">
                          {formatCurrency(order.total)}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(order)}
                            className="rounded-md border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-2.5 py-1.5 text-[12px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F0FDFA] dark:hover:bg-[#102927]"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

interface OrderDetailDrawerProps {
  order: StudentOrder | null;
  onClose: () => void;
  onOpenReceipt: (order: StudentOrder) => void;
  onUpdateStatus: (orderId: string, status: OrderStatus) => void;
}

export function OrderDetailDrawer({
  order,
  onClose,
  onOpenReceipt,
  onUpdateStatus,
}: OrderDetailDrawerProps) {
  if (!order) return null;
  const meta = ORDER_STATUS_META[order.status];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-[#0C1116]/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Order ${order.id} details`}
        className="relative z-10 flex h-full w-full max-w-[440px] flex-col bg-white dark:bg-[#131A22] border-l border-[#E5E7EB] dark:border-[#232E3B] shadow-2xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E7EB] dark:border-[#232E3B]">
          <div>
            <p className="font-mono text-[16px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
              {order.id}
            </p>
            <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              {formatTime(order.createdAt)} · {order.hall} · {order.channel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order drawer"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#1A232E]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-[#E5E7EB] dark:border-[#232E3B]">
            <div>
              <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                Fulfillment Status
              </p>
              <p className={`mt-0.5 text-[15px] font-semibold ${meta.textClass}`}>
                {meta.label}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                Pickup Window
              </p>
              <p className="mt-0.5 font-mono text-[14px] font-medium text-[#111827] dark:text-[#F1F5F9]">
                {order.pickupWindow}
              </p>
            </div>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold text-[#111827] dark:text-[#F1F5F9] mb-2">
              Student
            </h3>
            <p className="text-[14px] font-medium text-[#111827] dark:text-[#F1F5F9]">
              {order.studentName}
            </p>
            <p className="font-mono text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              ID: {order.studentId}
            </p>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold text-[#111827] dark:text-[#F1F5F9] mb-2">
              Items Ordered
            </h3>
            <ul className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B] border-y border-[#E5E7EB] dark:border-[#232E3B]">
              {order.items.map((item) => (
                <li
                  key={`${order.id}-${item.menuItemId}`}
                  className="flex items-center justify-between py-2.5 text-[13px]"
                >
                  <span className="text-[#1F2937] dark:text-[#E2E8F0]">
                    <span className="font-mono font-medium mr-2">
                      {item.quantity}×
                    </span>
                    {item.name}
                  </span>
                  <span className="font-mono text-[#111827] dark:text-[#F1F5F9] tabular-nums">
                    {formatCurrency(item.unitPrice * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>
            {order.specialInstructions && (
              <p className="mt-2.5 text-[12px] text-[#525B68] dark:text-[#94A3B8]">
                Kitchen note: {order.specialInstructions}
              </p>
            )}
          </div>

          <div className="space-y-1.5 text-[13px]">
            <div className="flex justify-between text-[#525B68] dark:text-[#94A3B8]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(order.subtotal)}
              </span>
            </div>
            {order.discount > 0 && (
              <div className="flex justify-between text-[#059669] dark:text-[#34D399]">
                <span>Student Discount</span>
                <span className="font-mono tabular-nums">
                  −{formatCurrency(order.discount)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[#525B68] dark:text-[#94A3B8]">
              <span>Tax (6%)</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(order.tax)}
              </span>
            </div>
            {order.tip > 0 && (
              <div className="flex justify-between text-[#525B68] dark:text-[#94A3B8]">
                <span>Tip</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(order.tip)}
                </span>
              </div>
            )}
            <div className="flex justify-between pt-2 border-t border-[#E5E7EB] dark:border-[#232E3B] text-[15px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
              <span>Total Paid</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(order.total)}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C] p-4 space-y-1.5 text-[12px]">
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-[#94A3B8]">Gateway</span>
              <span className="font-medium text-[#111827] dark:text-[#F1F5F9]">
                {GATEWAY_SHORT_LABELS[order.gatewayId]}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-[#94A3B8]">Status</span>
              <span className="font-medium text-[#111827] dark:text-[#F1F5F9]">
                {order.paymentStatus}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-[#94A3B8]">Reference</span>
              <span className="font-mono text-[#111827] dark:text-[#F1F5F9]">
                {order.paymentRef}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-[#94A3B8]">Processing Fee</span>
              <span className="font-mono text-[#111827] dark:text-[#F1F5F9] tabular-nums">
                {formatCurrency(order.gatewayFee)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-[#E5E7EB] dark:border-[#232E3B] no-print">
          {meta.nextStatus && (
            <button
              type="button"
              onClick={() => onUpdateStatus(order.id, meta.nextStatus!)}
              className="flex h-10 items-center justify-center rounded-lg bg-[#0F766E] px-3.5 text-[13px] font-medium text-white"
            >
              {meta.nextLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenReceipt(order)}
            className="flex h-10 items-center justify-center rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] px-3.5 text-[13px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F0FDFA] dark:hover:bg-[#102927]"
          >
            View Receipt
          </button>
        </div>
      </aside>
    </div>
  );
}

interface ReceiptModalProps {
  order: StudentOrder | null;
  onClose: () => void;
}

export function ReceiptModal({ order, onClose }: ReceiptModalProps) {
  if (!order) return null;
  const meta = ORDER_STATUS_META[order.status];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 bg-[#0C1116]/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-label="Close receipt"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Receipt for ${order.id}`}
        className="relative z-10 flex max-h-[calc(100vh-32px)] w-full max-w-[620px] flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-2xl dark:border-[#232E3B] dark:bg-[#131A22]"
      >
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4 dark:border-[#232E3B]">
          <div>
            <p className="font-display text-[18px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
              Receipt
            </p>
            <p className="font-mono text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              {order.id}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#1A232E]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          <div className="mx-auto max-w-[520px] rounded-lg border border-[#E5E7EB] bg-white p-6 text-[#111827] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]">
            <div className="text-center">
              <p className="font-display text-[22px] font-bold">PreDine</p>
              <p className="mt-1 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                {formatTime(order.createdAt)} · {order.hall}
              </p>
            </div>

            <div className="mt-5 flex justify-between border-y border-[#E5E7EB] py-3 text-[13px] dark:border-[#2A3644]">
              <div>
                <p className="font-mono font-semibold">{order.id}</p>
                <p className="mt-1 text-[#64748B] dark:text-[#94A3B8]">{order.studentName}</p>
              </div>
              <div className="text-right">
                <p className={`font-semibold ${meta.textClass}`}>{meta.label}</p>
                <p className="mt-1 text-[#64748B] dark:text-[#94A3B8]">{order.pickupWindow}</p>
              </div>
            </div>

            <div className="mt-4 divide-y divide-[#E5E7EB] dark:divide-[#2A3644]">
              {order.items.map((item) => (
                <div
                  key={`${order.id}-${item.menuItemId}`}
                  className="flex justify-between gap-4 py-2.5 text-[13px]"
                >
                  <span>
                    <span className="mr-2 font-mono">{item.quantity}×</span>
                    {item.name}
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(item.unitPrice * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-2 border-t border-[#E5E7EB] pt-4 text-[13px] dark:border-[#2A3644]">
              <div className="flex justify-between text-[#64748B] dark:text-[#94A3B8]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatCurrency(order.subtotal)}</span>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between text-[#059669] dark:text-[#34D399]">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">-{formatCurrency(order.discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-[#64748B] dark:text-[#94A3B8]">
                <span>Tax</span>
                <span className="font-mono tabular-nums">{formatCurrency(order.tax)}</span>
              </div>
              {order.tip > 0 && (
                <div className="flex justify-between text-[#64748B] dark:text-[#94A3B8]">
                  <span>Tip</span>
                  <span className="font-mono tabular-nums">{formatCurrency(order.tip)}</span>
                </div>
              )}
              <div className="flex justify-between pt-3 text-[16px] font-semibold">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatCurrency(order.total)}</span>
              </div>
            </div>

            <div className="mt-5 border-t border-dashed border-[#CBD5E1] pt-4 text-[12px] dark:border-[#334155]">
              <div className="flex justify-between">
                <span className="text-[#64748B] dark:text-[#94A3B8]">Payment</span>
                <span>{GATEWAY_SHORT_LABELS[order.gatewayId]} · {order.paymentStatus}</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span className="text-[#64748B] dark:text-[#94A3B8]">Reference</span>
                <span className="font-mono">{order.paymentRef}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-[#E5E7EB] px-6 py-4 dark:border-[#232E3B] no-print">
          <button
            type="button"
            onClick={() => downloadReceipt(order)}
            className="flex h-10 items-center justify-center rounded-lg bg-[#0F766E] px-4 text-[13px] font-semibold text-white hover:bg-[#0D645D] dark:bg-[#14B8A6] dark:text-[#08201E] dark:hover:bg-[#2DD4BF]"
          >
            Download Receipt
          </button>
        </div>
      </section>
    </div>
  );
}
