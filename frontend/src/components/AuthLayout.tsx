'use client';
import type { ReactNode } from 'react';
import Image from 'next/image';

/**
 * The frame shared by the sign-in, register and reset-password pages: the
 * logo and a narrow form column on the left, and on wide screens the playful
 * panel of floating ticket cards on the right. The panel is decoration only:
 * hidden from screen readers and from phones, and still under reduced motion
 * (see the `auth-` rules in globals.css).
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-white text-ink flex flex-wrap gap-4 p-4">
      <section className="flex-1 basis-[440px] min-w-0 flex flex-col px-2 sm:px-6 pt-6 pb-4">
        <div className="flex items-center gap-2.5">
          <Image src="/logo.png" width={33} height={30} alt="" className="object-contain" />
          <span className="font-bold text-lg">FluxusTeam</span>
        </div>

        <main className="flex-1 w-full max-w-[380px] mx-auto flex flex-col justify-center gap-7 py-12">
          {children}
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

/** The field styles every auth form uses, so the pages cannot drift apart. */
export const authInput =
  'w-full h-[46px] rounded-xl px-3.5 text-base sm:text-[15px] text-ink placeholder:text-[#9B9A97] bg-white border-2 border-line outline-none transition-shadow focus:border-accent focus:shadow-[0_0_0_4px_rgba(194,65,12,0.14)]';
export const authLabel = 'block text-[13px] font-semibold text-ink mb-1.5';
export const authButton =
  'auth-go mt-1.5 h-[50px] rounded-xl bg-accent text-white text-base font-bold disabled:opacity-70 disabled:cursor-wait';
