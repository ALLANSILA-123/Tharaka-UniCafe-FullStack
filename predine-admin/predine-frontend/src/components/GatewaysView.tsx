import { useMemo, useState } from 'react';
import {
  Check,
  CreditCard,
  Loader2,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { PaymentGateway, PaymentGatewayId, StudentOrder } from '../types';
import { formatCurrency, formatRelativeTime } from '../utils/format';

interface GatewaysViewProps {
  gateways: PaymentGateway[];
  orders: StudentOrder[];
  onToggleGateway: (id: PaymentGatewayId) => void;
  onUpdateGatewayFee: (id: PaymentGatewayId, feePercent: number, dailyLimit: number) => void;
  onTestCharge: (id: PaymentGatewayId) => void;
  nowTs: number;
}

const GATEWAY_ICON: Record<PaymentGatewayId, typeof CreditCard> = {
  mpesa: Smartphone,
  airtel_money: Smartphone,
  pesapal: Wallet,
  dpo: CreditCard,
  flutterwave: CreditCard,
};

export function GatewaysView({
  gateways,
  orders,
  onToggleGateway,
  onUpdateGatewayFee,
  onTestCharge,
  nowTs,
}: GatewaysViewProps) {
  const [testingId, setTestingId] = useState<PaymentGatewayId | null>(null);
  const [verifiedId, setVerifiedId] = useState<PaymentGatewayId | null>(null);
  const [editingId, setEditingId] = useState<PaymentGatewayId | null>(null);
  const [feeInput, setFeeInput] = useState('');
  const [limitInput, setLimitInput] = useState('');

  const volumeByGateway = useMemo(() => {
    const map = new Map<PaymentGatewayId, { amount: number; count: number }>();
    orders
      .filter((o) => o.status !== 'cancelled')
      .forEach((o) => {
        const prev = map.get(o.gatewayId) ?? { amount: 0, count: 0 };
        prev.amount += o.total;
        prev.count += 1;
        map.set(o.gatewayId, prev);
      });
    return map;
  }, [orders]);

  const enabledCount = gateways.filter((g) => g.enabled).length;

  const runTest = (id: PaymentGatewayId) => {
    setTestingId(id);
    setVerifiedId(null);
    window.setTimeout(() => {
      setTestingId(null);
      setVerifiedId(id);
      onTestCharge(id);
    }, 650);
  };

  const openFeeEdit = (gw: PaymentGateway) => {
    setEditingId(gw.id);
    setFeeInput(String(gw.feePercent));
    setLimitInput(String(gw.dailyLimit));
  };

  const saveFeeEdit = (id: PaymentGatewayId) => {
    const parsedFee = Math.max(0, Math.min(10, parseFloat(feeInput) || 0));
    const parsedLimit = Math.max(500, parseInt(limitInput, 10) || 5000);
    onUpdateGatewayFee(id, parsedFee, parsedLimit);
    setEditingId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[14px] text-[#525B68] dark:text-[#94A3B8]">
            Control which Kenyan payment rails are available for student mobile and kiosk orders.
          </p>
        </div>
        <p className="font-mono text-[13px] font-medium text-[#0F766E] dark:text-[#2DD4BF] tabular-nums whitespace-nowrap">
          {enabledCount} of {gateways.length} active
        </p>
      </div>

      {gateways.length === 0 ? (
        <section className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] px-6 py-16 text-center">
          <p className="text-[15px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
            No payment gateways configured
          </p>
          <p className="mt-1 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            Configured gateways will appear here.
          </p>
        </section>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {gateways.map((gw) => {
          const Icon = GATEWAY_ICON[gw.id];
          const vol = volumeByGateway.get(gw.id) ?? { amount: 0, count: 0 };
          const isEditing = editingId === gw.id;
          const isTesting = testingId === gw.id;
          const isVerified = verifiedId === gw.id;
          const onlyOneActive = gw.enabled && enabledCount === 1;

          return (
            <section
              key={gw.id}
              className="flex flex-col rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F1F5F9] dark:bg-[#1A2430] text-[#0F766E] dark:text-[#2DD4BF]">
                    <Icon className="h-5 w-5" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-display text-[16px] font-semibold text-[#111827] dark:text-[#F1F5F9] leading-snug">
                      {gw.name}
                    </h2>
                    <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                      {gw.provider}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={gw.enabled}
                  disabled={onlyOneActive}
                  onClick={() => onToggleGateway(gw.id)}
                  title={
                    onlyOneActive
                      ? 'Keep at least one gateway enabled'
                      : gw.enabled
                        ? 'Disable gateway'
                        : 'Enable gateway'
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] disabled:opacity-50 ${
                    gw.enabled
                      ? 'bg-[#0F766E] dark:bg-[#14B8A6]'
                      : 'bg-[#CBD5E1] dark:bg-[#334155]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      gw.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <p className="mt-3 text-[13px] leading-relaxed text-[#525B68] dark:text-[#94A3B8]">
                {gw.description}
              </p>

              <dl className="mt-4 grid grid-cols-2 gap-y-2.5 gap-x-3 pt-4 border-t border-[#E5E7EB] dark:border-[#232E3B] text-[12px]">
                <div>
                  <dt className="text-[#64748B] dark:text-[#94A3B8]">Processing Fee</dt>
                  <dd className="mt-0.5 font-mono font-medium text-[#111827] dark:text-[#F1F5F9] tabular-nums">
                    {gw.feePercent === 0 && gw.feeFixed === 0
                      ? '0.00% (No fee)'
                      : `${gw.feePercent.toFixed(2)}% + ${formatCurrency(gw.feeFixed)}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B] dark:text-[#94A3B8]">Session Volume</dt>
                  <dd className="mt-0.5 font-mono font-medium text-[#111827] dark:text-[#F1F5F9] tabular-nums">
                    {formatCurrency(vol.amount)} ({vol.count})
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B] dark:text-[#94A3B8]">Settlement</dt>
                  <dd className="mt-0.5 text-[#334155] dark:text-[#CBD5E1]">
                    {gw.settlementSchedule}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B] dark:text-[#94A3B8]">Daily Cap</dt>
                  <dd className="mt-0.5 font-mono text-[#334155] dark:text-[#CBD5E1] tabular-nums">
                    {formatCurrency(gw.dailyLimit)}
                  </dd>
                </div>
              </dl>

              {isEditing ? (
                <div className="mt-4 pt-3 border-t border-[#E5E7EB] dark:border-[#232E3B] space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#64748B] dark:text-[#94A3B8] mb-1">
                        Fee (%)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="10"
                        value={feeInput}
                        onChange={(e) => setFeeInput(e.target.value)}
                        className="h-8 w-full rounded-md border border-[#E5E7EB] dark:border-[#2A3644] bg-[#F8FAFC] dark:bg-[#0F151C] px-2 font-mono text-[12px] text-[#111827] dark:text-[#F1F5F9]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#64748B] dark:text-[#94A3B8] mb-1">
                        Daily Cap (KSh)
                      </label>
                      <input
                        type="number"
                        step="1000"
                        min="500"
                        value={limitInput}
                        onChange={(e) => setLimitInput(e.target.value)}
                        className="h-8 w-full rounded-md border border-[#E5E7EB] dark:border-[#2A3644] bg-[#F8FAFC] dark:bg-[#0F151C] px-2 font-mono text-[12px] text-[#111827] dark:text-[#F1F5F9]"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="h-8 rounded-md px-3 text-[12px] font-medium text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => saveFeeEdit(gw.id)}
                      className="h-8 rounded-md bg-[#0F766E] px-3 text-[12px] font-medium text-white dark:bg-[#14B8A6] dark:text-[#08201E]"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-auto pt-4 flex items-center justify-between gap-2 text-[12px]">
                  <span className="text-[#64748B] dark:text-[#94A3B8] font-mono text-[11px] truncate">
                    {gw.merchantRef} · {formatRelativeTime(gw.lastChecked, nowTs)}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openFeeEdit(gw)}
                      className="font-medium text-[#334155] hover:text-[#111827] dark:text-[#CBD5E1] dark:hover:text-white"
                    >
                      Configure
                    </button>
                    <button
                      type="button"
                      disabled={!gw.enabled || isTesting}
                      onClick={() => runTest(gw.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] dark:border-[#2A3644] px-2.5 py-1 font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F0FDFA] dark:hover:bg-[#102927] disabled:opacity-50"
                    >
                      {isTesting ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>Testing</span>
                        </>
                      ) : isVerified ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>Verified</span>
                        </>
                      ) : (
                        <span>Test</span>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
      )}
    </div>
  );
}
