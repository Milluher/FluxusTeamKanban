/**
 * The two badges, WhatsApp-style.
 *
 * A count says how many things are waiting on you, and stays until you deal
 * with them. A dot says something changed since you last looked, and goes when
 * you look. Both are decorative to a screen reader: the control they sit on
 * carries the same information in its accessible name.
 */

const ACCENT = '#C2410C';

export function CountBadge({ count, className = '' }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden="true"
      data-badge="count"
      className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-none text-white flex-shrink-0 ${className}`}
      style={{ background: ACCENT }}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

export function DotBadge({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-badge="dot"
      className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${className}`}
      style={{ background: ACCENT }}
    />
  );
}

/** The words a badge stands for, appended to the control's accessible name. */
export function badgeDescription(count: number, dot: boolean, countNoun: string): string {
  if (count > 0) return `, ${count} ${countNoun}`;
  if (dot) return ', new since you last looked';
  return '';
}
