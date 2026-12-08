'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import socket from '@/lib/socket';

/** Features of a board that have a dot badge. */
export type DotFeature = 'initiatives' | 'dictionary' | 'personas' | 'sprints';

export interface BoardBadges {
  /** Drafts on this board waiting for the signed-in user's approval. */
  initiativesAwaitingMe: number;
  /** Something changed since the user last opened that feature. */
  dots: Record<DotFeature, boolean>;
}

/**
 * One copy of a board's badges, shared by everything that shows them.
 *
 * The header and the board page both draw badges for the same board, and each
 * fetching its own would mean two requests and two answers that could briefly
 * disagree. So the answer lives here, and components subscribe to it.
 */
const cache = new Map<string, BoardBadges>();
const listeners = new Map<string, Set<(b: BoardBadges) => void>>();
const inflight = new Map<string, Promise<void>>();
const lastFetch = new Map<string, number>();

function publish(boardId: string, badges: BoardBadges) {
  cache.set(boardId, badges);
  listeners.get(boardId)?.forEach((fn) => fn(badges));
}

/** Fetch the board's badges again. Concurrent calls share one request. */
export function refreshBadges(boardId: string, { force = false } = {}): Promise<void> {
  const existing = inflight.get(boardId);
  if (existing) return existing;
  // Several things ask at once (focus, a socket event, a mount); a fresh answer
  // from a moment ago is as good as a new one.
  if (!force && Date.now() - (lastFetch.get(boardId) ?? 0) < 3000) return Promise.resolve();
  const request = api
    .get<BoardBadges>(`/boards/${boardId}/badges`)
    .then(({ data }) => {
      lastFetch.set(boardId, Date.now());
      if (data && data.dots) publish(boardId, data);
    })
    .catch(() => {})
    .finally(() => inflight.delete(boardId));
  inflight.set(boardId, request);
  return request;
}

/** The user opened a feature: clear its dot now, and tell the server. */
export function markSeen(boardId: string, feature: DotFeature): void {
  const current = cache.get(boardId);
  if (current && current.dots[feature]) {
    publish(boardId, { ...current, dots: { ...current.dots, [feature]: false } });
  }
  api.post(`/boards/${boardId}/seen`, { feature }).catch(() => {});
}

const REFRESH_MS = 60_000;

/**
 * A board's badges, kept current: on mount, when the tab regains focus, when an
 * initiative changes (the server says so over the socket), and once a minute
 * for the rest. Null outside a board, and until the first answer arrives.
 */
export function useBoardBadges(boardId?: string): BoardBadges | null {
  const [badges, setBadges] = useState<BoardBadges | null>(() => (boardId ? cache.get(boardId) ?? null : null));

  useEffect(() => {
    if (!boardId) { setBadges(null); return; }
    setBadges(cache.get(boardId) ?? null);

    const set = listeners.get(boardId) ?? new Set();
    set.add(setBadges);
    listeners.set(boardId, set);

    refreshBadges(boardId);
    const refresh = () => refreshBadges(boardId);
    const onInitiative = () => refreshBadges(boardId, { force: true });
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    socket.on('initiative-changed', onInitiative);

    return () => {
      set.delete(setBadges);
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      socket.off('initiative-changed', onInitiative);
    };
  }, [boardId]);

  return badges;
}

/** For tests: forget everything. */
export function resetBadgeStore(): void {
  cache.clear();
  listeners.clear();
  inflight.clear();
  lastFetch.clear();
}
