import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  HourlyPoint,
  MenuItem,
  NavView,
  StudentOrder,
  Timeframe,
} from '../types';
import {
  formatCompactCurrency,
  formatCurrency,
  formatRelativeTime,
  GATEWAY_SHORT_LABELS,
  ORDER_STATUS_META,
} from '../utils/format';

interface OverviewViewProps {
  orders: StudentOrder[];
  menuItems: MenuItem[];
  onSelectOrder: (order: StudentOrder) => void;
  onNavigate: (view: NavView) => void;
  nowTs: number;
}

export function OverviewView({
  orders,
  menuItems,
  onSelectOrder,
  onNavigate,
  nowTs,
}: OverviewViewProps) {
  const [timeframe, setTimeframe] = useState<Timeframe>('today');
  const [chartMetric, setChartMetric] = useState<'revenue' | 'orders'>('revenue');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const livePaidOrders = useMemo(
    () => orders.filter((o) => o.status !== 'cancelled'),
    [orders],
  );

  const metrics = useMemo(() => {
    const periodStart = new Date(nowTs);
    periodStart.setHours(0, 0, 0, 0);
    periodStart.setDate(
      periodStart.getDate() - (timeframe === 'today' ? 0 : timeframe === '7d' ? 6 : 29),
    );
    const periodOrders = livePaidOrders.filter(
      (order) => new Date(order.createdAt).getTime() >= periodStart.getTime(),
    );
    const totalRevenue = periodOrders.reduce((sum, order) => sum + order.total, 0);
    const totalOrders = periodOrders.length;
    const avgOrder = totalOrders > 0 ? totalRevenue / totalOrders : 0;
    const avgPrep =
      totalOrders > 0
        ? periodOrders.reduce((sum, order) => sum + order.prepMinutes, 0) / totalOrders
        : 0;

    return {
      totalRevenue,
      totalOrders,
      avgOrder,
      avgPrep,
      revDelta: '0.0%',
      ordDelta: '0.0%',
    };
  }, [livePaidOrders, timeframe, nowTs]);

  const series: HourlyPoint[] = useMemo(() => {
    const bucketCount = timeframe === 'today' ? 12 : timeframe === '7d' ? 7 : 5;
    const periodStart = new Date(nowTs);
    periodStart.setHours(0, 0, 0, 0);
    periodStart.setDate(periodStart.getDate() - (timeframe === 'today' ? 0 : timeframe === '7d' ? 6 : 29));
    const points: HourlyPoint[] = Array.from({ length: bucketCount }, (_, index) => {
      const date = new Date(periodStart);
      if (timeframe === 'today') {
        date.setHours(7 + index);
        return {
          label: date.toLocaleTimeString('en-US', { hour: 'numeric' }),
          revenue: 0,
          orders: 0,
        };
      }
      if (timeframe === '7d') {
        date.setDate(date.getDate() + index);
        return {
          label: date.toLocaleDateString('en-US', { weekday: 'short' }),
          revenue: 0,
          orders: 0,
        };
      }
      return { label: `Wk ${index + 1}`, revenue: 0, orders: 0 };
    });

    livePaidOrders.forEach((order) => {
      const orderDate = new Date(order.createdAt);
      if (Number.isNaN(orderDate.getTime()) || orderDate < periodStart) return;

      let index: number;
      if (timeframe === 'today') {
        if (orderDate.toDateString() !== periodStart.toDateString()) return;
        index = orderDate.getHours() - 7;
        if (index < 0 || index >= points.length) return;
      } else {
        const dayOffset = Math.floor(
          (new Date(orderDate.getFullYear(), orderDate.getMonth(), orderDate.getDate()).getTime()
            - periodStart.getTime()) / 86400000,
        );
        index = timeframe === '7d' ? dayOffset : Math.min(4, Math.floor(dayOffset / 7));
        if (index < 0 || index >= points.length) return;
      }

      points[index].revenue += order.total;
      points[index].orders += 1;
    });

    return points;
  }, [timeframe, livePaidOrders, nowTs]);

  const activeQueue = useMemo(
    () =>
      orders
        .filter((o) =>
          o.status === 'pending' || o.status === 'preparing' || o.status === 'ready',
        )
        .slice(0, 6),
    [orders],
  );

  const gatewayBreakdown = useMemo(() => {
    const totals = new Map<string, { label: string; amount: number; count: number }>();
    Object.entries(GATEWAY_SHORT_LABELS).forEach(([id, label]) => {
      totals.set(id, { label, amount: 0, count: 0 });
    });

    livePaidOrders.forEach((o) => {
      const entry = totals.get(o.gatewayId);
      if (entry) {
        entry.amount += o.total;
        entry.count += 1;
      }
    });

    const list = Array.from(totals.values()).sort((a, b) => b.amount - a.amount);
    const grandTotal = list.reduce((s, item) => s + item.amount, 0);
    return list.map((item) => ({
      ...item,
      share: grandTotal > 0 ? (item.amount / grandTotal) * 100 : 0,
    }));
  }, [livePaidOrders]);

  const topItems = useMemo(
    () =>
      [...menuItems]
        .sort((a, b) => b.soldToday - a.soldToday)
        .slice(0, 5),
    [menuItems],
  );

  // SVG Area/Line chart coordinates
  const chartW = 720;
  const chartH = 228;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const maxVal = Math.max(
    ...series.map((d) => (chartMetric === 'revenue' ? d.revenue : d.orders)),
    10,
  );
  const yCeiling = Math.ceil(maxVal / 100) * 100 || Math.ceil(maxVal * 1.15);

  const points = series.map((d, i) => {
    const value = chartMetric === 'revenue' ? d.revenue : d.orders;
    const x =
      series.length > 1
        ? padL + (i / (series.length - 1)) * plotW
        : padL + plotW / 2;
    const y = padT + plotH - (value / yCeiling) * plotH;
    return { x, y, value, ...d };
  });

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yCeiling * t));
  const hoveredPoint =
    hoveredIndex !== null && points[hoveredIndex] ? points[hoveredIndex] : null;

  const openOrderCount = orders.filter(
    (o) => o.status === 'pending' || o.status === 'preparing' || o.status === 'ready',
  ).length;
  const lowStockCount = menuItems.filter((i) => i.stock <= i.lowStockThreshold).length;

  return (
    <div className="space-y-6">
      {/* Page Toolbar: Timeframe + Manual Order Entry */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            Orders and inventory change only when you update them.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented Timeframe Filter */}
          <div
            role="tablist"
            aria-label="Analytics timeframe"
            className="inline-flex items-center rounded-lg border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-1"
          >
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={timeframe === tab.id}
                onClick={() => setTimeframe(tab.id)}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tab.id
                    ? 'bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]'
                    : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

        </div>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <section
        aria-label="Key metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7EB] dark:divide-[#232E3B] rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden"
      >
        <div className="p-5 sm:border-b xl:border-b-0 border-[#E5E7EB] dark:border-[#232E3B]">
          <p className="text-[13px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Gross Sales ({timeframe === 'today' ? 'Today' : timeframe === '7d' ? '7 Days' : '30 Days'})
          </p>
          <p className="mt-2 font-mono text-[28px] font-semibold leading-none tracking-tight text-[#111827] dark:text-[#F1F5F9] tabular-nums">
            {formatCurrency(metrics.totalRevenue)}
          </p>
          <p className="mt-2 text-[12px] text-[#059669] dark:text-[#34D399] tabular-nums">
            {metrics.revDelta} vs prior period
          </p>
        </div>

        <div className="p-5 sm:border-b xl:border-b-0 border-[#E5E7EB] dark:border-[#232E3B]">
          <p className="text-[13px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Student Orders
          </p>
          <p className="mt-2 font-mono text-[28px] font-semibold leading-none tracking-tight text-[#111827] dark:text-[#F1F5F9] tabular-nums">
            {metrics.totalOrders.toLocaleString()}
          </p>
          <p className="mt-2 text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            <span className="text-[#059669] dark:text-[#34D399]">{metrics.ordDelta}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{openOrderCount} active now</span>
          </p>
        </div>

        <div className="p-5">
          <p className="text-[13px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Average Order Value
          </p>
          <p className="mt-2 font-mono text-[28px] font-semibold leading-none tracking-tight text-[#111827] dark:text-[#F1F5F9] tabular-nums">
            {formatCurrency(metrics.avgOrder)}
          </p>
          <p className="mt-2 text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            Across the active Kenyan payment gateways
          </p>
        </div>

        <div className="p-5">
          <p className="text-[13px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Avg Kitchen Prep
          </p>
          <p className="mt-2 font-mono text-[28px] font-semibold leading-none tracking-tight text-[#111827] dark:text-[#F1F5F9] tabular-nums">
            {metrics.avgPrep.toFixed(1)} min
          </p>
          <p className="mt-2 text-[12px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            <span className={lowStockCount > 0 ? 'text-[#B45309] dark:text-[#FBBF24]' : ''}>
              {lowStockCount} low-stock {lowStockCount === 1 ? 'item' : 'items'}
            </span>
          </p>
        </div>
      </section>

      {/* Main Analytics Split: Revenue Curve + Payment Gateway Share */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Interactive Revenue & Volume Chart */}
        <section className="xl:col-span-2 rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
            <div>
              <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
                {timeframe === 'today'
                  ? 'Hourly Sales Pace'
                  : timeframe === '7d'
                    ? 'Daily Sales Trend'
                    : 'Weekly Sales Trend'}
              </h2>
              <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                {hoveredPoint
                  ? `${hoveredPoint.label}: ${
                      chartMetric === 'revenue'
                        ? formatCurrency(hoveredPoint.revenue)
                        : `${hoveredPoint.orders} orders`
                    }`
                  : 'Hover across the chart to inspect exact figures'}
              </p>
            </div>

            <div className="inline-flex items-center rounded-lg border border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C] p-1 self-start">
              <button
                type="button"
                onClick={() => setChartMetric('revenue')}
                className={`rounded-md px-3 py-1 text-[12px] font-medium transition-colors whitespace-nowrap ${
                  chartMetric === 'revenue'
                    ? 'bg-white text-[#111827] shadow-xs dark:bg-[#1D2733] dark:text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Revenue
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('orders')}
                className={`rounded-md px-3 py-1 text-[12px] font-medium transition-colors whitespace-nowrap ${
                  chartMetric === 'orders'
                    ? 'bg-white text-[#111827] shadow-xs dark:bg-[#1D2733] dark:text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Orders
              </button>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full min-w-[460px] h-auto select-none"
              role="img"
              aria-label="Sales analytics line chart"
              onMouseLeave={() => setHoveredIndex(null)}
            >
              <defs>
                <linearGradient id="predineAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0F766E" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#0F766E" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Grid Lines */}
              {yTicks.map((tick) => {
                const y = padT + plotH - (tick / yCeiling) * plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={padL}
                      x2={chartW - padR}
                      y1={y}
                      y2={y}
                      className="stroke-[#E5E7EB] dark:stroke-[#232E3B]"
                      strokeWidth="1"
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 10}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-[#64748B] dark:fill-[#94A3B8] font-mono text-[10px]"
                    >
                      {chartMetric === 'revenue'
                        ? formatCompactCurrency(tick)
                        : tick.toLocaleString()}
                    </text>
                  </g>
                );
              })}

              {/* Area + Line */}
              <path d={areaPath} fill="url(#predineAreaFill)" />
              <path
                d={linePath}
                fill="none"
                className="stroke-[#0F766E] dark:stroke-[#2DD4BF]"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Hover Guide */}
              {hoveredPoint && (
                <line
                  x1={hoveredPoint.x}
                  x2={hoveredPoint.x}
                  y1={padT}
                  y2={padT + plotH}
                  className="stroke-[#0F766E]/35 dark:stroke-[#2DD4BF]/35"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
              )}

              {/* Data Points + Interactive Hit Bands */}
              {points.map((pt, i) => {
                const isActive = hoveredIndex === i;
                const bandW =
                  points.length > 1 ? plotW / (points.length - 1) : plotW;
                return (
                  <g
                    key={pt.label}
                    onMouseEnter={() => setHoveredIndex(i)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={pt.x - bandW / 2}
                      y={padT}
                      width={bandW}
                      height={plotH + padB}
                      fill="transparent"
                    />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 5.5 : 3}
                      className={`${
                        isActive
                          ? 'fill-[#0F766E] dark:fill-[#2DD4BF]'
                          : 'fill-white dark:fill-[#131A22]'
                      } stroke-[#0F766E] dark:stroke-[#2DD4BF]`}
                      strokeWidth="2"
                    />
                    <text
                      x={pt.x}
                      y={chartH - 10}
                      textAnchor="middle"
                      className={`font-sans text-[11px] ${
                        isActive
                          ? 'fill-[#111827] dark:fill-[#F1F5F9] font-semibold'
                          : 'fill-[#64748B] dark:fill-[#94A3B8]'
                      }`}
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}

              {/* Tooltip */}
              {hoveredPoint && (
                <g
                  transform={`translate(${Math.min(
                    Math.max(hoveredPoint.x - 58, padL),
                    chartW - padR - 116,
                  )}, ${Math.max(hoveredPoint.y - 46, 4)})`}
                  className="pointer-events-none"
                >
                  <rect
                    width="116"
                    height="36"
                    rx="6"
                    className="fill-[#111827] dark:fill-[#F1F5F9]"
                  />
                  <text
                    x="58"
                    y="15"
                    textAnchor="middle"
                    className="fill-[#CBD5E1] dark:fill-[#475569] font-sans text-[10px]"
                  >
                    {hoveredPoint.label}
                  </text>
                  <text
                    x="58"
                    y="29"
                    textAnchor="middle"
                    className="fill-white dark:fill-[#0F172A] font-mono text-[11px] font-semibold"
                  >
                    {chartMetric === 'revenue'
                      ? formatCurrency(hoveredPoint.revenue)
                      : `${hoveredPoint.orders} orders`}
                  </text>
                </g>
              )}
            </svg>
          </div>
        </section>

        {/* Payment Gateway Mix */}
        <section className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
                Payment Share
              </h2>
              <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                Active session breakdown
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('gateways')}
              className="text-[12px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline whitespace-nowrap"
            >
              Manage
            </button>
          </div>

          <div className="flex-1 space-y-3.5">
            {gatewayBreakdown.map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium text-[#1F2937] dark:text-[#E2E8F0]">
                    {item.label}
                  </span>
                  <span className="font-mono text-[12px] text-[#525B68] dark:text-[#94A3B8] tabular-nums">
                    {formatCurrency(item.amount)} · {item.share.toFixed(0)}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9] dark:bg-[#1E2733]">
                  <div
                    className="h-full rounded-full bg-[#0F766E] dark:bg-[#14B8A6] transition-all duration-300"
                    style={{ width: `${Math.max(item.share, item.amount > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

        </section>
      </div>

      {/* Bottom Split: Live Incoming Queue + Top Menu Items */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Live Order Queue Snapshot */}
        <section className="xl:col-span-2 rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden">
          <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#E5E7EB] dark:border-[#232E3B]">
            <div>
              <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
                Active Student Queue
              </h2>
              <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                {activeQueue.length} orders waiting for kitchen or pickup handoff
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="flex items-center gap-1 text-[13px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline whitespace-nowrap"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {activeQueue.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-[14px] font-medium text-[#111827] dark:text-[#F1F5F9]">
                All student orders are caught up
              </p>
              <p className="mt-1 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
                New orders from mobile, kiosk, or counter POS will appear here live.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-2.5 pl-5 sm:pl-6 pr-3">Order</th>
                    <th className="py-2.5 px-3">Student</th>
                    <th className="py-2.5 px-3 hidden sm:table-cell">Status</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B] text-[13px]">
                  {activeQueue.map((order) => {
                    const meta = ORDER_STATUS_META[order.status];
                    return (
                      <tr
                        key={order.id}
                        className="hover:bg-[#F8FAFC] dark:hover:bg-[#17202A] transition-colors"
                      >
                        <td className="py-3 pl-5 sm:pl-6 pr-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectOrder(order)}
                            className="font-mono font-medium text-[#111827] dark:text-[#F1F5F9] hover:text-[#0F766E] dark:hover:text-[#2DD4BF]"
                          >
                            {order.id}
                          </button>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                            {formatRelativeTime(order.createdAt, nowTs)} · {order.pickupWindow}
                          </p>
                        </td>
                        <td className="py-3 px-3 min-w-[160px]">
                          <p className="font-medium text-[#111827] dark:text-[#F1F5F9]">
                            {order.studentName}
                          </p>
                          <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8] truncate max-w-[220px]">
                            {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                          </p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap hidden sm:table-cell">
                          <span className={`text-[12px] font-medium ${meta.textClass}`}>
                            {meta.label}
                          </span>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            {GATEWAY_SHORT_LABELS[order.gatewayId]}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-medium text-[#111827] dark:text-[#F1F5F9] tabular-nums whitespace-nowrap">
                          {formatCurrency(order.total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Best-Selling Menu Items */}
        <section className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden">
          <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#E5E7EB] dark:border-[#232E3B]">
            <div>
              <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
                Top Selling Items
              </h2>
              <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                Units ordered today
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('menu')}
              className="text-[12px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline whitespace-nowrap"
            >
              Edit menu
            </button>
          </div>

          <ul className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B]">
            {topItems.length === 0 ? (
              <li className="px-5 py-10 text-center text-[13px] text-[#64748B] dark:text-[#94A3B8]">
                No menu items yet
              </li>
            ) : topItems.map((item, idx) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="font-mono text-[12px] text-[#64748B] dark:text-[#94A3B8] w-4 shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-[#111827] dark:text-[#F1F5F9]">
                      {item.name}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {item.category} · {item.stock} left
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-[13px] font-semibold text-[#111827] dark:text-[#F1F5F9] tabular-nums">
                    {item.soldToday}
                  </p>
                  <p className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {formatCurrency(item.soldToday * item.price)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
