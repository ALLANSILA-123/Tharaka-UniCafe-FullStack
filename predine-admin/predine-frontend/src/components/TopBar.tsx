import { LogOut, Menu, Moon, MonitorUp, Plus, Sun, UserRound } from 'lucide-react';
import { NavView } from '../types';
import type { AuthenticatedOperator } from './AuthView';

interface TopBarProps {
  activeView: NavView;
  operator: AuthenticatedOperator;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenMobileMenu: () => void;
  onPrimaryAction: () => void;
  onSignOut: () => void;
}

const VIEW_TITLES: Record<NavView, string> = {
  overview: 'Overview',
  orders: 'Student Orders',
  menu: 'Menu Management',
  students: 'Student Accounts',
  sales: 'Daily Sales Ledger',
  gateways: 'Payment Gateways',
  accounts: 'Admin Accounts',
};

const VIEW_ACTIONS: Partial<Record<NavView, string>> = {
  menu: 'Add Menu Item',
  students: 'Add Student',
  sales: 'Export CSV',
};

export function TopBar({
  activeView,
  operator,
  darkMode,
  onToggleDarkMode,
  onOpenMobileMenu,
  onPrimaryAction,
  onSignOut,
}: TopBarProps) {
  const actionLabel = VIEW_ACTIONS[activeView];

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-[#E5E7EB] dark:border-[#232E3B] bg-white/95 px-2 backdrop-blur-sm sm:gap-4 sm:px-6 lg:px-8 dark:bg-[#131A22]/95 no-print">
      {/* Left: Mobile trigger + Breadcrumb */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F3F4F6] dark:hover:bg-[#1A232E]"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 items-center gap-2 text-[14px]">
          <span className="hidden sm:inline text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
            {operator.institutionName || operator.location || 'Main Cafeteria'}
          </span>
          <span
            aria-hidden="true"
            className="hidden sm:inline text-[#CBD5E1] dark:text-[#334155]"
          >
            /
          </span>
          <h1 className="max-w-[88px] truncate font-display text-[15px] font-semibold text-[#111827] sm:max-w-none sm:text-[18px] dark:text-[#F1F5F9]">
            {VIEW_TITLES[activeView]}
          </h1>
        </div>
      </div>

      {/* Right: Quick theme switch + Primary contextual action */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
        <a
          href="/counter"
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-10 items-center gap-2 rounded-lg bg-[#0F766E] px-2.5 text-[12px] font-semibold text-white hover:bg-[#0D645D] sm:px-4 sm:text-[13px] dark:bg-[#14B8A6] dark:text-[#08201E] dark:hover:bg-[#2DD4BF] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0F766E]"
        >
          <MonitorUp className="h-4 w-4" />
          <span className="hidden sm:inline">Launch Serving Counter</span>
          <span className="sm:hidden">Counter</span>
        </a>
        <div
          title={operator.name}
          aria-label={`${operator.name} profile picture`}
          className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-[#D7DEE8] text-[#64748B] dark:border-[#334155] dark:text-[#94A3B8]"
          style={{ backgroundColor: operator.profileColor ?? '#EEF2F6' }}
        >
          {operator.avatarUrl ? (
            <img src={operator.avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <UserRound className="h-6 w-6" strokeWidth={1.8} />
          )}
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F3F4F6] dark:hover:bg-[#1A232E] transition-colors"
        >
          {darkMode ? <Sun className="h-4 w-4 text-[#FBBF24]" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={onSignOut}
          aria-label="Log out"
          title="Log out"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#FECACA] text-[13px] font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] sm:w-auto sm:px-3 dark:border-[#5B2126] dark:text-[#F87171] dark:hover:bg-[#2B1214]"
        >
          <LogOut className="h-4 w-4" />
          <span className="hidden sm:inline">Log out</span>
        </button>

        {actionLabel && (
          <button
            type="button"
            onClick={onPrimaryAction}
            className="flex h-10 items-center gap-2 rounded-lg bg-[#0F766E] px-2.5 text-[12px] font-semibold text-white hover:bg-[#0D645D] sm:px-4 sm:text-[13px] dark:bg-[#14B8A6] dark:text-[#08201E] dark:hover:bg-[#2DD4BF] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0F766E]"
          >
            {activeView !== 'sales' && <Plus className="h-4 w-4" strokeWidth={2.3} />}
            <span>{actionLabel}</span>
          </button>
        )}
      </div>
    </header>
  );
}
