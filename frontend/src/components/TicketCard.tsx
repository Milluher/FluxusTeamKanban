'use client';
import { useMemo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Ticket } from '@/types';
import { descriptionPreview } from '@/lib/richText';
import { formatSprintDates } from '@/lib/formatDate';
import Avatar from './Avatar';

const TYPE_STYLES: Record<string, string> = {
  mobile: 'bg-blue-50 text-blue-600',
  design: 'bg-pink-50 text-pink-700',
  product: 'bg-purple-50 text-purple-600',
  backend: 'bg-gray-100 text-gray-600',
  frontend: 'bg-green-50 text-green-700',
};

// Priority is a small coloured dot and a word, not a chip: on a board full of
// cards, a chip on every one is what made the whole thing loud.
const PRIORITY_CONFIG: Record<string, { label: string; color: string }> = {
  low:    { label: 'Low',    color: '#6F6E69' },
  medium: { label: 'Medium', color: '#6F6E69' },
  high:   { label: 'High',   color: '#B45309' },
  urgent: { label: 'Urgent', color: '#B91C1C' },
};

/** First name only on a card: full names were truncating mid-surname. */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

interface Props {
  ticket: Ticket;
  onClick: () => void;
  isDragging?: boolean;
  columnColor?: string;
  activeMemberIds?: Set<string>;
  /**
   * The board this ticket was created on. Shown as a property on the card, for
   * views that mix boards together ("My tickets") — on a board of its own the
   * board is the page you are already looking at, so it is left off.
   */
  boardName?: string;
  /**
   * The sprint this ticket is in. Like `boardName`, only for views that mix
   * boards: a sprint board already filters by sprint, so the card need not
   * repeat it there.
   */
  sprint?: { title: string; endDate: string | null } | null;
}

