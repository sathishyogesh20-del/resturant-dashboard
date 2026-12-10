import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, UtensilsCrossed } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import ThemeToggle from '../../components/ThemeToggle';
import AdminLayout from './AdminLayout';

export default function AdminAuthGate() {
  const [status, setStatus] = useState({ loading: true, hasPasscode: true, authenticated: false });
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const { addToast } = useToast();

  const checkAuthStatus = useCallback(async () => {
    try {
      const res = await apiRequest('/api/admin/auth/status');
      setStatus({
        loading: false,
        hasPasscode: Boolean(res.hasPasscode),
        authenticated: Boolean(res.authenticated),
      });
    } catch (err) {
      setStatus({ loading: false, hasPasscode: true, authenticated: false });
      setErrorMsg(err.message || 'Unable to verify admin status.');
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  const handleSetup = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (passcode.length < 6) {
      setErrorMsg('Passcode must be at least 6 characters.');
      return;
    }
    if (passcode !== confirmPasscode) {
      setErrorMsg('Passcodes do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/admin/auth/setup', {
        method: 'POST',
        body: { passcode, confirmPasscode },
      });
      setPasscode('');
      setConfirmPasscode('');
      addToast('Admin passcode created! Welcome to the dashboard.', 'success');
      setStatus({ loading: false, hasPasscode: true, authenticated: true });
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save passcode.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!passcode) {
      setErrorMsg('Please enter your admin passcode.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/admin/auth/login', {
        method: 'POST',
        body: { passcode },
      });
      setPasscode('');
      addToast('Signed in to Admin Portal.', 'success');
      setStatus({ loading: false, hasPasscode: true, authenticated: true });
    } catch (err) {
      setErrorMsg(err.message || 'Invalid passcode.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoggedOut = () => {
    setStatus((prev) => ({ ...prev, authenticated: false }));
    setPasscode('');
    setErrorMsg('');
  };

  if (status.loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] dark:bg-[#111110]">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-amber-600 border-t-transparent" />
      </div>
    );
  }

  if (status.authenticated) {
    return <AdminLayout onLogout={handleLoggedOut} />;
  }

  const isSetup = !status.hasPasscode;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF8F5] px-4 py-12 dark:bg-[#111110]">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 shadow-lg dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-600 text-white shadow-sm">
            {isSetup ? <ShieldCheck className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            <UtensilsCrossed className="h-3.5 w-3.5" />
            Admin &amp; Kitchen Portal
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-stone-900 dark:text-stone-100">
            {isSetup ? 'Set your secret admin passcode' : 'Admin Passcode Login'}
          </h1>
          <p className="mt-1.5 text-sm text-stone-500 dark:text-stone-400">
            {isSetup
              ? 'First-run setup: choose a passcode (minimum 6 characters) to protect kitchen orders, invoices, and menu controls.'
              : 'Enter your secret passcode to manage live table orders, menu items, and invoices.'}
          </p>
        </div>

        <form onSubmit={isSetup ? handleSetup : handleLogin} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="admin-passcode"
              className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400"
            >
              {isSetup ? 'New Admin Passcode' : 'Secret Passcode'}
            </label>
            <div className="relative mt-1.5">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                id="admin-passcode"
                type="password"
                autoFocus
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={isSetup ? 'At least 6 characters' : 'Enter passcode'}
                className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
              />
            </div>
          </div>

          {isSetup && (
            <div>
              <label
                htmlFor="admin-confirm-passcode"
                className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400"
              >
                Confirm Passcode
              </label>
              <div className="relative mt-1.5">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  id="admin-confirm-passcode"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Repeat passcode"
                  className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
          >
            {submitting
              ? 'Verifying...'
              : isSetup
                ? 'Save Passcode & Enter Dashboard'
                : 'Unlock Admin Dashboard'}
          </button>
        </form>
      </div>
    </div>
  );
}
