import { useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  ClipboardList,
  CreditCard,
  ImagePlus,
  LayoutDashboard,
  Mail,
  Moon,
  MapPin,
  Palette,
  Save,
  ShieldCheck,
  Sun,
  UtensilsCrossed,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { NavView } from '../types';
import type { AuthenticatedOperator } from './AuthView';
import { api, uploadProfileImage } from '../api';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  operator: AuthenticatedOperator;
  onUpdateOperator: (operator: AuthenticatedOperator) => void;
  onSignOut: () => void;
  openOrdersCount: number;
  lowStockCount: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: {
  id: NavView;
  label: string;
  Icon: typeof LayoutDashboard;
}[] = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'orders', label: 'Orders', Icon: ClipboardList },
  { id: 'menu', label: 'Menu', Icon: UtensilsCrossed },
  { id: 'students', label: 'Students', Icon: UsersRound },
  { id: 'sales', label: 'Daily Sales', Icon: BarChart3 },
  { id: 'gateways', label: 'Gateways', Icon: CreditCard },
  { id: 'accounts', label: 'Admin Accounts', Icon: ShieldCheck },
];

export function Sidebar({
  activeView,
  onSelectView,
  operator,
  onUpdateOperator,
  onSignOut,
  openOrdersCount,
  lowStockCount,
  darkMode,
  onToggleDarkMode,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsName, setSettingsName] = useState(operator.name);
  const [settingsEmail, setSettingsEmail] = useState(operator.email);
  const [settingsInstitutionName, setSettingsInstitutionName] = useState(
    operator.institutionName || operator.location || 'Main Cafeteria',
  );
  const [settingsPassword, setSettingsPassword] = useState('');
  const [settingsAvatarUrl, setSettingsAvatarUrl] = useState(operator.avatarUrl ?? '');
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [profileColor, setProfileColor] = useState(operator.profileColor ?? '#EEF2F6');
  const [settingsError, setSettingsError] = useState('');
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    if (!profileOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [profileOpen]);

  useEffect(() => {
    setSettingsName(operator.name);
    setSettingsEmail(operator.email);
    setSettingsInstitutionName(operator.institutionName || operator.location || 'Main Cafeteria');
    setSettingsAvatarUrl(operator.avatarUrl ?? '');
    setProfileColor(operator.profileColor ?? '#EEF2F6');
  }, [operator]);

  const openProfile = () => {
    setSettingsName(operator.name);
    setSettingsEmail(operator.email);
    setSettingsInstitutionName(operator.institutionName || operator.location || 'Main Cafeteria');
    setSettingsPassword('');
    setSettingsAvatarUrl(operator.avatarUrl ?? '');
    setProfileColor(operator.profileColor ?? '#EEF2F6');
    setSettingsError('');
    setSettingsSaved(false);
    setProfileOpen(true);
  };

  const savePersonalSettings = async () => {
    setSettingsSaved(false);
    setSettingsError('');

    const name = settingsName.trim();
    const email = settingsEmail.trim().toLowerCase();
    const institutionName = settingsInstitutionName.trim();
    if (name.length < 2) {
      setSettingsError('Enter a full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setSettingsError('Enter a valid email address.');
      return;
    }
    if (institutionName.length < 2 || institutionName.length > 150) {
      setSettingsError('Enter an institution name between 2 and 150 characters.');
      return;
    }
    if (settingsPassword && settingsPassword.length < 8) {
      setSettingsError('Password must be at least 8 characters.');
      return;
    }

    try {
      const updatedOperator = await api<AuthenticatedOperator>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name,
          email,
          institutionName,
          password: settingsPassword || undefined,
          avatarUrl: settingsAvatarUrl || null,
          profileColor,
        }),
      });
      onUpdateOperator(updatedOperator);
      setSettingsPassword('');
      setSettingsSaved(true);
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'Could not save personal settings.');
    }
  };

  const handleNav = (view: NavView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white dark:bg-[#131A22] border-r border-[#E5E7EB] dark:border-[#232E3B]">
      {/* Brand Header */}
      <div className="flex h-16 shrink-0 items-center justify-between px-5 border-b border-[#E5E7EB] dark:border-[#232E3B]">
        <button
          type="button"
          onClick={() => handleNav('overview')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] rounded-md"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] text-white dark:bg-[#14B8A6] dark:text-[#08201E]">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 13a9 9 0 0 1 18 0" />
              <path d="M2 16h20" />
              <path d="M12 4v1" />
              <path d="M6 19h12" />
            </svg>
          </span>
          <span className="font-display text-[20px] font-bold tracking-tight text-[#111827] dark:text-[#F1F5F9] whitespace-nowrap">
            PreDine
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden flex h-9 w-9 items-center justify-center rounded-md text-[#525B68] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#1E2733]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Institution */}
      <div className="px-4 pt-5 pb-3">
        <p className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
          Institution
        </p>
        <div className="w-full rounded-lg border border-[#D5E7E4] bg-[#F0F8F7] px-3 py-2.5 dark:border-[#1C4945] dark:bg-[#102927]">
          <p className="truncate text-[14px] font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
            {operator.institutionName || operator.location || 'Main Cafeteria'}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {operator.location}
          </p>
        </div>
      </div>

      {/* Navigation Links */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
        {NAV_ITEMS.filter(({ id }) => id !== 'accounts' || operator.role === 'System Administrator')
          .map(({ id, label, Icon }) => {
          const isActive = activeView === id;
          const count =
            id === 'orders' ? openOrdersCount : id === 'menu' ? lowStockCount : 0;
          const countLabel =
            id === 'orders'
              ? `${count} open`
              : id === 'menu'
                ? `${count} low`
                : '';

          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNav(id)}
              className={`group flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-[14px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                isActive
                  ? 'bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]'
                  : 'text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:bg-[#1A232E] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 ${
                    isActive
                      ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                      : 'text-[#64748B] group-hover:text-[#334155] dark:text-[#64748B] dark:group-hover:text-[#CBD5E1]'
                  }`}
                  strokeWidth={isActive ? 2.1 : 1.75}
                />
                <span>{label}</span>
              </span>
              {count > 0 && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    id === 'menu'
                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                      : isActive
                        ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                        : 'text-[#64748B] dark:text-[#94A3B8]'
                  }`}
                >
                  {countLabel}
                </span>
              )}
            </button>
          );
          })}
      </nav>

      {/* Bottom Controls & Account */}
      <div className="shrink-0 border-t border-[#E5E7EB] dark:border-[#232E3B] p-4 space-y-3">
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="flex w-full items-center justify-between rounded-lg border border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C] px-3 py-2 text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1] hover:bg-[#EEF2F6] dark:hover:bg-[#1A232E] transition-colors"
        >
          <span className="flex items-center gap-2.5">
            {darkMode ? (
              <Sun className="h-4 w-4 text-[#FBBF24]" />
            ) : (
              <Moon className="h-4 w-4 text-[#475569]" />
            )}
            <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
          </span>
          <span className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
            {darkMode ? 'Dark' : 'Light'}
          </span>
        </button>

        <button
          type="button"
          onClick={openProfile}
          aria-label={`View ${operator.name} admin details`}
          className="flex w-full items-center gap-3 rounded-lg pt-1 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#1A232E] transition-colors"
        >
          <span
            aria-label={`${operator.name} profile picture`}
            className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#D7DEE8] text-[#94A3B8] shadow-[0_3px_8px_rgba(15,23,42,0.12)] dark:border-[#334155] dark:text-[#64748B]"
            style={{ backgroundColor: operator.profileColor ?? '#EEF2F6' }}
          >
            {operator.avatarUrl ? (
              <img src={operator.avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <UserRound className="h-7 w-7" strokeWidth={1.8} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
              {operator.name}
            </p>
            <p className="truncate text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              {operator.role}
            </p>
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-[248px] no-print">
        {sidebarContent}
      </aside>

      {/* Tablet / Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div
            className="fixed inset-0 bg-[#0C1116]/45 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-[268px] max-w-[85vw]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {profileOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-[#0C1116]/55 backdrop-blur-[2px]"
            onClick={() => setProfileOpen(false)}
            aria-label="Close admin details"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-profile-title"
            className="relative z-10 max-h-[calc(100vh-32px)] w-full max-w-[420px] overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white shadow-2xl dark:border-[#232E3B] dark:bg-[#131A22]"
          >
            <div className="flex items-start justify-between border-b border-[#E5E7EB] px-6 py-5 dark:border-[#232E3B]">
              <div className="flex items-center gap-4">
                <span
                  aria-label={`${operator.name} profile picture`}
                  className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#D7DEE8] text-[#94A3B8] shadow-[0_6px_14px_rgba(15,23,42,0.16)] dark:border-[#334155] dark:text-[#64748B]"
                  style={{ backgroundColor: profileColor }}
                >
                  {settingsAvatarUrl ? (
                    <img src={settingsAvatarUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <UserRound className="h-12 w-12" strokeWidth={1.65} />
                  )}
                </span>
                <div>
                  <h2
                    id="admin-profile-title"
                    className="font-display text-[18px] font-semibold text-[#111827] dark:text-[#F1F5F9]"
                  >
                    Admin Profile
                  </h2>
                  <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
                    {operator.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileOpen(false)}
                aria-label="Close admin details"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#1A232E]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5">
              <div className="flex items-center gap-3 rounded-lg border border-[#E5E7EB] p-3 dark:border-[#232E3B]">
                <ShieldCheck className="h-5 w-5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                <div>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Role</p>
                  <p className="text-[13px] font-medium text-[#111827] dark:text-[#F1F5F9]">
                    {operator.role}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-lg border border-[#E5E7EB] p-3 dark:border-[#232E3B]">
                <Building2 className="h-5 w-5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                <div className="min-w-0">
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Institution</p>
                  <p className="truncate text-[13px] font-medium text-[#111827] dark:text-[#F1F5F9]">
                    {operator.institutionName || operator.location || 'Main Cafeteria'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-lg border border-[#E5E7EB] p-3 dark:border-[#232E3B]">
                <MapPin className="h-5 w-5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                <div>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Location</p>
                  <p className="text-[13px] font-medium text-[#111827] dark:text-[#F1F5F9]">
                    Main Cafeteria
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-lg border border-[#E5E7EB] p-3 dark:border-[#232E3B]">
                <Mail className="h-5 w-5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                <div>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Email</p>
                  <p className="text-[13px] font-medium text-[#111827] dark:text-[#F1F5F9]">
                    {operator.email}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSettingsOpen((open) => !open);
                  setSettingsSaved(false);
                  setSettingsError('');
                }}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] text-[13px] font-semibold text-[#334155] hover:bg-[#F8FAFC] dark:border-[#2A3644] dark:text-[#CBD5E1] dark:hover:bg-[#1A232E]"
              >
                <Palette className="h-4 w-4" />
                Personal settings
              </button>

              {settingsOpen && (
                <div className="space-y-3 rounded-lg border border-[#E5E7EB] p-3 dark:border-[#232E3B]">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      Display name
                    </span>
                    <input
                      value={settingsName}
                      onChange={(event) => setSettingsName(event.target.value)}
                      className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      Email
                    </span>
                    <input
                      type="email"
                      value={settingsEmail}
                      onChange={(event) => setSettingsEmail(event.target.value)}
                      className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      Institution name
                    </span>
                    <input
                      value={settingsInstitutionName}
                      maxLength={150}
                      onChange={(event) => setSettingsInstitutionName(event.target.value)}
                      className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      New password (optional)
                    </span>
                    <input
                      type="password"
                      value={settingsPassword}
                      onChange={(event) => setSettingsPassword(event.target.value)}
                      placeholder="Leave blank to keep current"
                      autoComplete="new-password"
                      className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
                    />
                  </label>

                  <div>
                    <p className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      Profile picture
                    </p>
                    <label className={`inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md border border-[#E5E7EB] px-3 text-[12px] font-medium text-[#334155] dark:border-[#2A3644] dark:text-[#CBD5E1] ${avatarUploading ? 'opacity-60' : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1A232E]'}`}>
                      <ImagePlus className="h-4 w-4" />
                      {avatarUploading ? 'Uploading...' : 'Choose image'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={avatarUploading}
                        className="sr-only"
                        onChange={async (event) => {
                          const input = event.currentTarget;
                          const file = input.files?.[0];
                          if (!file) return;
                          setAvatarUploading(true);
                          setSettingsError('');
                          try {
                            setSettingsAvatarUrl(await uploadProfileImage(file));
                          } catch (error) {
                            setSettingsError(error instanceof Error ? error.message : 'Profile picture upload failed.');
                          } finally {
                            setAvatarUploading(false);
                            input.value = '';
                          }
                        }}
                      />
                    </label>
                    <p className="mt-1 text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                      JPEG, PNG, or WebP · up to 5 MB
                    </p>
                  </div>

                  <div>
                    <p className="mb-2 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      Profile picture color
                    </p>
                    <div className="flex gap-2">
                      {['#EEF2F6', '#DCFCE7', '#DBEAFE', '#FDE7C7', '#FCE7F3'].map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => setProfileColor(color)}
                          aria-label={`Use profile color ${color}`}
                          className={`h-7 w-7 rounded-full border-2 ${
                            profileColor === color
                              ? 'border-[#0F766E] dark:border-[#2DD4BF]'
                              : 'border-transparent'
                          }`}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </div>

                  {settingsError && (
                    <p role="alert" className="text-[12px] text-[#B91C1C] dark:text-[#F87171]">
                      {settingsError}
                    </p>
                  )}
                  {settingsSaved && (
                    <p role="status" className="text-[12px] text-[#059669] dark:text-[#34D399]">
                      Personal settings saved.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => void savePersonalSettings()}
                    disabled={avatarUploading}
                    className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#0F766E] text-[13px] font-semibold text-white hover:bg-[#0D645D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#14B8A6] dark:text-[#08201E] dark:hover:bg-[#2DD4BF]"
                  >
                    <Save className="h-4 w-4" />
                    Save settings
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  onSignOut();
                }}
                className="h-10 w-full rounded-lg border border-[#FECACA] text-[13px] font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] dark:border-[#5B2126] dark:text-[#F87171] dark:hover:bg-[#2B1214]"
              >
                Sign out
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
