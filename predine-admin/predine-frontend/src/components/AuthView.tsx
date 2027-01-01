import { useState, type FormEvent } from 'react';
import { Building2, Eye, EyeOff, LockKeyhole, Mail, MapPin, ShieldCheck, User } from 'lucide-react';
import type { AuthenticatedOperator } from '../types';
import { api } from '../api';

export type { AuthenticatedOperator } from '../types';

interface AuthViewProps {
  onAuthenticated: (operator: AuthenticatedOperator) => void;
}

const allowPublicRegistration =
  import.meta.env.DEV || import.meta.env.VITE_PUBLIC_REGISTRATION_ENABLED === 'true';

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [institutionName, setInstitutionName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const authenticate = async (event: FormEvent) => {
    event.preventDefault();
    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError('Enter your email and password.');
      return;
    }

    setBusy(true);
    try {
      const operator = await api<AuthenticatedOperator>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: normalizedEmail, password }),
      });
      onAuthenticated(operator);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Authentication is unavailable. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const register = async (event: FormEvent) => {
    event.preventDefault();
    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedInstitutionName = institutionName.trim();
    if (name.trim().length < 2) {
      setError('Enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (normalizedInstitutionName.length < 2 || normalizedInstitutionName.length > 150) {
      setError('Enter an institution name between 2 and 150 characters.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const operator = await api<AuthenticatedOperator>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: normalizedEmail,
          institutionName: normalizedInstitutionName,
          password,
        }),
      });
      onAuthenticated(operator);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Registration failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError('');
    setPassword('');
    setConfirmPassword('');
  };

  return (
    <main className="grid min-h-screen min-h-[100dvh] lg:grid-cols-[1.08fr_0.92fr] bg-[#F6F7F8] dark:bg-[#0C1116]">
      <section className="relative hidden overflow-hidden bg-[#0F766E] lg:flex lg:flex-col lg:justify-between p-12 xl:p-16">
        <div className="absolute inset-0 opacity-15">
          <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full border-[48px] border-white" />
          <div className="absolute bottom-[-180px] right-[-120px] h-[480px] w-[480px] rounded-full border-[70px] border-white" />
        </div>

        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-[#0F766E]">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 13a9 9 0 0 1 18 0" />
              <path d="M2 16h20" />
              <path d="M12 4v1" />
              <path d="M6 19h12" />
            </svg>
          </span>
          <span className="font-display text-[26px] font-bold text-white">PreDine</span>
        </div>

        <div className="relative max-w-[560px]">
          <p className="font-display text-[44px] font-bold leading-[1.08] text-white xl:text-[52px]">
            Main Cafeteria operations, at a glance.
          </p>
          <p className="mt-5 max-w-[480px] text-[16px] leading-7 text-[#D1FAE5]">
            Monitor student orders, stage progress, sales, and Kenyan payment activity from one secure operator portal.
          </p>
        </div>

        <div className="relative flex items-center gap-3 text-[#D1FAE5]">
          <ShieldCheck className="h-5 w-5" />
          <span className="text-[13px]">Secure administrator access · Main Cafeteria</span>
        </div>
      </section>

      <section className="flex min-h-screen min-h-[100dvh] items-center justify-center px-4 py-6 sm:px-10 sm:py-10">
        <div className="w-full max-w-[430px]">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F766E] text-white">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                  <path d="M3 13a9 9 0 0 1 18 0" />
                  <path d="M2 16h20" />
                </svg>
              </span>
              <span className="font-display text-[22px] font-bold text-[#111827] dark:text-[#F1F5F9]">PreDine</span>
            </div>
          </div>

          <div>
            <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-[#0F766E] dark:text-[#2DD4BF]">
              Operator Portal
            </p>
            <h1 className="mt-2 font-display text-[32px] font-bold text-[#111827] dark:text-[#F1F5F9]">
              {mode === 'login' ? 'Welcome back' : 'Create your account'}
            </h1>
            <p className="mt-2 text-[14px] text-[#64748B] dark:text-[#94A3B8]">
              {mode === 'login'
                ? 'Sign in to access the Main Cafeteria dashboard.'
                : 'Register as a diner administrator for your institution.'}
            </p>
          </div>

          <form
            className="mt-7 space-y-4"
            onSubmit={mode === 'login' ? authenticate : register}
          >
            {mode === 'register' && (
              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Full name</span>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                  <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Dana Mercer"
                    autoComplete="name"
                    maxLength={150}
                    className="h-11 w-full rounded-lg border border-[#E5E7EB] bg-white pl-10 pr-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#2A3644] dark:bg-[#131A22] dark:text-[#F1F5F9]"
                  />
                </div>
              </label>
            )}

            {mode === 'register' && (
              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Institution name</span>
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                  <input
                    type="text"
                    value={institutionName}
                    onChange={(event) => setInstitutionName(event.target.value)}
                    placeholder="Tharaka University"
                    autoComplete="organization"
                    maxLength={150}
                    className="h-11 w-full rounded-lg border border-[#E5E7EB] bg-white pl-10 pr-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#2A3644] dark:bg-[#131A22] dark:text-[#F1F5F9]"
                  />
                </div>
              </label>
            )}

            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Email address</span>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="operator@predine.ke"
                  autoComplete="email"
                  maxLength={255}
                  className="h-11 w-full rounded-lg border border-[#E5E7EB] bg-white pl-10 pr-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#2A3644] dark:bg-[#131A22] dark:text-[#F1F5F9]"
                />
              </div>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Password</span>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={mode === 'login' ? 'Enter your password' : 'At least 8 characters'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="h-11 w-full rounded-lg border border-[#E5E7EB] bg-white pl-10 pr-11 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#2A3644] dark:bg-[#131A22] dark:text-[#F1F5F9]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#64748B] hover:bg-[#F3F4F6] dark:hover:bg-[#1A232E]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            {mode === 'register' && (
              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Confirm password</span>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Repeat your password"
                    autoComplete="new-password"
                    className="h-11 w-full rounded-lg border border-[#E5E7EB] bg-white pl-10 pr-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#2A3644] dark:bg-[#131A22] dark:text-[#F1F5F9]"
                  />
                </div>
              </label>
            )}

            <div className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2.5 text-[13px] text-[#64748B] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#94A3B8]">
              <MapPin className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
              <span>Main Cafeteria · Diner Administrator</span>
            </div>

            {error && (
              <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-[13px] text-[#B91C1C] dark:border-[#5B2126] dark:bg-[#2B1214] dark:text-[#F87171]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex h-11 w-full items-center justify-center rounded-lg bg-[#0F766E] text-[14px] font-semibold text-white transition-colors hover:bg-[#0D645D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#14B8A6] dark:text-[#08201E] dark:hover:bg-[#2DD4BF]"
            >
              {busy
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign in to PreDine'
                  : 'Create administrator account'}
            </button>
          </form>

          <p className="mt-6 text-center text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            {allowPublicRegistration ? (
              <>
                {mode === 'login' ? 'New diner administrator?' : 'Already registered?'}{' '}
                <button
                  type="button"
                  onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                  className="font-semibold text-[#0F766E] hover:underline dark:text-[#2DD4BF]"
                >
                  {mode === 'login' ? 'Create an account' : 'Sign in'}
                </button>
              </>
            ) : (
              'Contact your system administrator for an account.'
            )}
          </p>
        </div>
      </section>
    </main>
  );
}
