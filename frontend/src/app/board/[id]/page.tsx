'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { useInactivityTimeout } from '@/lib/useInactivityTimeout';
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  DragStartEvent,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  closestCenter,
  pointerWithin,
  rectIntersection,
  getFirstCollision,
  UniqueIdentifier,
} from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';
import api from '@/lib/api';
import socket from '@/lib/socket';
import { Board, Ticket, User, Sprint } from '@/types';
import { formatSprintDates } from '@/lib/formatDate';
import { descriptionText } from '@/lib/richText';
import KanbanColumn from '@/components/KanbanColumn';
import TicketCard from '@/components/TicketCard';
import TicketModal from '@/components/TicketModal';
import CreateTicketModal from '@/components/CreateTicketModal';
import InviteMemberModal from '@/components/InviteMemberModal';
import PresenceTracker, { PresentUser } from '@/components/PresenceTracker';
import BoardInfo from '@/components/BoardInfo';
import BacklogSection from '@/components/BacklogSection';
import { CountBadge, DotBadge, badgeDescription } from '@/components/Badge';
import { markSeen, useBoardBadges } from '@/lib/boardBadges';
import BoardColumnPager from '@/components/BoardColumnPager';
import AppHeader from '@/components/AppHeader';
import BoardToolbar from '@/components/BoardToolbar';
import Avatar from '@/components/Avatar';
import LastLogin from '@/components/LastLogin';

type BoardTab = 'board' | 'backlog' | 'sprints' | 'overview';
const BOARD_TABS: { key: BoardTab; label: string }[] = [
  { key: 'board', label: 'Board' },
  { key: 'backlog', label: 'Backlog' },
  { key: 'sprints', label: 'Sprints' },
  { key: 'overview', label: 'Overview' },
];

/**
 * The sprint a board opens on: the one in progress if there is one, otherwise
 * the most recent one not yet completed. Null when every sprint is closed or
 * there are none, and the board says so instead of guessing.
 */
function currentSprint(list: Sprint[]): Sprint | null {
  const active = list.find((s) => s.status === 'active');
  if (active) return active;
  const open = list
    .filter((s) => (s.status ?? 'backlog') !== 'completed')
    .sort((a, b) => (b.startDate ?? b.createdAt).localeCompare(a.startDate ?? a.createdAt));
  return open[0] ?? null;
}

