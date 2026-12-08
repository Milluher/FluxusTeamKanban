'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import api from '@/lib/api';

/**
 * Sign in and register, on one page. The playful version from the redesign:
 * the form on the left in friendly words, and on wide screens a decorative
 * panel of floating ticket cards on the right. The panel is hidden from screen
 * readers and stops moving for anyone who has asked their device for less
 * motion (see the `auth-` rules in globals.css).
 */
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

  const input =
    'w-full h-[46px] rounded-xl px-3.5 text-base sm:text-[15px] text-ink placeholder:text-[#9B9A97] bg-white border-2 border-line outline-none transition-shadow focus:border-accent focus:shadow-[0_0_0_4px_rgba(194,65,12,0.14)]';
  const label = 'block text-[13px] font-semibold text-ink mb-1.5';
  const signIn = mode === 'login';

  return (
    <div className="min-h-screen bg-white text-ink flex flex-wrap gap-4 p-4">
      <section className="flex-1 basis-[440px] min-w-0 flex flex-col px-2 sm:px-6 pt-6 pb-4">
        <div className="flex items-center gap-2.5">
          <Image src="/logo.png" width={33} height={30} alt="" className="object-contain" />
          <span className="font-bold text-lg">FluxusTeam</span>
        </div>

        <main className="flex-1 w-full max-w-[380px] mx-auto flex flex-col justify-center gap-7 py-12">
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
              className="auth-go mt-1.5 h-[50px] rounded-xl bg-accent text-white text-base font-bold disabled:opacity-70 disabled:cursor-wait"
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
        </main>
      </section>

      {/* Decoration only: hidden from screen readers, and below `lg` the form
          has the screen to itself. */}
      <aside
        aria-hidden="true"
        className="hidden lg:block flex-1 basis-[440px] min-w-0 min-h-[560px] relative overflow-hidden rounded-[28px] bg-[#FFF1E6]"
      >
        <p className="absolute left-[10%] right-[10%] top-[9%] text-[44px] leading-[1.05] font-extrabold tracking-[-0.03em]">
          Drag it.<br />Drop it.<br /><span className="text-accent">Done it.</span>
        </p>

        <div className="auth-bob absolute left-[12%] top-[46%] w-[220px]">
          <div className="-rotate-6 bg-white rounded-[14px] p-3.5 shadow-[0_10px_24px_rgba(124,45,18,0.12)] flex flex-col gap-2.5">
            <span className="font-semibold text-sm">Ship the new login page</span>
            <span className="self-start text-xs font-semibold px-2 py-0.5 rounded-full bg-[#E7F3EE] text-[#25694B]">Done</span>
          </div>
        </div>

        <div className="auth-bob absolute right-[12%] top-[40%] w-[200px] [animation-delay:-2s]">
          <div className="rotate-[5deg] bg-[#FFF8C5] rounded p-4 shadow-[0_10px_24px_rgba(124,45,18,0.12)] text-[15px] leading-snug text-[#5C4A0B]">
            Remember: tea before stand-up.
          </div>
        </div>

        <div className="auth-bob absolute left-[34%] bottom-[10%] w-[230px] [animation-delay:-4s]">
          <div className="rotate-[3deg] bg-white rounded-[14px] p-3.5 shadow-[0_10px_24px_rgba(124,45,18,0.12)] flex flex-col gap-2.5">
            <span className="font-semibold text-sm">Fix that one bug. You know the one.</span>
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C]">
              <span className="w-[7px] h-[7px] rounded-full bg-[#B91C1C]" />Urgent
            </span>
          </div>
          <svg width="30" height="30" viewBox="0 0 24 24" className="absolute -right-3.5 -bottom-4">
            <path d="M5 3l14 7-6 2-2 6z" fill="#37352F" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        </div>

        <span className="absolute left-[8%] bottom-[22%] w-3.5 h-3.5 rounded-full bg-accent" />
        <span className="absolute right-[18%] top-[30%] w-3 h-3 bg-[#9065B0] rotate-[20deg]" />
        <span className="absolute right-[9%] bottom-[18%] w-[18px] h-[18px] border-[3px] border-[#448361] rounded-full" />
        <span className="absolute left-[52%] top-[36%] w-2.5 h-2.5 rounded-full bg-[#2F6FB3]" />
        <svg width="60" height="20" viewBox="0 0 60 20" className="absolute right-[24%] bottom-[32%]">
          <path d="M2 10c6-8 10 8 16 0s10 8 16 0 10 8 16 0" fill="none" stroke="#CB912F" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </aside>
    </div>
  );
}
