import { X } from 'lucide-react';
import { ToastMessage } from '../types';

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const TONE_CLASSES: Record<NonNullable<ToastMessage['tone']>, string> = {
  success: 'text-[#059669] dark:text-[#34D399]',
  info: 'text-[#0369A1] dark:text-[#38BDF8]',
  warning: 'text-[#B45309] dark:text-[#FBBF24]',
  danger: 'text-[#B91C1C] dark:text-[#F87171]',
};

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-[360px] w-[calc(100vw-2rem)] no-print"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="flex items-start justify-between gap-3 rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#161F29] px-4 py-3 shadow-lg"
        >
          <div className="min-w-0">
            <p
              className={`text-[13px] font-semibold ${
                TONE_CLASSES[toast.tone ?? 'info']
              }`}
            >
              {toast.title}
            </p>
            {toast.detail && (
              <p className="mt-0.5 text-[12px] text-[#525B68] dark:text-[#94A3B8]">
                {toast.detail}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
            className="shrink-0 rounded p-1 text-[#64748B] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#232E3B]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
