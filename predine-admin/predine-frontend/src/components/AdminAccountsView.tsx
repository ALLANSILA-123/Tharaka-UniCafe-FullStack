import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Plus, RefreshCw, ShieldCheck, UserRoundPlus } from 'lucide-react';
import { api } from '../api';

interface AdminAccount {
  name: string;
  email: string;
  role: 'System Administrator' | 'Diner Administrator';
  institutionName: string;
  isActive: boolean;
}

function accountPath(email: string): string {
  return `/api/admin-accounts/${encodeURIComponent(email)}`;
}

export function AdminAccountsView() {
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyEmail, setBusyEmail] = useState('');
  const [resettingEmail, setResettingEmail] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [institutionName, setInstitutionName] = useState('Tharaka University');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');

  const loadAccounts = async () => {
    setError('');
    setLoading(true);
    try {
      const result = await api<{ accounts: AdminAccount[] }>('/api/admin-accounts');
      setAccounts(result.accounts);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load administrator accounts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
  }, []);

  const createAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (password.length < 12) {
      setError('Use an initial password of at least 12 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const created = await api<AdminAccount>('/api/admin-accounts', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          institutionName: institutionName.trim(),
          password,
        }),
      });
      setAccounts((current) => [...current, created]);
      setName('');
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setNotice(`Account created for ${created.email}. Share the initial password through a secure channel.`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Could not create the administrator account.');
    } finally {
      setSaving(false);
    }
  };

  const setAccountActive = async (account: AdminAccount) => {
    const nextActive = !account.isActive;
    if (!nextActive && !window.confirm(`Disable ${account.name}'s account? They will be signed out immediately.`)) {
      return;
    }
    setError('');
    setNotice('');
    setBusyEmail(account.email);
    try {
      const updated = await api<AdminAccount>(
        `${accountPath(account.email)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isActive: nextActive }),
        },
      );
      setAccounts((current) => current.map((item) => item.email === updated.email ? updated : item));
      setNotice(nextActive ? `${updated.email} can sign in again.` : `${updated.email} was disabled and signed out.`);
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Could not update this account.');
    } finally {
      setBusyEmail('');
    }
  };

  const savePasswordReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (resetPassword.length < 12) {
      setError('Use a password of at least 12 characters.');
      return;
    }
    if (resetPassword !== confirmResetPassword) {
      setError('The passwords do not match.');
      return;
    }

    setBusyEmail(resettingEmail);
    try {
      await api<AdminAccount>(`${accountPath(resettingEmail)}/password`, {
        method: 'PUT',
        body: JSON.stringify({ password: resetPassword }),
      });
      setNotice(`Password updated for ${resettingEmail}; their existing sessions were signed out.`);
      setResettingEmail('');
      setResetPassword('');
      setConfirmResetPassword('');
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'Could not reset this password.');
    } finally {
      setBusyEmail('');
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#B9E3D8] bg-[#F0F9F6] p-4 dark:border-[#1C4945] dark:bg-[#102927]">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
          <div>
            <h2 className="text-[14px] font-semibold text-[#115E59] dark:text-[#5EEAD4]">
              System administrator controls
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-[#3F625E] dark:text-[#A7D7D1]">
              Create diner administrator accounts, reset their passwords, or disable access.
              Disabled accounts are signed out. The system administrator account cannot be disabled here.
            </p>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {notice}
        </div>
      )}

      <section className="rounded-xl border border-[#E5E7EB] bg-white p-5 dark:border-[#232E3B] dark:bg-[#131A22] sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]">
            <UserRoundPlus className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">Create administrator account</h2>
            <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8]">New accounts receive diner-administrator access, not system privileges.</p>
          </div>
        </div>

        <form onSubmit={(event) => void createAccount(event)} className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Full name</span>
            <input
              required
              minLength={2}
              maxLength={150}
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="h-10 w-full rounded-lg border border-[#D5DCE5] bg-white px-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#334155] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Email address</span>
            <input
              required
              type="email"
              maxLength={255}
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="h-10 w-full rounded-lg border border-[#D5DCE5] bg-white px-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#334155] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Institution</span>
            <input
              required
              minLength={2}
              maxLength={150}
              value={institutionName}
              onChange={(event) => setInstitutionName(event.target.value)}
              className="h-10 w-full rounded-lg border border-[#D5DCE5] bg-white px-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#334155] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Initial password</span>
            <input
              required
              type="password"
              minLength={12}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="h-10 w-full rounded-lg border border-[#D5DCE5] bg-white px-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#334155] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]">Confirm password</span>
            <input
              required
              type="password"
              minLength={12}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="h-10 w-full rounded-lg border border-[#D5DCE5] bg-white px-3 text-[14px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#334155] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
            />
          </label>
          <div className="flex flex-col justify-between gap-3 sm:col-span-2 sm:flex-row sm:items-center">
            <p className="text-[12px] leading-5 text-[#64748B] dark:text-[#94A3B8]">
              Use at least 12 characters. Share the initial password securely; it is never shown again here.
            </p>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 text-[13px] font-semibold text-white hover:bg-[#0D645D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#14B8A6] dark:text-[#08201E]"
            >
              <Plus className="h-4 w-4" />
              {saving ? 'Creating…' : 'Create account'}
            </button>
          </div>
        </form>
      </section>

      <section className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white dark:border-[#232E3B] dark:bg-[#131A22]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4 dark:border-[#232E3B] sm:px-6">
          <div>
            <h2 className="font-display text-[17px] font-semibold text-[#111827] dark:text-[#F1F5F9]">Administrator accounts</h2>
            <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
              {accounts.length} account{accounts.length === 1 ? '' : 's'} · Passwords are never displayed.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAccounts()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#D5DCE5] px-3 text-[13px] font-medium text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#334155] dark:text-[#CBD5E1] dark:hover:bg-[#1A232E]"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loading ? (
          <p className="px-6 py-10 text-center text-[13px] text-[#64748B] dark:text-[#94A3B8]">Loading accounts…</p>
        ) : accounts.length === 0 ? (
          <p className="px-6 py-10 text-center text-[13px] text-[#64748B] dark:text-[#94A3B8]">No administrator accounts found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:bg-[#0F151C] dark:text-[#94A3B8]">
                <tr>
                  <th className="px-5 py-3 sm:px-6">Administrator</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right sm:px-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B]">
                {accounts.map((account) => {
                  const isSystemAdmin = account.role === 'System Administrator';
                  const isBusy = busyEmail === account.email;
                  return (
                    <tr key={account.email}>
                      <td className="px-5 py-4 sm:px-6">
                        <p className="text-[13px] font-semibold text-[#111827] dark:text-[#F1F5F9]">{account.name}</p>
                        <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8]">{account.email}</p>
                        <p className="mt-0.5 text-[11px] text-[#94A3B8] dark:text-[#64748B]">{account.institutionName}</p>
                      </td>
                      <td className="px-5 py-4 text-[12px] text-[#475569] dark:text-[#CBD5E1]">{account.role}</td>
                      <td className="px-5 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          account.isActive
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}>
                          {account.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-5 py-4 sm:px-6">
                        <div className="flex justify-end gap-2">
                          {!isSystemAdmin && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setResettingEmail(account.email);
                                  setResetPassword('');
                                  setConfirmResetPassword('');
                                  setError('');
                                  setNotice('');
                                }}
                                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D5DCE5] px-2.5 text-[11px] font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#334155] dark:text-[#CBD5E1] dark:hover:bg-[#1A232E]"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                Reset password
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void setAccountActive(account)}
                                className={`inline-flex h-8 items-center rounded-md px-2.5 text-[11px] font-semibold disabled:opacity-50 ${
                                  account.isActive
                                    ? 'border border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40'
                                    : 'border border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40'
                                }`}
                              >
                                {account.isActive ? 'Disable' : 'Enable'}
                              </button>
                            </>
                          )}
                          {isSystemAdmin && (
                            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Protected owner</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {resettingEmail && (
        <section className="rounded-xl border border-[#D5DCE5] bg-white p-5 dark:border-[#334155] dark:bg-[#131A22] sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F1F5F9]">Reset password</h2>
              <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">{resettingEmail}</p>
            </div>
            <button
              type="button"
              onClick={() => setResettingEmail('')}
              className="text-[12px] font-semibold text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:text-white"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={(event) => void savePasswordReset(event)} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <input
              required
              type="password"
              minLength={12}
              autoComplete="new-password"
              aria-label="New password"
              placeholder="New password (12+ characters)"
              value={resetPassword}
              onChange={(event) => setResetPassword(event.target.value)}
              className="h-10 rounded-lg border border-[#D5DCE5] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#334155] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
            />
            <input
              required
              type="password"
              minLength={12}
              autoComplete="new-password"
              aria-label="Confirm new password"
              placeholder="Confirm new password"
              value={confirmResetPassword}
              onChange={(event) => setConfirmResetPassword(event.target.value)}
              className="h-10 rounded-lg border border-[#D5DCE5] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 dark:border-[#334155] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
            />
            <button
              type="submit"
              disabled={busyEmail === resettingEmail}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-[#0F766E] px-4 text-[13px] font-semibold text-white hover:bg-[#0D645D] disabled:opacity-60 dark:bg-[#14B8A6] dark:text-[#08201E]"
            >
              {busyEmail === resettingEmail ? 'Saving…' : 'Set password'}
            </button>
            <p className="text-[12px] leading-5 text-[#64748B] dark:text-[#94A3B8] sm:col-span-3">
              This signs the account out of existing sessions. Share its new password using a secure channel.
            </p>
          </form>
        </section>
      )}
    </div>
  );
}
