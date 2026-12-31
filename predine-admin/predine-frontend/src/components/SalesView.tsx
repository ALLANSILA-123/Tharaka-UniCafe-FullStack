import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { MenuItem, PaymentGateway, PaymentGatewayId, StudentOrder } from '../types';
import {
  exportOrdersToCsv,
  formatCurrency,
  formatTime,
  GATEWAY_SHORT_LABELS,
} from '../utils/format';

interface SalesViewProps {
  orders: StudentOrder[];
  menuItems: MenuItem[];
  gateways: PaymentGateway[];
  onSelectOrder: (order: StudentOrder) => void;
  onExported: () => void;
}

export function SalesView({
  orders,
  menuItems,
  gateways,
  onSelectOrder,
  onExported,
}: SalesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [gatewayFilter, setGatewayFilter] = useState<'all' | PaymentGatewayId>('all');

  const settledOrders = useMemo(
    () => orders.filter((o) => o.status !== 'cancelled'),
    [orders],
  );
  const cancelledOrders = useMemo(
    () => orders.filter((o) => o.status === 'cancelled'),
    [orders],
  );

  const summary = useMemo(() => {
    const gross = settledOrders.reduce((s, o) => s + o.total, 0);
    const fees = settledOrders.reduce((s, o) => s + o.gatewayFee, 0);
    const tax = settledOrders.reduce((s, o) => s + o.tax, 0);
    const net = gross - fees;
    return { gross, fees, tax, net };
  }, [settledOrders]);

  const categoryRevenue = useMemo(() => {
    const map = new Map<string, { category: string; units: number; revenue: number }>();
    menuItems.forEach((item) => {
      const current = map.get(item.category) ?? {
        category: item.category,
        units: 0,
        revenue: 0,
      };
      current.units += item.soldToday;
      current.revenue += item.soldToday * item.price;
      map.set(item.category, current);
    });
    const list = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
    const maxRev = Math.max(...list.map((c) => c.revenue), 1);
    return list.map((c) => ({ ...c, pct: (c.revenue / maxRev) * 100 }));
  }, [menuItems]);

  const gatewaySummary = useMemo(() => {
    return gateways.map((gw) => {
      const gwOrders = settledOrders.filter((o) => o.gatewayId === gw.id);
      const gross = gwOrders.reduce((s, o) => s + o.total, 0);
      const fees = gwOrders.reduce((s, o) => s + o.gatewayFee, 0);
      return {
        id: gw.id,
        name: gw.name,
        count: gwOrders.length,
        gross,
        fees,
        net: gross - fees,
        schedule: gw.settlementSchedule,
      };
    });
  }, [gateways, settledOrders]);

  const filteredLedger = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (gatewayFilter !== 'all' && order.gatewayId !== gatewayFilter) return false;
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.studentName.toLowerCase().includes(q) ||
        order.paymentRef.toLowerCase().includes(q)
      );
    });
  }, [orders, gatewayFilter, searchQuery]);

  const handleExport = () => {
    exportOrdersToCsv(
      filteredLedger,
      `predine-daily-sales-${new Date().toISOString().slice(0, 10)}.csv`,
    );
    onExported();
  };

  return (
    <div className="space-y-6">
      {/* Financial KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7EB] dark:divide-[#232E3B] rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden">
        <div className="p-5 sm:border-b xl:border-b-0 border-[#E5E7EB] dark:border-[#232E3B]">
          <p className="text-[13px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Gross Captured (Session)
          </p>
          <p className="mt-2 font-mono text-[26px] font-semibold leading-none text-[#111827] dark:text-[#F1F5F9] tabular-nums">
            {formatCurrency(summary.gross)}
          </p>
          <p className="mt-2 text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {settledOrders.length} settled transactions
          </p>
        </div>
        <div className="p-5 sm:border-b xl:border-b-0 border-[#E5E7EB] dark:border-[#232E3B]">
          <p className="text-[13px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Gateway Fees
          </p>
          <p className="mt-2 font-mono text-[26px] font-semibold leading-none text-[#111827] dark:text-[#F1F5F9] tabular-nums">
            {formatCurrency(summary.fees)}
          </p>
          <p className="mt-2 text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {summary.gross > 0
              ? `${((summary.fees / summary.gross) * 100).toFixed(2)}% effective rate`
              : '0.00% effective rate'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-[13px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Net Settlement
          </p>
          <p className="mt-2 font-mono text-[26px] font-semibold leading-none text-[#0F766E] dark:text-[#2DD4BF] tabular-nums">
            {formatCurrency(summary.net)}
          </p>
          <p className="mt-2 text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            Includes {formatCurrency(summary.tax)} sales tax
          </p>
        </div>
        <div className="p-5">
          <p className="text-[13px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Cancelled Orders
          </p>
          <p className="mt-2 font-mono text-[26px] font-semibold leading-none text-[#111827] dark:text-[#F1F5F9] tabular-nums">
            {cancelledOrders.length}
          </p>
          <p className="mt-2 text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            Orders with cancelled status
          </p>
        </div>
      </section>

      {/* Split: Category Performance + Gateway Settlement */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-5 sm:p-6">
          <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
            Revenue by Category
          </h2>
          <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8] mb-5">
            Based on today&apos;s unit sales across menu stations
          </p>

          <div className="space-y-4">
            {categoryRevenue.length === 0 && (
              <p className="py-8 text-center text-[13px] text-[#64748B] dark:text-[#94A3B8]">
                No menu sales yet
              </p>
            )}
            {categoryRevenue.map((row) => (
              <div key={row.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium text-[#111827] dark:text-[#F1F5F9]">
                    {row.category}
                  </span>
                  <span className="font-mono text-[12px] text-[#525B68] dark:text-[#94A3B8] tabular-nums">
                    {row.units} sold · {formatCurrency(row.revenue)}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#F1F5F9] dark:bg-[#1E2733] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0F766E] dark:bg-[#14B8A6]"
                    style={{ width: `${Math.max(row.pct, 3)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-[#E5E7EB] dark:border-[#232E3B]">
            <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
              Settlement by Gateway
            </h2>
            <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              Gross receipts, processing fees, and net payout
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-2.5 pl-5 pr-3">Gateway</th>
                  <th className="py-2.5 px-3 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-right">Gross</th>
                  <th className="py-2.5 px-3 text-right">Fees</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B] text-[13px]">
                {gatewaySummary.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-[#64748B] dark:text-[#94A3B8]">
                      No gateway data yet
                    </td>
                  </tr>
                ) : gatewaySummary.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pl-5 pr-3">
                      <p className="font-medium text-[#111827] dark:text-[#F1F5F9] whitespace-nowrap">
                        {GATEWAY_SHORT_LABELS[row.id]}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                        {row.schedule}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525B68] dark:text-[#94A3B8]">
                      {row.count}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111827] dark:text-[#F1F5F9]">
                      {formatCurrency(row.gross)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                      {formatCurrency(row.fees)}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right font-mono font-medium tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">
                      {formatCurrency(row.net)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Transaction Ledger Table */}
      <section className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between px-5 sm:px-6 py-4 border-b border-[#E5E7EB] dark:border-[#232E3B]">
          <div>
            <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
              Daily Transaction Ledger
            </h2>
            <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              {filteredLedger.length} records shown
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Order, ref, or student"
                aria-label="Search transactions"
                className="h-9 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-[#F8FAFC] dark:bg-[#0F151C] pl-9 pr-3 text-[13px] text-[#111827] dark:text-[#F1F5F9]"
              />
            </div>

            <select
              value={gatewayFilter}
              onChange={(e) =>
                setGatewayFilter(e.target.value as 'all' | PaymentGatewayId)
              }
              aria-label="Filter transactions by gateway"
              className="h-9 rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-[#F8FAFC] dark:bg-[#0F151C] px-3 text-[13px] text-[#111827] dark:text-[#F1F5F9]"
            >
              <option value="all">All Gateways</option>
              {gateways.map((gw) => (
                <option key={gw.id} value={gw.id}>
                  {GATEWAY_SHORT_LABELS[gw.id]}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExport}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 text-[12px] font-medium text-[#111827] dark:text-[#F1F5F9] hover:bg-[#F3F4F6] dark:hover:bg-[#1A232E] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                <th className="py-3 pl-5 sm:pl-6 pr-3">Reference</th>
                <th className="py-3 px-3">Order</th>
                <th className="py-3 px-3 hidden sm:table-cell">Student</th>
                <th className="py-3 px-3">Gateway</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Fee</th>
                <th className="py-3 pl-3 pr-5 sm:pr-6 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B] text-[13px]">
              {filteredLedger.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-[#64748B] dark:text-[#94A3B8]">
                    {orders.length === 0 ? 'No transactions yet' : 'No transactions match this filter'}
                  </td>
                </tr>
              ) : filteredLedger.map((order) => (
                <tr
                  key={order.id}
                  onClick={() => onSelectOrder(order)}
                  className="cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#17202A] transition-colors"
                >
                  <td className="py-3 pl-5 sm:pl-6 pr-3 font-mono text-[12px] text-[#334155] dark:text-[#CBD5E1] whitespace-nowrap">
                    {order.paymentRef}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className="font-mono font-medium text-[#111827] dark:text-[#F1F5F9]">
                      {order.id}
                    </span>
                    <span className="ml-2 text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                      {formatTime(order.createdAt)}
                    </span>
                  </td>
                  <td className="py-3 px-3 hidden sm:table-cell text-[#111827] dark:text-[#F1F5F9] whitespace-nowrap">
                    {order.studentName}
                  </td>
                  <td className="py-3 px-3 text-[#525B68] dark:text-[#94A3B8] whitespace-nowrap">
                    {GATEWAY_SHORT_LABELS[order.gatewayId]}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span
                      className={`text-[12px] font-medium ${
                        order.paymentStatus === 'Paid'
                          ? 'text-[#059669] dark:text-[#34D399]'
                          : 'text-[#B45309] dark:text-[#FBBF24]'
                      }`}
                    >
                      {order.paymentStatus}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
                    {formatCurrency(order.gatewayFee)}
                  </td>
                  <td className="py-3 pl-3 pr-5 sm:pr-6 text-right font-mono font-medium text-[#111827] dark:text-[#F1F5F9] tabular-nums whitespace-nowrap">
                    {formatCurrency(order.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
