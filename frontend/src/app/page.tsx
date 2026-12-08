'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import AuthLayout, { authButton, authInput, authLabel } from '@/components/AuthLayout';

/** Sign in and register, on one page, in the playful auth frame. */
export default function AuthPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ email: '', password: '', name: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showForgotMsg, setShowForgotMsg] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload = mode === 'login'
        ? { email: form.email, password: form.password }
        : form;
      const { data } = await api.post(endpoint, payload);
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      router.push(data.user.mustChangePassword ? '/change-password' : '/dashboard');
    } catch (err: any) {
      setError(err.response?.data?.error || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const switchTo = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
    setShowForgotMsg(false);
  };

  const input = authInput;
  const label = authLabel;
  const signIn = mode === 'login';

  return (
    <AuthLayout>
      <div className="flex flex-col gap-2.5">
        <h1 className="text-[32px] sm:text-[36px] leading-[1.1] font-extrabold tracking-[-0.03em]">
          {signIn ? (
            <>
              Hey, welcome back{' '}
              <span className="auth-wave" aria-hidden="true">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#C2410C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block align-[-4px]">
                  <path d="M8 13V5.5a1.5 1.5 0 013 0V12M11 11.5v-8a1.5 1.5 0 013 0V12M14 11.5V5a1.5 1.5 0 013 0v7M17 11.5V8a1.5 1.5 0 013 0v6a8 8 0 01-8 8h-1a8 8 0 01-6.2-3L3 16.4a1.6 1.6 0 012.3-2.2L8 16" />
                </svg>
              </span>
            </>
          ) : (
            'Join the crew'
          )}
        </h1>
        <p className="text-[15px] text-muted">
          {signIn
            ? 'Your tickets missed you. They have been sitting in To Do, thinking about their life choices.'
            : 'One minute to set up. A lifetime of satisfying drags to Done.'}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {!signIn && (
          <div>
            <label htmlFor="auth-name" className={label}>What should we call you?</label>
            <input
              id="auth-name"
              type="text"
              autoComplete="name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={input}
              placeholder="Your full name"
              required
            />
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className={label}>Email</label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className={input}
            placeholder="you@company.com"
            required
          />
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-3 mb-1.5">
            <label htmlFor="auth-password" className="text-[13px] font-semibold text-ink">Password</label>
            {signIn && (
              <button
                type="button"
                onClick={() => setShowForgotMsg((p) => !p)}
                aria-expanded={showForgotMsg}
                className="text-[13px] text-muted hover:underline"
              >
                Forgot it? Happens to the best of us
              </button>
            )}
          </div>
          <input
            id="auth-password"
            type="password"
            autoComplete={signIn ? 'current-password' : 'new-password'}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className={input}
            required
          />
          {!signIn && <p className="text-xs text-muted mt-1.5">Make it a good one.</p>}
        </div>

        {showForgotMsg && signIn && (
          <div className="rounded-xl px-4 py-3 text-sm text-ink bg-canvas border border-line">
            Contact Femi to reset your password.
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl px-4 py-3 text-sm font-medium text-red-700 bg-red-50 border border-red-200">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className={authButton}
        >
          {loading ? 'One moment…' : signIn ? "Let's get to work" : 'Count me in'}
        </button>
      </form>

      <p className="text-center text-muted">
        {signIn ? 'New here? ' : 'Been here before? '}
        <button
          type="button"
          onClick={() => switchTo(signIn ? 'register' : 'login')}
          className="font-bold text-accent hover:underline"
        >
          {signIn ? 'Join the crew' : 'Sign in'}
        </button>
      </p>
    </AuthLayout>
  );
}