export default function TicketCard({ ticket, onClick, isDragging, columnColor = '#C2410C', activeMemberIds, boardName, sprint }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging: isSortableDragging } = useSortable({ id: ticket.id });

  const priorityCfg = ticket.priority ? PRIORITY_CONFIG[ticket.priority] : null;

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isSortableDragging ? 0.35 : 1,
    background: 'white',
    border: '1px solid #E9E9E7',
    borderRadius: '8px',
    padding: '12px',
    cursor: 'pointer',
    position: 'relative',
    // Not `none`, which is the usual advice for a draggable: that would hand
    // every touch on a card to the drag sensor and leave the board unscrollable,
    // since the board is mostly cards. `manipulation` keeps panning and lets the
    // press-and-hold sensor claim the gesture once it fires, while still killing
    // the double-tap zoom delay that makes a tap feel sluggish.
    touchAction: 'manipulation',
    // A long press on mobile otherwise raises the text-selection/callout UI on
    // top of the drag that press is starting.
    WebkitUserSelect: 'none',
    userSelect: 'none',
    WebkitTouchCallout: 'none',
    ...(isDragging
      ? {
          transform: 'rotate(1.5deg)',
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
          border: '1px solid #D3D3CF',
        }
      : {}),
  };

  const commentCount = ticket._count?.comments ?? ticket.comments?.length ?? 0;

  // Descriptions are stored as rich-text HTML; cards show the text behind it,
  // or a tally when the description is a checklist.
  const preview = useMemo(() => descriptionPreview(ticket.description), [ticket.description]);

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      onMouseEnter={(e) => {
        if (!isSortableDragging) {
          const el = e.currentTarget as HTMLDivElement;
          el.style.borderColor = '#D3D3CF';
          el.style.boxShadow = '0 1px 3px rgba(15,15,15,0.07)';
        }
      }}
      onMouseLeave={(e) => {
        if (!isSortableDragging) {
          const el = e.currentTarget as HTMLDivElement;
          el.style.borderColor = '#E9E9E7';
          el.style.boxShadow = 'none';
        }
      }}
    >
      {/* Board — only in views that mix boards together */}
      {boardName && (
        <div className="mb-1.5 flex">
          <span className="inline-flex items-center gap-1 min-w-0 text-xs font-medium px-1.5 py-0.5 rounded bg-canvas text-muted">
            <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" className="flex-shrink-0" aria-hidden="true">
              <path d="M3 3h6v12H3V3zm8 0h6v8h-6V3zm8 0h2v18h-2V3zM3 17h6v4H3v-4zm8-4h6v8h-6v-8z"/>
            </svg>
            <span className="truncate">{boardName}</span>
          </span>
        </div>
      )}

      {/* Title */}
      <p className="text-sm font-medium text-ink mb-2 line-clamp-2 leading-5">
        {ticket.title}
      </p>

      {/* Description — plain text, or checklist progress when there are task items */}
      {preview.kind === 'text' && (
        <p className="text-xs text-muted leading-relaxed mb-2.5 line-clamp-2">
          {preview.text}
        </p>
      )}
      {preview.kind === 'checklist' && (() => {
        const complete = preview.done === preview.total;
        const fill = complete ? '#448361' : '#9B9A97';
        return (
          <div className="mb-2.5">
            <span className="text-xs" style={{ color: complete ? '#25694B' : '#6F6E69' }}>
              {preview.done} of {preview.total} done
            </span>
            <div
              className="mt-1 h-[3px] w-full rounded-full overflow-hidden"
              style={{ background: '#EFEFED' }}
              role="progressbar"
              aria-label={`Checklist: ${preview.done} of ${preview.total} done`}
              aria-valuenow={preview.done}
              aria-valuemin={0}
              aria-valuemax={preview.total}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${(preview.done / preview.total) * 100}%`, background: fill }}
              />
            </div>
          </div>
        );
      })()}

      {/* Epic + Flow + Project */}
      {(ticket.epic || ticket.flow || ticket.project) && (
        <div className="mb-2.5 flex flex-wrap gap-1">
          {ticket.epic && (
            <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-[#FBF0DC] text-[#8A5A12]">
              {ticket.epic}
            </span>
          )}
          {ticket.flow && (
            <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-[#E7F3EE] text-[#25694B]">
              {ticket.flow}
            </span>
          )}
          {ticket.project && (
            <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-canvas text-[#5F5E5B]">
              {ticket.project}
            </span>
          )}
        </div>
      )}

      {/* Sprint — only in views that mix boards together */}
      {sprint && (() => {
        const dates = formatSprintDates(null, sprint.endDate);
        return (
          <div className="mb-2.5 flex items-center gap-1.5 text-xs text-muted min-w-0">
            <span className="truncate">{sprint.title}</span>
            {dates && (
              <>
                <span className="text-gray-300 flex-shrink-0" aria-hidden="true">·</span>
                <span className="whitespace-nowrap flex-shrink-0">{dates}</span>
              </>
            )}
          </div>
        );
      })()}

      {/* Footer: assignee + type + comment count */}
      <div className="flex items-center justify-between gap-2 mt-1">
        {ticket.assignee ? (() => {
          const inactive = activeMemberIds ? !activeMemberIds.has(ticket.assignee!.id) : false;
          return (
            <div className={`flex items-center gap-1.5 min-w-0 ${inactive ? 'opacity-40' : ''}`}>
              <Avatar name={ticket.assignee.name} className="w-5 h-5 text-[8px]" inactive={inactive} />
              <span className="text-xs text-muted truncate max-w-[110px]" title={ticket.assignee.name}>{firstName(ticket.assignee.name)}</span>
            </div>
          );
        })() : (
          <span className="text-xs text-muted">Unassigned</span>
        )}

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {priorityCfg && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: priorityCfg.color }}>
              <span aria-hidden="true" className="w-[7px] h-[7px] rounded-full" style={{ background: priorityCfg.color }} />
              {priorityCfg.label}
            </span>
          )}
          {commentCount > 0 && (
            <span
              className="flex items-center gap-1 text-xs text-muted"
              aria-label={`${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}`}
            >
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
              </svg>
              {commentCount}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
