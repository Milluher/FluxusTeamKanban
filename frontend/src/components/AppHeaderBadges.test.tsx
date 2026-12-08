// The badges on the header's panels, inside a board.
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { User } from '@/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

const get = vi.fn();
const post = vi.fn().mockResolvedValue({ data: {} });
vi.mock('@/lib/api', () => ({ default: { get, post, patch: vi.fn().mockResolvedValue({ data: {} }) } }));

vi.mock('@/lib/socket', () => ({
  default: { on: vi.fn(), off: vi.fn(), emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), connected: false },
}));

const { renderToDom, flush } = await import('@/test/render');
const { resetBadgeStore } = await import('@/lib/boardBadges');
const AppHeader = (await import('./AppHeader')).default;

const user: User = { id: 'u1', name: 'Alice Doe', email: 'alice@fluxus.com', role: 'standard' } as User;

const badges = {
  initiativesAwaitingMe: 2,
  dots: { initiatives: true, dictionary: true, personas: false, sprints: false },
};

// A stable empty list: a fresh [] per call reads as new data to the header's
// own effects, which then fetch again, forever.
const EMPTY: unknown[] = [];

const sideButton = (container: HTMLElement, label: string) =>
  Array.from(container.querySelectorAll('button')).find((b) =>
    (b.getAttribute('aria-label') ?? '').startsWith(label)
  ) as HTMLButtonElement;

describe('AppHeader badges', () => {
  beforeEach(() => {
    resetBadgeStore();
    get.mockReset().mockImplementation((url: string) =>
      Promise.resolve({ data: url.endsWith('/badges') ? badges : EMPTY })
    );
    post.mockClear();
  });

  it('shows a count on Initiatives and a dot on Dictionary, and says so to a screen reader', async () => {
    const { container, unmount } = renderToDom(<AppHeader user={user} boardId="b1" />);
    await flush();
    await flush();

    const initiatives = sideButton(container, 'Initiatives');
    expect(initiatives.querySelector('[data-badge="count"]')?.textContent).toBe('2');
    expect(initiatives.getAttribute('aria-label')).toBe('Initiatives, 2 waiting for your approval');

    const dictionary = sideButton(container, 'Riverly Dictionary');
    expect(dictionary.querySelector('[data-badge="dot"]')).not.toBeNull();
    expect(dictionary.getAttribute('aria-label')).toBe('Riverly Dictionary, new since you last looked');

    const personas = sideButton(container, 'Personas');
    expect(personas.querySelector('[data-badge]')).toBeNull();
    expect(personas.getAttribute('aria-label')).toBe('Personas');
    unmount();
  });

  it('clears a dot when its panel is opened, and tells the server', async () => {
    const { container, unmount } = renderToDom(<AppHeader user={user} boardId="b1" />);
    await flush();
    await flush();

    await act(async () => { sideButton(container, 'Riverly Dictionary').click(); });
    await flush();
    expect(post).toHaveBeenCalledWith('/boards/b1/seen', { feature: 'dictionary' });
    expect(sideButton(container, 'Riverly Dictionary').querySelector('[data-badge]')).toBeNull();
    unmount();
  });

  it("shows no badges outside a board", async () => {
    const { container, unmount } = renderToDom(<AppHeader user={user} />);
    await flush();
    expect(get).not.toHaveBeenCalledWith(expect.stringContaining('/badges'));
    expect(container.querySelector('[data-badge]')).toBeNull();
    unmount();
  });
});