export default function BoardPage() {
  const params = useParams();
  const boardId = params.id as string;
  const router = useRouter();
  const [presentUsers, setPresentUsers] = useState<PresentUser[]>([]);
  const searchParams = useSearchParams();

  const [board, setBoard] = useState<Board | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTicket, setActiveTicket] = useState<Ticket | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createColumnId, setCreateColumnId] = useState<string>('');
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showMembersPanel, setShowMembersPanel] = useState(false);
  const membersPanelRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<Board | null>(null);
  // Tracks the column a ticket was dragged into — set in handleDragOver, read in handleDragEnd
  const dragTargetColRef = useRef<string | null>(null);

  // Sprint state
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [activeSprint, setActiveSprint] = useState<Sprint | null>(null);
  const [showCreateSprint, setShowCreateSprint] = useState(false);
  const [sprintForm, setSprintForm] = useState({ title: '', startDate: '', endDate: '' });
  const [creatingSprintLoading, setCreatingSprintLoading] = useState(false);
  const [deletingSprintId, setDeletingSprintId] = useState<string | null>(null);
  const [editDatesSprintId, setEditDatesSprintId] = useState<string | null>(null);
  const [editDatesForm, setEditDatesForm] = useState({ startDate: '', endDate: '' });
  const [updatingDates, setUpdatingDates] = useState(false);

  // Ticket filter state
  // Defaults to All: opening on Mine made a full sprint look empty to anyone
  // with nothing assigned. The last choice is restored per user per board below.
  const [filterMyTickets, setFilterMyTickets] = useState(false);
  const [mentionedTicketIds, setMentionedTicketIds] = useState<Set<string>>(new Set());

  // Board filter state (type, project, priority)
  const [filterType, setFilterType] = useState('');
  const [filterProject, setFilterProject] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterEpic, setFilterEpic] = useState('');
  const [filterFlow, setFilterFlow] = useState('');
  const [search, setSearch] = useState('');

  // The board is four views, one at a time, rather than one long page: the
  // sprint board (what most visits are for), the backlog, the sprint list and
  // the project overview. Kept in the address as ?tab= so a link or a reload
  // lands on the same one.
  const [tab, setTab] = useState<BoardTab>(() => {
    if (typeof window === 'undefined') return 'board';
    const q = new URLSearchParams(window.location.search).get('tab');
    return (BOARD_TABS.some((t) => t.key === q) ? q : 'board') as BoardTab;
  });
  // Badges on the tabs. Opening Sprints is looking at it, so its dot goes.
  const badges = useBoardBadges(boardId);
  useEffect(() => {
    if (tab === 'sprints' && boardId) markSeen(boardId, 'sprints');
  }, [tab, boardId]);

  const chooseTab = (next: BoardTab) => {
    setTab(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (next === 'board') url.searchParams.delete('tab');
      else url.searchParams.set('tab', next);
      window.history.replaceState(null, '', url.toString());
    }
  };
  // Opening a sprint, from wherever, shows its board.
  const openSprint = (sprint: Sprint) => {
    setActiveSprint(sprint);
    chooseTab('board');
  };

  useInactivityTimeout();
  // Keep boardRef always pointing at latest board so drag handlers can read current state
  useEffect(() => { boardRef.current = board; }, [board]);

  /**
   * Mouse and touch are separated on purpose, because the gesture that starts a
   * drag cannot be the same on both.
   *
   * With one PointerSensor and a distance threshold, any 8px swipe that began on
   * a card became a drag — and on a phone the board is a horizontally scrolling
   * strip of columns made almost entirely of cards, so scrolling it sideways was
   * nearly impossible. Every attempt picked a ticket up instead.
   *
   * So: a mouse drags after 8px of movement, as before. A finger has to press
   * and hold for 220ms first, which is long enough that a flick scrolls and
   * short enough not to feel broken. `tolerance` lets the finger wander 8px
   * during that hold without cancelling — nobody holds perfectly still.
   *
   * No KeyboardSensor: it activates on Enter and Space, which is what opens a
   * ticket from its card. Taking those keys for dragging would cost keyboard
   * users the ability to open anything.
   */
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  // Multi-container collision detection: prefer pointer-within (accurate column detection),
  // fall back to rect intersection, then closest center.
  const collisionDetection = useCallback((args: Parameters<typeof closestCenter>[0]) => {
    const pointerHits = pointerWithin(args);
    if (pointerHits.length > 0) {
      const firstHit = getFirstCollision(pointerHits, 'id');
      if (firstHit != null) return pointerHits;
    }
    const rectHits = rectIntersection(args);
    if (rectHits.length > 0) return rectHits;
    return closestCenter(args);
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem('user');
    if (!stored) { router.push('/'); return; }
    const u = JSON.parse(stored);
    if (u.mustChangePassword) { router.push('/change-password'); return; }
    setCurrentUser(u);
    loadBoard();
  }, [boardId]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (membersPanelRef.current && !membersPanelRef.current.contains(e.target as Node)) {
        setShowMembersPanel(false);
      }
    };
    if (showMembersPanel) document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showMembersPanel]);

  // Open ticket from URL param (e.g. from notification click)
  useEffect(() => {
    if (!board) return;
    const ticketId = searchParams.get('ticket');
    if (!ticketId) return;
    const ticket = board.columns.flatMap((c) => c.tickets).find((t) => t.id === ticketId);
    if (ticket) setSelectedTicket(ticket);
  }, [board?.id, searchParams]);

  useEffect(() => {
    if (!board) return;
    socket.connect();
    socket.emit('join-board', boardId);

    socket.on('ticket-created', (ticket: Ticket) => {
      setBoard((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          columns: prev.columns.map((col) =>
            col.id === ticket.columnId ? { ...col, tickets: [...col.tickets, ticket] } : col
          ),
        };
      });
    });

    socket.on('ticket-updated', (ticket: Ticket) => {
      setBoard((prev) => updateTicketInBoard(prev, ticket));
      setSelectedTicket((prev) => prev?.id === ticket.id ? ticket : prev);
    });

    socket.on('ticket-moved', (ticket: Ticket) => {
      setBoard((prev) => moveTicketInBoard(prev, ticket));
    });

    socket.on('ticket-deleted', (ticketId: string) => {
      setBoard((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          columns: prev.columns.map((col) => ({
            ...col,
            tickets: col.tickets.filter((t) => t.id !== ticketId),
          })),
        };
      });
      setSelectedTicket((prev) => prev?.id === ticketId ? null : prev);
    });

    socket.on('comment-added', ({ ticketId, comment }: any) => {
      setSelectedTicket((prev) => {
        if (!prev || prev.id !== ticketId) return prev;
        return { ...prev, comments: [...(prev.comments || []), comment] };
      });
    });

    socket.on('presence-update', ({ boardId: id, users }: { boardId: string; users: PresentUser[] }) => {
      if (id === boardId) setPresentUsers(users);
    });

    // Report whether this tab is in the foreground, so the tracker can tell
    // "working right now" from "left the board open in a background tab".
    const reportActivity = () => {
      socket.emit('board-activity', { boardId, idle: document.visibilityState === 'hidden' });
    };
    document.addEventListener('visibilitychange', reportActivity);
    reportActivity();

    socket.on('member-removed', ({ userId }: { userId: string }) => {
      if (userId === currentUser?.id) { router.push('/dashboard'); return; }
      setBoard((prev) => prev ? { ...prev, members: prev.members.filter((m) => m.user.id !== userId) } : prev);
    });

    return () => {
      document.removeEventListener('visibilitychange', reportActivity);
      socket.off('presence-update');
      setPresentUsers([]);
      socket.emit('leave-board', boardId);
      socket.off('ticket-created');
      socket.off('ticket-updated');
      socket.off('ticket-moved');
      socket.off('ticket-deleted');
      socket.off('comment-added');
      socket.off('member-removed');
      socket.disconnect();
    };
  }, [board?.id]);

  const removeMember = async (userId: string) => {
    try {
      await api.delete(`/boards/${boardId}/members/${userId}`);
      setBoard((prev) => prev ? { ...prev, members: prev.members.filter((m) => m.user.id !== userId) } : prev);
    } catch { /* handled by socket */ }
  };

  const loadBoard = async () => {
    try {
      const [{ data }, { data: sprintData }, { data: notifs }] = await Promise.all([
        api.get(`/boards/${boardId}`),
        api.get(`/boards/${boardId}/sprints`),
        api.get('/notifications'),
      ]);
      setBoard(data);
      setSprints(sprintData);
      setActiveSprint((open) => open ?? currentSprint(sprintData));
      const ids = new Set<string>(
        notifs
          .filter((n: any) => n.type === 'comment_mention' && n.ticketId)
          .map((n: any) => n.ticketId as string)
      );
      setMentionedTicketIds(ids);
    } catch { router.push('/dashboard'); }
    finally { setLoading(false); }
  };

  const updateTicketInBoard = (prev: Board | null, ticket: Ticket): Board | null => {
    if (!prev) return prev;
    return {
      ...prev,
      columns: prev.columns.map((col) => ({
        ...col,
        tickets: col.id === ticket.columnId
          ? col.tickets.some((t) => t.id === ticket.id)
            ? col.tickets.map((t) => t.id === ticket.id ? ticket : t)
            : [...col.tickets, ticket]
          : col.tickets.filter((t) => t.id !== ticket.id),
      })),
    };
  };

  const moveTicketInBoard = (prev: Board | null, ticket: Ticket): Board | null => {
    return updateTicketInBoard(prev, ticket);
  };

  const handleDragStart = (event: DragStartEvent) => {
    const ticket = findTicket(event.active.id as string);
    setActiveTicket(ticket || null);
    dragTargetColRef.current = null;
  };

  // Live update during drag — moves ticket between columns as cursor crosses boundaries.
  // All state reads happen inside setBoard's functional updater (receives latest prev, no stale closure).
  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) return;

    const ticketId = active.id as string;
    const overId = over.id as string;
    if (ticketId === overId) return;

    setBoard((prev) => {
      if (!prev) return prev;

      // Find dragged ticket and its source column in the latest state
      let ticket: Ticket | undefined;
      let sourceColId: string | undefined;
      for (const col of prev.columns) {
        const t = col.tickets.find((t) => t.id === ticketId);
        if (t) { ticket = t; sourceColId = col.id; break; }
      }
      if (!ticket || !sourceColId) return prev;

      // Resolve target column from the latest state
      let targetColId: string | undefined;
      if (prev.columns.some((c) => c.id === overId)) {
        targetColId = overId;
      } else {
        for (const col of prev.columns) {
          if (col.tickets.some((t) => t.id === overId)) { targetColId = col.id; break; }
        }
      }
      if (!targetColId || sourceColId === targetColId) return prev;

      // Track where the ticket landed so handleDragEnd can persist it reliably
      dragTargetColRef.current = targetColId;

      // Find insert position (when hovering over a specific ticket)
      const overTicketIdx = prev.columns
        .find((c) => c.id === targetColId)
        ?.tickets.findIndex((t) => t.id === overId) ?? -1;

      return {
        ...prev,
        columns: prev.columns.map((col) => {
          if (col.id === sourceColId) {
            return { ...col, tickets: col.tickets.filter((t) => t.id !== ticketId) };
          }
          if (col.id === targetColId) {
            const updated = [...col.tickets];
            const insertIdx = overTicketIdx >= 0 ? overTicketIdx : updated.length;
            updated.splice(insertIdx, 0, { ...ticket!, columnId: targetColId });
            return { ...col, tickets: updated };
          }
          return col;
        }),
      };
    });
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const originalTicket = activeTicket; // snapshot at drag start
    setActiveTicket(null);

    const { active, over } = event;
    const ticketId = active.id as string;
    const crossColTarget = dragTargetColRef.current;
    dragTargetColRef.current = null;

    if (!over || !originalTicket) {
      if (!over && !crossColTarget) loadBoard();
      return;
    }

    if (crossColTarget && crossColTarget !== originalTicket.columnId) {
      // Cross-column: handleDragOver already updated board state, just persist to server
      try {
        await api.patch(`/tickets/${ticketId}/move`, { columnId: crossColTarget, boardId });
      } catch { loadBoard(); }
      return;
    }

    // Same-column reorder
    const overId = over.id as string;
    if (ticketId === overId) return;

    const currentBoard = boardRef.current;
    if (!currentBoard) return;
    const col = currentBoard.columns.find((c) => c.id === originalTicket.columnId);
    if (!col) return;

    const oldIndex = col.tickets.findIndex((t) => t.id === ticketId);
    const newIndex = col.tickets.findIndex((t) => t.id === overId);
    if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;

    const reordered = arrayMove(col.tickets, oldIndex, newIndex);
    const colId = col.id;
    setBoard((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        columns: prev.columns.map((c) => c.id === colId ? { ...c, tickets: reordered } : c),
      };
    });
    try {
      await api.patch('/tickets/reorder', { columnId: colId, boardId, ticketIds: reordered.map((t) => t.id) });
    } catch { loadBoard(); }
  };

  const findTicket = (id: string): Ticket | undefined => {
    if (!board) return undefined;
    for (const col of board.columns) {
      const t = col.tickets.find((t) => t.id === id);
      if (t) return t;
    }
  };

  const createSprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sprintForm.title) return;
    setCreatingSprintLoading(true);
    try {
      const { data } = await api.post(`/boards/${boardId}/sprints`, sprintForm);
      setSprints((prev) => [...prev, data]);
      setSprintForm({ title: '', startDate: '', endDate: '' });
      setShowCreateSprint(false);
    } finally { setCreatingSprintLoading(false); }
  };

  const deleteSprint = async (sprintId: string) => {
    if (!confirm('Delete this sprint? Tickets will remain but will be unassigned from the sprint.')) return;
    setDeletingSprintId(sprintId);
    try {
      await api.delete(`/boards/${boardId}/sprints/${sprintId}`);
      setSprints((prev) => prev.filter((s) => s.id !== sprintId));
      if (activeSprint?.id === sprintId) setActiveSprint(null);
    } finally { setDeletingSprintId(null); }
  };

  const moveSprint = async (sprintId: string, status: string) => {
    try {
      const { data } = await api.patch(`/boards/${boardId}/sprints/${sprintId}`, { status });
      setSprints((prev) => prev.map((s) => s.id === sprintId ? { ...s, status: data.status } : s));
      if (activeSprint?.id === sprintId) setActiveSprint((prev) => prev ? { ...prev, status: data.status } : prev);
    } catch { /* silent — board is still functional */ }
  };

  const updateSprintDates = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDatesSprintId) return;
    setUpdatingDates(true);
    try {
      const { data } = await api.patch(`/boards/${boardId}/sprints/${editDatesSprintId}`, {
        startDate: editDatesForm.startDate || null,
        endDate: editDatesForm.endDate || null,
      });
      setSprints((prev) => prev.map((s) => s.id === editDatesSprintId ? { ...s, startDate: data.startDate, endDate: data.endDate } : s));
      if (activeSprint?.id === editDatesSprintId) setActiveSprint((prev) => prev ? { ...prev, startDate: data.startDate, endDate: data.endDate } : prev);
      setEditDatesSprintId(null);
    } finally { setUpdatingDates(false); }
  };

  /**
   * Moves a backlog ticket into a sprint.
   *
   * Scheduling is the act of deciding a piece of work is being done, which is
   * why it is an admin's call and why nothing in the backlog can be assigned
   * until it has happened. The server refuses a sprint that has ended or been
   * completed, so the error it returns is the one worth showing.
   *
   * The sprints are refetched rather than adjusted by hand: their ticket and
   * member tallies are computed server-side, and guessing at them here would
   * leave the cards disagreeing with the board.
   */
  const scheduleTicket = async (ticket: Ticket, sprintId: string) => {
    const { data } = await api.patch(`/tickets/${ticket.id}`, { sprintId, boardId });
    setBoard((prev) => updateTicketInBoard(prev, data));
    try {
      const { data: sprintData } = await api.get(`/boards/${boardId}/sprints`);
      setSprints(sprintData);
    } catch {
      // The ticket moved, which is the part that matters; the tallies catch up
      // on the next load.
    }
  };

  /** The DOM id a column is rendered with, so the mobile pager can reach it. */
  const columnDomId = useCallback((columnId: string) => `board-col-${columnId}`, []);

  const openCreateTicket = (columnId: string) => {
    setCreateColumnId(columnId);
    setShowCreateModal(true);
  };

  // Mine/All is remembered per user per board. localStorage keeps it out of the
  // schema; a missing or unreadable value just leaves the All default in place.
  const filterStorageKey = currentUser ? `fluxus:boardFilter:${currentUser.id}:${boardId}` : null;

  useEffect(() => {
    if (!filterStorageKey) return;
    try {
      const saved = localStorage.getItem(filterStorageKey);
      if (saved === 'mine' || saved === 'all') setFilterMyTickets(saved === 'mine');
    } catch {
      // Storage can be blocked (private browsing); the default stands.
    }
  }, [filterStorageKey]);

  const chooseFilter = (mine: boolean) => {
    setFilterMyTickets(mine);
    if (!filterStorageKey) return;
    try {
      localStorage.setItem(filterStorageKey, mine ? 'mine' : 'all');
    } catch {
      // Not persisting is acceptable; the session still reflects the choice.
    }
  };

  // Opens the existing edit-dates dialog, prefilled. Shared by the pencil icon
  // on a sprint card and the "Set dates" links that replaced the "— → —" placeholder.
  const openDateEditor = (sprint: Sprint) => {
    setEditDatesSprintId(sprint.id);
    setEditDatesForm({
      startDate: sprint.startDate ? sprint.startDate.slice(0, 10) : '',
      endDate: sprint.endDate ? sprint.endDate.slice(0, 10) : '',
    });
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-[#f7f8fa]">
      <div className="flex flex-col items-center gap-3">
        <div
          className="w-8 h-8 rounded-lg animate-pulse"
          style={{ background: '#37352F' }}
        />
        <p className="text-sm text-gray-500">Loading board...</p>
      </div>
    </div>
  );

  if (!board) return null;

  const isAdmin = currentUser?.role === 'admin' || board.members.find(m => m.user.id === currentUser?.id)?.role === 'admin';

  // Unique filter options derived from all board tickets
  const allBoardTickets = board.columns.flatMap((c) => c.tickets);
  const uniqueTypes = [...new Set(allBoardTickets.map((t) => t.type).filter((v): v is string => !!v))].sort();
  const uniqueProjects = [...new Set(allBoardTickets.map((t) => t.project).filter((v): v is string => !!v))].sort();
  const uniqueEpics = [...new Set(allBoardTickets.map((t) => t.epic).filter((v): v is string => !!v))].sort();
  const uniqueFlows = [...new Set(allBoardTickets.map((t) => t.flow).filter((v): v is string => !!v))].sort();
  const priorityOrder = ['low', 'medium', 'high', 'urgent'];
  const uniquePriorities = priorityOrder.filter((p) => allBoardTickets.some((t) => t.priority === p));
  const activeFilterCount = [filterType, filterProject, filterPriority, filterEpic, filterFlow, search.trim()].filter(Boolean).length;

  // Search looks at the title and the text behind the description's HTML, so
  // checklist items are findable even though cards only show a tally.
  const searchQuery = search.trim().toLowerCase();
  const matchesSearch = (t: Ticket) =>
    !searchQuery ||
    t.title.toLowerCase().includes(searchQuery) ||
    descriptionText(t.description).toLowerCase().includes(searchQuery);

  const applyTicketFilters = (tickets: Ticket[]) =>
    tickets.filter((t) =>
      (!filterType || t.type === filterType) &&
      (!filterProject || t.project === filterProject) &&
      (!filterPriority || t.priority === filterPriority) &&
      (!filterEpic || t.epic === filterEpic) &&
      (!filterFlow || t.flow === filterFlow) &&
      matchesSearch(t)
    );

  // A ticket with no sprint is in the backlog. That is the whole definition —
  // there is no backlog column and no backlog flag, so the two can never
  // disagree about where a ticket is.
  const backlogTickets = allBoardTickets
    .filter((t) => !t.sprintId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // The Backlog badge: backlog items handed to you that you have not finished,
  // such as a PRD approval or administrative block. Not the size of the whole
  // backlog, which is a pile to schedule rather than anything you owe.
  const doneColumnIds = new Set(board.columns.filter((c) => c.name === 'Done').map((c) => c.id));
  const myBacklogCount = backlogTickets.filter(
    (t) => t.assigneeId === currentUser?.id && !doneColumnIds.has(t.columnId)
  ).length;

  const sprintColumns = activeSprint
    ? board.columns.map((col) => ({
        ...col,
        tickets: col.tickets.filter((t) => t.sprintId === activeSprint.id),
      }))
    : board.columns;

  const myTicketsColumns = activeSprint && filterMyTickets
    ? sprintColumns.map((col) => ({
        ...col,
        tickets: col.tickets.filter((t) =>
          t.assigneeId === currentUser?.id || mentionedTicketIds.has(t.id)
        ),
      }))
    : sprintColumns;

  const visibleColumns = myTicketsColumns.map((col) => ({
    ...col,
    tickets: applyTicketFilters(col.tickets),
  }));

  // Counts behind the Mine/All toggle, and the "everything is hidden" case.
  // Only the sprint board has a toolbar, so these are all sprint-scoped.
  const countTickets = (cols: { tickets: Ticket[] }[]) =>
    cols.reduce((n, col) => n + col.tickets.length, 0);

  const isMyTicket = (t: Ticket) =>
    t.assigneeId === currentUser?.id || mentionedTicketIds.has(t.id);

  const scopeTotal = countTickets(sprintColumns);
  const allCount = countTickets(sprintColumns.map((c) => ({ tickets: applyTicketFilters(c.tickets) })));
  const mineCount = countTickets(
    sprintColumns.map((c) => ({ tickets: applyTicketFilters(c.tickets.filter(isMyTicket)) }))
  );
  const visibleCount = countTickets(visibleColumns);

  // One click back to everything: drop the Mine filter and any attribute filters.
  const clearFilters = () => {
    setFilterType('');
    setFilterProject('');
    setFilterPriority('');
    setFilterEpic('');
    setFilterFlow('');
    setSearch('');
  };

  // One click back to everything: drop the Mine filter and every other filter.
  const showEverything = () => {
    chooseFilter(false);
    clearFilters();
  };

  const toolbar = (
    <BoardToolbar
      mine={filterMyTickets}
      onMineChange={chooseFilter}
      counts={{ mine: mineCount, all: allCount }}
      filters={{ search, type: filterType, project: filterProject, epic: filterEpic, flow: filterFlow, priority: filterPriority }}
      onFilterChange={(patch) => {
        if (patch.search !== undefined) setSearch(patch.search);
        if (patch.type !== undefined) setFilterType(patch.type);
        if (patch.project !== undefined) setFilterProject(patch.project);
        if (patch.epic !== undefined) setFilterEpic(patch.epic);
        if (patch.flow !== undefined) setFilterFlow(patch.flow);
        if (patch.priority !== undefined) setFilterPriority(patch.priority);
      }}
      options={{ types: uniqueTypes, projects: uniqueProjects, epics: uniqueEpics, flows: uniqueFlows, priorities: uniquePriorities }}
      activeFilterCount={activeFilterCount}
      onClearFilters={clearFilters}
      onNewTicket={() => openCreateTicket(board.columns[0]?.id ?? '')}
    />
  );

  // Empty columns are ambiguous — a filter hiding every ticket looks identical to
  // a board with no tickets. Say which it is.
  const filterNotice =
    visibleCount === 0 && scopeTotal > 0 ? (
      <div className="mx-4 sm:mx-6 mt-4 sm:mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-gray-200 bg-white px-4 py-3">
        <span className="text-sm text-gray-600">
          {filterMyTickets && mineCount === 0
            ? `0 of ${allCount} ${allCount === 1 ? 'ticket is' : 'tickets are'} yours`
            : 'No tickets match the current filters'}
        </span>
        <button
          onClick={showEverything}
          className="text-xs font-semibold px-2.5 py-1 rounded-lg transition-all duration-150"
          style={{ color: '#C2410C', background: '#FFF4ED', border: '1px solid #fbd5c8' }}
        >
          Show all
        </button>
      </div>
    ) : null;

  return (
    <div className="min-h-screen flex flex-col bg-white">
      {/* Shared global header; the board name and board-only controls are passed in. */}
      <AppHeader
        user={currentUser}
        boardId={boardId}
        breadcrumb={
          <span className="font-medium text-sm text-ink truncate max-w-[160px] sm:max-w-none block">
            {board.name}
          </span>
        }
        menuExtras={
          <>
            <button
              type="button"
              role="menuitem"
              onClick={() => setShowMembersPanel(true)}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 min-h-[44px] text-sm font-medium text-gray-700 text-left hover:bg-gray-50 transition-colors"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-gray-500 flex-shrink-0" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              </svg>
              {board.members.length} {board.members.length === 1 ? 'member' : 'members'}
            </button>
            {isAdmin && (
              <button
                type="button"
                role="menuitem"
                onClick={() => setShowInviteModal(true)}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-left hover:bg-gray-50 transition-colors"
                style={{ color: '#C2410C' }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="flex-shrink-0" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="8.5" cy="7" r="4" />
                  <line x1="20" y1="8" x2="20" y2="14" />
                  <line x1="23" y1="11" x2="17" y2="11" />
                </svg>
                Invite a member
              </button>
            )}
          </>
        }
        actions={
          <>
            {/* Who else is here is useful but ambient — the first thing to drop
                when a phone header runs out of room. */}
            <div className="hidden sm:flex">
              <PresenceTracker users={presentUsers} currentUserId={currentUser?.id} />
            </div>
              {/* Member avatars — clickable to show member list */}
              <div className="relative" ref={membersPanelRef}>
                <button
                  onClick={() => setShowMembersPanel((p) => !p)}
                  className="hidden sm:flex -space-x-1.5 cursor-pointer"
                  aria-label="View board members"
                  title="View members"
                >
                  {board.members.slice(0, 3).map((m) => (
                    <Avatar
                      key={m.id}
                      name={m.user.name}
                      className="w-7 h-7 text-[10px] ring-2 ring-white sm:hidden"
                    />
                  ))}
                  {board.members.slice(0, 5).map((m) => (
                    <Avatar
                      key={`d-${m.id}`}
                      name={m.user.name}
                      className="w-7 h-7 text-[10px] ring-2 ring-white hidden sm:inline-flex"
                    />
                  ))}
                </button>

                {showMembersPanel && (
                  <div className="absolute right-0 top-full mt-2 bg-white border border-gray-200 rounded-xl shadow-lg z-20 min-w-[220px] py-2">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 pt-1 pb-2">
                      {board.members.length} {board.members.length === 1 ? 'Member' : 'Members'}
                    </p>
                    {board.members.map((m) => {
                      const isCurrentUserBoardAdmin = board.members.find(bm => bm.user.id === currentUser?.id)?.role === 'admin';
                      return (
                        <div key={m.id} className="flex items-center gap-3 px-4 py-2 hover:bg-gray-50 transition-colors group">
                          <Avatar name={m.user.name} className="w-8 h-8 text-xs" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-gray-800 truncate">{m.user.name}</p>
                            <p className="text-xs text-gray-600">
                              <span className="capitalize">{m.role}</span>
                              <span className="text-gray-300" aria-hidden="true"> · </span>
                              <LastLogin value={m.user.lastLoginAt} />
                            </p>
                          </div>
                          {isCurrentUserBoardAdmin && m.user.id !== currentUser?.id && (
                            <button
                              onClick={() => removeMember(m.user.id)}
                              title="Remove from board"
                              aria-label={`Remove ${m.user.name} from board`}
                              className="opacity-0 group-hover:opacity-100 flex-shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-gray-500 hover:text-red-700 hover:bg-red-50 transition-all"
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                              </svg>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              {/* Invite button — only for system admins or board admins */}
              {isAdmin && (
              <button
                onClick={() => setShowInviteModal(true)}
                className="hidden sm:flex items-center justify-center gap-1.5 text-sm font-semibold px-2.5 sm:px-3 py-1.5 min-h-[44px] rounded-lg border transition-all duration-150"
                style={{
                  color: '#C2410C',
                  borderColor: '#C2410C',
                  background: 'white',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = '#C2410C';
                  e.currentTarget.style.color = 'white';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'white';
                  e.currentTarget.style.color = '#C2410C';
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                  <circle cx="8.5" cy="7" r="4"/>
                  <line x1="20" y1="8" x2="20" y2="14"/>
                  <line x1="23" y1="11" x2="17" y2="11"/>
                </svg>
                <span className="hidden sm:inline">Invite</span>
              </button>
              )}
          </>
        }
      />

      {/* The board's own heading and its four views. */}
      <div className="px-4 sm:px-6 pt-5 flex-shrink-0">
        <h1 className="text-[26px] sm:text-[32px] font-bold tracking-tight leading-tight text-ink">{board.name}</h1>
        <p className="text-sm text-muted mt-1">
          {board.members.length} {board.members.length === 1 ? 'member' : 'members'} · {sprints.length} {sprints.length === 1 ? 'sprint' : 'sprints'}
        </p>
        <nav aria-label="Board sections" className="mt-4 flex gap-1 border-b border-line overflow-x-auto no-scrollbar">
          {BOARD_TABS.map((t) => {
            const selected = tab === t.key;
            const count = t.key === 'backlog' ? myBacklogCount : 0;
            const dot = t.key === 'sprints' && !!badges?.dots.sprints;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  chooseTab(t.key);
                  if (t.key === 'board' && !activeSprint) setActiveSprint(currentSprint(sprints));
                }}
                aria-current={selected ? 'page' : undefined}
                aria-label={t.label + badgeDescription(count, dot, 'assigned to you')}
                className={`-mb-px flex items-center gap-1.5 px-2.5 min-h-[40px] text-sm whitespace-nowrap border-b-2 transition-colors ${
                  selected ? 'border-ink text-ink font-semibold' : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                {t.label}
                {count > 0 && <CountBadge count={count} />}
                {count === 0 && dot && <DotBadge />}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Which sprint this board is, and whether it needs attention. */}
      {tab === 'board' && activeSprint && (() => {
        const dates = formatSprintDates(activeSprint.startDate, activeSprint.endDate);
        const status = activeSprint.status ?? 'backlog';
        const endedDays = activeSprint.endDate && status !== 'completed'
          ? Math.floor((Date.now() - new Date(activeSprint.endDate).getTime()) / 86_400_000)
          : -1;
        const overdue = endedDays >= 1;
        return (
          <div
            className={`mx-4 sm:mx-6 mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3.5 py-2.5 flex-shrink-0 ${
              overdue ? 'bg-[#FCF6EC] border-[#F3E3C7]' : 'bg-canvas border-line'
            }`}
          >
            <button
              onClick={() => chooseTab('sprints')}
              className="flex items-center gap-1 text-sm text-muted hover:text-ink transition-colors"
              aria-label="All sprints"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M19 12H5M12 5l-7 7 7 7" />
              </svg>
            </button>
            <span className="font-semibold text-[15px] text-ink truncate">{activeSprint.title}</span>
            {dates ? (
              <span className="text-sm text-muted">{dates}</span>
            ) : isAdmin ? (
              <button onClick={() => openDateEditor(activeSprint)} className="text-sm text-muted underline decoration-dotted underline-offset-2">
                Set dates
              </button>
            ) : (
              <span className="text-sm text-muted">No dates set</span>
            )}
            {status === 'completed' && <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[#E7F3EE] text-[#25694B]">Completed</span>}
            {overdue && (
              <span className="text-sm text-[#8A5A12]">
                Ended {endedDays} {endedDays === 1 ? 'day' : 'days'} ago{isAdmin ? '. Complete it to close it out.' : '.'}
              </span>
            )}
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-muted hidden sm:inline">
                {activeSprint._count.tickets} tickets · {activeSprint._count.members} members
              </span>
              {isAdmin && status === 'backlog' && !overdue && (
                <button
                  onClick={() => moveSprint(activeSprint.id, 'active')}
                  className="h-8 px-3 rounded-md text-[13px] font-medium bg-white border border-line text-ink hover:bg-hover transition-colors"
                >
                  Start sprint
                </button>
              )}
              {isAdmin && status !== 'completed' && (status === 'active' || overdue) && (
                <button
                  onClick={() => moveSprint(activeSprint.id, 'completed')}
                  className="h-8 px-3 rounded-md text-[13px] font-medium bg-ink text-white hover:bg-black transition-colors"
                >
                  Complete sprint
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* The filter bar belongs to the sprint board: it filters columns of
          tickets, which is the only place there are any. The backlog has its own
          search, since "Mine" means nothing in a list where nothing is assigned. */}
      {tab === 'board' && activeSprint && toolbar}

      {/* Project overview and project files. */}
      {tab === 'overview' && <BoardInfo boardId={boardId} isAdmin={isAdmin} currentUser={currentUser} members={board.members} />}

      {/* Main content: the board's own page — backlog, then sprints — or the
          ticket board of whichever sprint has been opened. */}
      {tab === 'overview' ? null : tab !== 'board' ? (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-6 pb-8">
          {/* The backlog comes first: it is where every ticket starts, and
              scheduling out of it is the decision the sprints below record. */}
          {tab === 'backlog' && (
          <BacklogSection
            tickets={backlogTickets}
            sprints={sprints}
            isAdmin={isAdmin}
            onTicketClick={(ticket) => setSelectedTicket(ticket)}
            onNewTicket={() => openCreateTicket(board.columns[0]?.id ?? '')}
            onSchedule={scheduleTicket}
          />
          )}

          {tab === 'sprints' && (<>

          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-xl font-bold" style={{ color: '#37352F' }}>Sprints</h2>
              <p className="text-sm text-gray-600 mt-0.5">{board.name}</p>
            </div>
            {isAdmin && (
              <button
                onClick={() => setShowCreateSprint((p) => !p)}
                className="flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-lg border transition-all duration-150"
                style={{ color: '#C2410C', borderColor: '#C2410C', background: 'white' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = '#C2410C'; e.currentTarget.style.color = 'white'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'white'; e.currentTarget.style.color = '#C2410C'; }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                </svg>
                New Sprint
              </button>
            )}
          </div>


          {/* Sprint status kanban */}
          {sprints.length === 0 && !showCreateSprint ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
                style={{ background: '#F7F7F5', border: '1px solid #e5e7eb' }}
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="1.5">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                  <line x1="16" y1="2" x2="16" y2="6"/>
                  <line x1="8" y1="2" x2="8" y2="6"/>
                  <line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
              </div>
              <p className="text-sm font-semibold text-gray-700 mb-1">No sprints yet</p>
              <p className="text-xs text-gray-600">
                {isAdmin ? 'Create your first sprint to get started.' : 'An admin needs to create sprints for this board.'}
              </p>
            </div>
          ) : (
            (() => {
              const sprintCols: { key: string; label: string; color: string; bg: string; border: string }[] = [
                { key: 'backlog', label: 'Backlog', color: '#6b7280', bg: '#f9fafb', border: '#e5e7eb' },
                { key: 'active', label: 'Active', color: '#0369a1', bg: '#f0f9ff', border: '#bae6fd' },
                { key: 'completed', label: 'Completed', color: '#15803d', bg: '#f0fdf4', border: '#bbf7d0' },
              ];
              return (
                <div className="flex gap-4 overflow-x-auto pb-2" style={{ minHeight: 200 }}>
                  {sprintCols.map((col) => {
                    const colSprints = sprints.filter((s) => (s.status ?? 'backlog') === col.key);
                    return (
                      <div key={col.key} className="flex-1 min-w-[240px] max-w-sm flex flex-col gap-3">
                        {/* Column header */}
                        <div
                          className="flex items-center gap-2 px-3 py-2 rounded-lg font-semibold text-xs uppercase tracking-wider"
                          style={{ background: col.bg, border: `1px solid ${col.border}`, color: col.color }}
                        >
                          <span
                            className="w-2 h-2 rounded-full flex-shrink-0"
                            style={{ background: col.color }}
                          />
                          {col.label}
                          <span
                            className="ml-auto text-xs font-bold px-1.5 py-0.5 rounded-full"
                            style={{ background: col.border, color: col.color }}
                          >
                            {colSprints.length}
                          </span>
                        </div>

                        {/* Sprint cards */}
                        {colSprints.map((sprint) => (
                          <div
                            key={sprint.id}
                            onClick={() => openSprint(sprint)}
                            className="relative bg-white rounded-xl border border-gray-200 p-4 cursor-pointer transition-all duration-150 hover:shadow-md hover:border-gray-300 group"
                          >
                            {/* Admin actions — edit dates + delete */}
                            {isAdmin && (
                              <div className="absolute top-2.5 right-2.5 flex gap-1 opacity-0 group-hover:opacity-100 transition-all">
                                <button
                                  onClick={(e) => { e.stopPropagation(); openDateEditor(sprint); }}
                                  className="w-6 h-6 flex items-center justify-center rounded-lg text-gray-500 hover:text-blue-700 hover:bg-blue-50 transition-all"
                                  title="Edit dates"
                                  aria-label={`Edit dates for ${sprint.title}`}
                                >
                                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                                  </svg>
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); deleteSprint(sprint.id); }}
                                  disabled={deletingSprintId === sprint.id}
                                  className="w-6 h-6 flex items-center justify-center rounded-lg text-gray-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-50 transition-all"
                                  title="Delete sprint"
                                >
                                  {deletingSprintId === sprint.id ? (
                                    <span className="text-xs">...</span>
                                  ) : (
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                      <polyline points="3 6 5 6 21 6"/>
                                      <path d="M19 6l-1 14H6L5 6"/>
                                      <path d="M10 11v6M14 11v6"/>
                                      <path d="M9 6V4h6v2"/>
                                    </svg>
                                  )}
                                </button>
                              </div>
                            )}

                            {/* Title */}
                            <h3 className="text-sm font-bold pr-7 mb-1" style={{ color: '#37352F' }}>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); openSprint(sprint); }}
                                className="text-left rounded outline-none hover:underline focus-visible:underline"
                              >
                                {sprint.title}
                              </button>
                            </h3>

                            {/* Date range */}
                            {(() => {
                              const dates = formatSprintDates(sprint.startDate, sprint.endDate);
                              if (dates) return <p className="text-xs text-gray-500 mb-3">{dates}</p>;
                              return (
                                <p className="text-xs mb-3">
                                  {isAdmin ? (
                                    <button
                                      onClick={(e) => { e.stopPropagation(); openDateEditor(sprint); }}
                                      className="font-medium underline decoration-dotted underline-offset-2"
                                      style={{ color: '#0369a1' }}
                                    >
                                      Set dates
                                    </button>
                                  ) : (
                                    <span className="text-gray-500">No dates set</span>
                                  )}
                                </p>
                              );
                            })()}

                            {/* Stats */}
                            <div className="flex items-center gap-2 mb-3">
                              <span
                                className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{ background: '#FFF4ED', color: '#C2410C', border: '1px solid #fbd5c8' }}
                              >
                                {sprint._count.tickets} {sprint._count.tickets === 1 ? 'ticket' : 'tickets'}
                              </span>
                              <span
                                className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full"
                                style={{ background: '#f3f4f6', color: '#6b7280', border: '1px solid #e5e7eb' }}
                              >
                                {sprint._count.members} {sprint._count.members === 1 ? 'member' : 'members'}
                              </span>
                            </div>

                            {/* Move buttons — admin only */}
                            {isAdmin && (
                              <div className="flex gap-1.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                                {col.key === 'backlog' && (
                                  <button
                                    onClick={() => moveSprint(sprint.id, 'active')}
                                    className="text-xs font-semibold px-2.5 py-1 rounded-lg transition-all"
                                    style={{ background: '#f0f9ff', color: '#0369a1', border: '1px solid #bae6fd' }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = '#0369a1'; e.currentTarget.style.color = 'white'; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = '#f0f9ff'; e.currentTarget.style.color = '#0ea5e9'; }}
                                  >
                                    Start &rarr;
                                  </button>
                                )}
                                {col.key === 'active' && (
                                  <>
                                    <button
                                      onClick={() => moveSprint(sprint.id, 'backlog')}
                                      className="text-xs font-semibold px-2.5 py-1 rounded-lg transition-all"
                                      style={{ background: '#f9fafb', color: '#6b7280', border: '1px solid #e5e7eb' }}
                                      onMouseEnter={(e) => { e.currentTarget.style.background = '#6b7280'; e.currentTarget.style.color = 'white'; }}
                                      onMouseLeave={(e) => { e.currentTarget.style.background = '#f9fafb'; e.currentTarget.style.color = '#6b7280'; }}
                                    >
                                      &larr; Reset
                                    </button>
                                    <button
                                      onClick={() => moveSprint(sprint.id, 'completed')}
                                      className="text-xs font-semibold px-2.5 py-1 rounded-lg transition-all"
                                      style={{ background: '#f0fdf4', color: '#15803d', border: '1px solid #bbf7d0' }}
                                      onMouseEnter={(e) => { e.currentTarget.style.background = '#15803d'; e.currentTarget.style.color = 'white'; }}
                                      onMouseLeave={(e) => { e.currentTarget.style.background = '#f0fdf4'; e.currentTarget.style.color = '#16a34a'; }}
                                    >
                                      Complete ✓
                                    </button>
                                  </>
                                )}
                                {col.key === 'completed' && (
                                  <button
                                    onClick={() => moveSprint(sprint.id, 'active')}
                                    className="text-xs font-semibold px-2.5 py-1 rounded-lg transition-all"
                                    style={{ background: '#f0f9ff', color: '#0369a1', border: '1px solid #bae6fd' }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = '#0369a1'; e.currentTarget.style.color = 'white'; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = '#f0f9ff'; e.currentTarget.style.color = '#0ea5e9'; }}
                                  >
                                    &larr; Reopen
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}

                        {colSprints.length === 0 && (
                          <div
                            className="rounded-xl border border-dashed p-6 text-center text-xs text-gray-600"
                            style={{ borderColor: col.border }}
                          >
                            No {col.label.toLowerCase()} sprints
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()
          )}
          </>)}
        </div>
      ) : !activeSprint ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-20">
          <p className="text-[15px] font-semibold text-ink">No sprint to show yet</p>
          <p className="text-sm text-muted mt-1 max-w-sm">
            {isAdmin ? 'Create a sprint, then schedule tickets from the backlog into it.' : 'An admin needs to create a sprint for this board.'}
          </p>
          <button
            onClick={() => chooseTab('sprints')}
            className="mt-4 h-9 px-4 rounded-md text-sm font-semibold text-white bg-accent hover:bg-accent-hover transition-colors"
          >
            Go to sprints
          </button>
        </div>
      ) : (
        /* The ticket board of one sprint */
        <>
        <BoardColumnPager
          columns={visibleColumns.map((c) => ({ id: c.id, name: c.name, count: c.tickets.length }))}
          domId={columnDomId}
        />
        <div className="flex-1 overflow-x-auto pb-4 board-scroll">
          {filterNotice}
          <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
          >
            <div className="board-min-h flex gap-3 sm:gap-4 h-full px-4 sm:px-6 pt-4 sm:pt-6 pb-6">
              {(() => {
                const activeMemberIds = new Set(board.members.map((m) => m.user.id));
                return visibleColumns.map((col) => (
                  <KanbanColumn
                    key={col.id}
                    column={col}
                    domId={columnDomId(col.id)}
                    onTicketClick={(ticket) => setSelectedTicket(ticket)}
                    onAddTicket={openCreateTicket}
                    boardId={boardId}
                    activeMemberIds={activeMemberIds}
                  />
                ));
              })()}
            </div>
            <DragOverlay>
              {activeTicket && <TicketCard ticket={activeTicket} onClick={() => {}} isDragging />}
            </DragOverlay>
          </DndContext>
        </div>
        </>
      )}

      {/* Modals */}
      {selectedTicket && (
        <TicketModal
          ticket={selectedTicket}
          boardId={boardId}
          board={board}
          currentUser={currentUser!}
          sprints={sprints}
          isAdmin={isAdmin}
          onClose={() => setSelectedTicket(null)}
          onUpdate={(updated) => {
            setBoard((prev) => updateTicketInBoard(prev, updated));
            setSelectedTicket(updated);
          }}
          onDuplicate={(copy) => {
            // Show the copy and switch to it: duplicating is almost always the
            // first step in editing the new one.
            setBoard((prev) => updateTicketInBoard(prev, copy));
            setSelectedTicket(copy);
          }}
          onDelete={(id) => {
            setBoard((prev) => {
              if (!prev) return prev;
              return { ...prev, columns: prev.columns.map((col) => ({ ...col, tickets: col.tickets.filter((t) => t.id !== id) })) };
            });
            setSelectedTicket(null);
          }}
        />
      )}

      {showCreateModal && (
        <CreateTicketModal
          columnId={createColumnId}
          boardId={boardId}
          board={board}
          onClose={() => setShowCreateModal(false)}
          onCreate={(ticket) => {
            setBoard((prev) => updateTicketInBoard(prev, ticket));
            setShowCreateModal(false);
          }}
          sprintId={activeSprint?.id}
        />
      )}

      {/* Edit Sprint Dates Modal */}
      {editDatesSprintId && isAdmin && (
        <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50" onClick={() => setEditDatesSprintId(null)}>
          <div className="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl shadow-xl p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-semibold text-base" style={{ color: '#37352F' }}>Edit Sprint Dates</h3>
              <button onClick={() => setEditDatesSprintId(null)} aria-label="Close edit sprint dates" className="text-gray-500 text-xl w-8 h-8 flex items-center justify-center">×</button>
            </div>
            <form onSubmit={updateSprintDates} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1.5">Start Date</label>
                  <input
                    type="date"
                    value={editDatesForm.startDate}
                    onChange={(e) => setEditDatesForm({ ...editDatesForm, startDate: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-gray-200 outline-none"
                    style={{ color: '#111827' }}
                    onFocus={(e) => { e.currentTarget.style.borderColor = '#C2410C'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(194,65,12,0.1)'; }}
                    onBlur={(e) => { e.currentTarget.style.borderColor = '#e5e7eb'; e.currentTarget.style.boxShadow = 'none'; }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1.5">End Date</label>
                  <input
                    type="date"
                    value={editDatesForm.endDate}
                    onChange={(e) => setEditDatesForm({ ...editDatesForm, endDate: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-gray-200 outline-none"
                    style={{ color: '#111827' }}
                    onFocus={(e) => { e.currentTarget.style.borderColor = '#C2410C'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(194,65,12,0.1)'; }}
                    onBlur={(e) => { e.currentTarget.style.borderColor = '#e5e7eb'; e.currentTarget.style.boxShadow = 'none'; }}
                  />
                </div>
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setEditDatesSprintId(null)} className="flex-1 py-2.5 min-h-[44px] rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Cancel</button>
                <button
                  type="submit"
                  disabled={updatingDates}
                  className="flex-1 py-2.5 min-h-[44px] rounded-lg text-sm font-bold text-white disabled:opacity-50"
                  style={{ background: '#C2410C' }}
                >
                  {updatingDates ? 'Saving...' : 'Save Dates'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Sprint Modal */}
      {showCreateSprint && isAdmin && (
        <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50" onClick={() => { setShowCreateSprint(false); setSprintForm({ title: '', startDate: '', endDate: '' }); }}>
          <div className="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl shadow-xl p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-semibold text-base" style={{ color: '#37352F' }}>New Sprint</h3>
              <button onClick={() => { setShowCreateSprint(false); setSprintForm({ title: '', startDate: '', endDate: '' }); }} aria-label="Close new sprint dialog" className="text-gray-500 text-xl w-8 h-8 flex items-center justify-center">×</button>
            </div>
            <form onSubmit={createSprint} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">Sprint Title <span className="text-red-700">*</span></label>
                <input
                  autoFocus
                  type="text"
                  value={sprintForm.title}
                  onChange={(e) => setSprintForm({ ...sprintForm, title: e.target.value })}
                  placeholder="e.g. Sprint 1"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-gray-200 outline-none"
                  style={{ color: '#111827' }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = '#C2410C'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(194,65,12,0.1)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = '#e5e7eb'; e.currentTarget.style.boxShadow = 'none'; }}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1.5">Start Date</label>
                  <input
                    type="date"
                    value={sprintForm.startDate}
                    onChange={(e) => setSprintForm({ ...sprintForm, startDate: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-gray-200 outline-none"
                    style={{ color: '#111827' }}
                    onFocus={(e) => { e.currentTarget.style.borderColor = '#C2410C'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(194,65,12,0.1)'; }}
                    onBlur={(e) => { e.currentTarget.style.borderColor = '#e5e7eb'; e.currentTarget.style.boxShadow = 'none'; }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1.5">End Date</label>
                  <input
                    type="date"
                    value={sprintForm.endDate}
                    onChange={(e) => setSprintForm({ ...sprintForm, endDate: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-gray-200 outline-none"
                    style={{ color: '#111827' }}
                    onFocus={(e) => { e.currentTarget.style.borderColor = '#C2410C'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(194,65,12,0.1)'; }}
                    onBlur={(e) => { e.currentTarget.style.borderColor = '#e5e7eb'; e.currentTarget.style.boxShadow = 'none'; }}
                  />
                </div>
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => { setShowCreateSprint(false); setSprintForm({ title: '', startDate: '', endDate: '' }); }} className="flex-1 py-2.5 min-h-[44px] rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Cancel</button>
                <button
                  type="submit"
                  disabled={creatingSprintLoading || !sprintForm.title}
                  className="flex-1 py-2.5 min-h-[44px] rounded-lg text-sm font-bold text-white disabled:opacity-50"
                  style={{ background: '#C2410C' }}
                >
                  {creatingSprintLoading ? 'Creating...' : 'Create Sprint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showInviteModal && (
        <InviteMemberModal
          boardId={boardId}
          boardMemberIds={board.members.map(m => m.user.id)}
          onClose={() => setShowInviteModal(false)}
          onMemberAdded={(member) => {
            setBoard((prev) => prev ? { ...prev, members: [...prev.members, member] } : prev);
          }}
        />
      )}
    </div>
  );
}
