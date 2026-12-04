'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import api from '@/lib/api';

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

  const inputBase = "w-full rounded-lg px-4 py-2.5 text-base sm:text-sm text-gray-900 placeholder-gray-500 outline-none border border-gray-200 bg-white transition-all duration-150";

  return (
    <div className="relative min-h-screen flex items-center justify-center px-4 overflow-hidden" style={{ background: '#111736' }}>
      {/* Atmosphere: soft overlapping blooms on deep navy, like light through
          cloud. Pure CSS gradients — no image to download, nothing to animate,
          and it degrades to the flat navy if gradients are unsupported. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: [
            'radial-gradient(42rem 30rem at 12% 8%, rgba(15,118,110,0.40), transparent 70%)',
            'radial-gradient(34rem 26rem at 88% 18%, rgba(67,56,202,0.38), transparent 72%)',
            'radial-gradient(40rem 28rem at 78% 92%, rgba(199,48,9,0.26), transparent 70%)',
            'radial-gradient(30rem 22rem at 20% 88%, rgba(63,98,18,0.26), transparent 72%)',
          ].join(','),
        }}
      />
      {/* A faint horizon line lifts the card off the background. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 h-px"
        style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.10), transparent)' }}
      />

      <div className="relative w-full max-w-sm">

        {/* Card */}
        <div
          className="bg-white rounded-2xl p-8"
          style={{ boxShadow: '0 24px 60px -12px rgba(8,12,32,0.55), 0 0 0 1px rgba(255,255,255,0.08)' }}
        >

          {/* Logo + Brand */}
          <div className="flex items-center justify-center gap-2.5 mb-8">
            <Image src="/logo.png" width={40} height={40} alt="Fluxus" className="rounded-lg" />
            <h1 className="text-xl font-bold tracking-tight" style={{ color: '#37352F' }}>FluxusTeam</h1>
          </div>

          {/* Tab switcher — underline style */}
          <div className="flex border-b border-gray-200 mb-6">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                onClick={() => { setMode(m); setError(''); }}
                className="flex-1 pb-2.5 text-sm font-semibold transition-all duration-150 relative"
                style={{
                  color: mode === m ? '#37352F' : '#6b7280',
                }}
              >
                {m === 'login' ? 'Sign In' : 'Register'}
                {mode === m && (
                  <span
                    className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full"
                    style={{ background: '#C2410C' }}
                  />
                )}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">Full Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputBase}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = '#C2410C';
                    e.currentTarget.style.boxShadow = '0 0 0 3px rgba(194,65,12,0.1)';
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = '#e5e7eb';
                    e.currentTarget.style.boxShadow = 'none';
                  }}
                  placeholder="John Doe"
                  required
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputBase}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = '#C2410C';
                  e.currentTarget.style.boxShadow = '0 0 0 3px rgba(194,65,12,0.1)';
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = '#e5e7eb';
                  e.currentTarget.style.boxShadow = 'none';
                }}
                placeholder="you@example.com"
                required
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-gray-500">Password</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => setShowForgotMsg((p) => !p)}
                    className="text-xs text-gray-500 hover:text-gray-600 transition-colors"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className={inputBase}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = '#C2410C';
                  e.currentTarget.style.boxShadow = '0 0 0 3px rgba(194,65,12,0.1)';
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = '#e5e7eb';
                  e.currentTarget.style.boxShadow = 'none';
                }}
                placeholder="Your password"
                required
              />
            </div>

            {showForgotMsg && mode === 'login' && (
              <div className="rounded-lg px-4 py-3 text-sm text-gray-600 bg-gray-50 border border-gray-200">
                Contact Femi to reset your password.
              </div>
            )}

            {error && (
              <div className="rounded-lg px-4 py-3 text-sm font-medium text-red-700 bg-red-50 border border-red-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 sm:py-2.5 min-h-[44px] rounded-lg text-sm font-bold text-white transition-all duration-150 mt-1"
              style={{
                background: loading ? '#f0a08a' : '#C2410C',
                opacity: loading ? 0.8 : 1,
              }}
              onMouseEnter={(e) => { if (!loading) e.currentTarget.style.background = '#C2410C'; }}
              onMouseLeave={(e) => { if (!loading) e.currentTarget.style.background = '#C2410C'; }}
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

        </div>
      </div>
    </div>
  );
}
