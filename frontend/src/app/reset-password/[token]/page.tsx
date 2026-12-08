'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import api from '@/lib/api';
import AuthLayout, { authButton, authInput, authLabel } from '@/components/AuthLayout';

/** Set a new password from a reset link, in the same playful frame as sign-in. */
export default function ResetPasswordPage() {
  const router = useRouter();
  const { token } = useParams();
  const [form, setForm] = useState({ newPassword: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  // If already logged in, log out first so they go through proper login after reset
  useEffect(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (form.newPassword !== form.confirmPassword) {
      setError('Those two passwords do not match. Try typing them again.');
      return;
    }
    if (form.newPassword.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    setLoading(true);
    try {
      await api.post(`/auth/reset-password/${token}`, { newPassword: form.newPassword });
      setSuccess(true);
      setTimeout(() => router.push('/'), 3000);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <AuthLayout>
        <div className="flex flex-col gap-4" role="status">
          <span className="w-14 h-14 rounded-2xl bg-[#E7F3EE] flex items-center justify-center" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#25694B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
          <h1 className="text-[32px] sm:text-[36px] leading-[1.1] font-extrabold tracking-[-0.03em]">You&rsquo;re all set</h1>
          <p className="text-[15px] text-muted">New password saved. Taking you to sign in now.</p>
          <Link href="/" className="font-bold text-accent hover:underline self-start">Sign in now</Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="flex flex-col gap-2.5">
        <h1 className="text-[32px] sm:text-[36px] leading-[1.1] font-extrabold tracking-[-0.03em]">Fresh start</h1>
        <p className="text-[15px] text-muted">Pick a new password. Something your future self will remember.</p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label htmlFor="reset-new" className={authLabel}>New password</label>
          <input
            id="reset-new"
            type="password"
            autoComplete="new-password"
            value={form.newPassword}
            onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
            className={authInput}
            required
            minLength={6}
          />
          <p className="text-xs text-muted mt-1.5">At least 6 characters.</p>
        </div>
        <div>
          <label htmlFor="reset-confirm" className={authLabel}>Type it once more</label>
          <input
            id="reset-confirm"
            type="password"
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
            className={authInput}
            required
          />
        </div>

        {error && (
          <div role="alert" className="rounded-xl px-4 py-3 text-sm font-medium text-red-700 bg-red-50 border border-red-200">
            {error}
          </div>
        )}

        <button type="submit" disabled={loading} className={authButton}>
          {loading ? 'Saving…' : 'Save my new password'}
        </button>
      </form>

      <p className="text-center text-muted">
        Remembered it after all? <Link href="/" className="font-bold text-accent hover:underline">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
