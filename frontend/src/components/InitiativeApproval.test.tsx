import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Initiative, InitiativeActivity, InitiativeApprover, User } from '@/types';

const get = vi.fn();
const post = vi.fn();
const del = vi.fn();
vi.mock('@/lib/api', () => ({ default: { get, post, delete: del } }));

const { renderToDom, flush, typeInto, chooseOption } = await import('@/test/render');
const { act } = await import('react');
const InitiativeApproval = (await import('./InitiativeApproval')).default;

const creator: User = { id: 'c', name: 'Femi A', email: 'f@f.com', role: 'standard' } as User;
const ap1: User = { id: 'a1', name: 'Ada One', email: 'a1@f.com', role: 'standard' } as User;
const ap2: User = { id: 'a2', name: 'Bayo Two', email: 'a2@f.com', role: 'standard' } as User;
const ap3: User = { id: 'a3', name: 'Chi Three', email: 'a3@f.com', role: 'standard' } as User;
const outsider: User = { id: 'o', name: 'Out Sider', email: 'o@f.com', role: 'standard' } as User;

const approver = (u: User, status: 'pending' | 'approved' = 'pending'): InitiativeApprover => ({
  id: `ap-${u.id}`,
  userId: u.id,
  status,
  decidedAt: status === 'approved' ? '2026-12-01T10:00:00.000Z' : null,
  user: { id: u.id, name: u.name },
});

const draft = (approvers: InitiativeApprover[], over: Partial<Initiative> = {}): Initiative => ({
  id: 'i1',
  title: 'Cut onboarding to one day',
  description: 'It takes a week.',
  status: 'in_progress',
  boardId: 'b1',
  createdById: creator.id,
  createdBy: { id: creator.id, name: creator.name },
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  tickets: [],
  requiresApproval: true,
  stage: 'draft',
  approvers,
  ...over,
});

const log: InitiativeActivity[] = [
  { id: 'e1', type: 'created', body: 'Created as a draft that needs approval', createdAt: '2026-12-01T09:00:00.000Z', actor: { id: 'c', name: 'Femi A' } },
  { id: 'e2', type: 'approver_added', body: 'Ada One', createdAt: '2026-12-01T09:01:00.000Z', actor: { id: 'c', name: 'Femi A' } },
  { id: 'e3', type: 'comment', body: 'Can we name the metric?', createdAt: '2026-12-01T09:05:00.000Z', actor: { id: 'a1', name: 'Ada One' } },
];

const members = { members: [creator, ap1, ap2, ap3].map((u) => ({ user: { id: u.id, name: u.name } })) };

const render = (initiative: Initiative, user: User) => {
  const onChanged = vi.fn();
  const handle = renderToDom(<InitiativeApproval initiative={initiative} user={user} onChanged={onChanged} />);
  return { ...handle, onChanged };
};

const button = (container: HTMLElement, text: string) =>
  Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === text) as
    | HTMLButtonElement
    | undefined;

beforeEach(() => {
  get.mockReset().mockImplementation((url: string) =>
    Promise.resolve({ data: url.endsWith('/activity') ? log : members })
  );
  post.mockReset();
  del.mockReset();
});

describe('InitiativeApproval', () => {
  it('shows every approver and where they stand, to another approver', async () => {
    const { container, unmount } = render(draft([approver(ap1, 'approved'), approver(ap2), approver(ap3)]), ap2);
    await flush();
    const list = container.querySelector('ul[aria-label="Approvers"]')!;
    expect(list.textContent).toContain('Ada One');
    expect(list.textContent).toContain('Approved');
    expect(list.textContent).toContain('Bayo Two (you)');
    expect(list.textContent).toContain('Chi Three');
    expect(container.textContent).toContain('1 of 3 approved; 2 needed to go live');
    unmount();
  });

  it('shows the whole activity log, comments included', async () => {
    const { container, unmount } = render(draft([approver(ap1)]), ap1);
    await flush();
    expect(get).toHaveBeenCalledWith('/initiatives/i1/activity');
    const text = container.querySelector('ol[aria-label="Activity log"]')!.textContent;
    expect(text).toContain('Femi A created it as a draft that needs approval');
    expect(text).toContain('Femi A added Ada One as an approver');
    expect(text).toContain('Can we name the metric?');
    unmount();
  });

  it('lets an approver comment before approving', async () => {
    post.mockResolvedValue({ data: draft([approver(ap1)]) });
    const { container, onChanged, unmount } = render(draft([approver(ap1)]), ap1);
    await flush();
    expect(button(container, 'Approve')).toBeDefined();

    typeInto(container.querySelector('#comment-i1') as HTMLTextAreaElement, 'Please add a target date');
    await flush();
    await act(async () => { button(container, 'Comment')!.click(); });
    await flush();
    expect(post).toHaveBeenCalledWith('/initiatives/i1/comments', { body: 'Please add a target date' });
    expect(onChanged).toHaveBeenCalled();
    unmount();
  });

  it('lets an approver approve, and withdraw it again', async () => {
    post.mockResolvedValue({ data: draft([approver(ap1, 'approved')]) });
    const first = render(draft([approver(ap1)]), ap1);
    await flush();
    await act(async () => { button(first.container, 'Approve')!.click(); });
    expect(post).toHaveBeenCalledWith('/initiatives/i1/approval', { approve: true });
    first.unmount();

    const second = render(draft([approver(ap1, 'approved')]), ap1);
    await flush();
    await act(async () => { button(second.container, 'Withdraw my approval')!.click(); });
    expect(post).toHaveBeenCalledWith('/initiatives/i1/approval', { approve: false });
    second.unmount();
  });

  it('keeps Take live disabled until a majority approves, and says why', async () => {
    const { container, unmount } = render(draft([approver(ap1, 'approved'), approver(ap2), approver(ap3)]), creator);
    await flush();
    expect(button(container, 'Take live')!.disabled).toBe(true);
    expect(container.textContent).toContain('1 more approval is needed to go live');
    unmount();
  });

  it('lets the creator take it live once a majority approves', async () => {
    post.mockResolvedValue({ data: draft([], { stage: 'live' }) });
    const { container, unmount } = render(
      draft([approver(ap1, 'approved'), approver(ap2, 'approved'), approver(ap3)]),
      creator
    );
    await flush();
    const live = button(container, 'Take live')!;
    expect(live.disabled).toBe(false);
    await act(async () => { live.click(); });
    expect(post).toHaveBeenCalledWith('/initiatives/i1/go-live');
    unmount();
  });

  it('lets the creator choose approvers from the board, never themselves', async () => {
    post.mockResolvedValue({ data: draft([approver(ap1), approver(ap2)]) });
    const { container, unmount } = render(draft([approver(ap1)]), creator);
    await flush();
    await flush();
    const select = container.querySelector('#approver-i1') as HTMLSelectElement;
    const offered = Array.from(select.options).map((o) => o.textContent);
    expect(offered).not.toContain('Femi A');
    expect(offered).not.toContain('Ada One');
    expect(offered).toContain('Bayo Two');

    chooseOption(select, 'a2');
    await flush();
    await act(async () => { button(container, 'Add')!.click(); });
    expect(post).toHaveBeenCalledWith('/initiatives/i1/approvers', { userId: 'a2' });
    unmount();
  });

  it('gives an approver no way to change the approvers or take it live', async () => {
    const { container, unmount } = render(draft([approver(ap1, 'approved'), approver(ap2, 'approved')]), ap1);
    await flush();
    expect(container.querySelector('#approver-i1')).toBeNull();
    expect(button(container, 'Take live')).toBeUndefined();
    expect(container.querySelector('button[aria-label^="Remove"]')).toBeNull();
    unmount();
  });

  it('keeps the log but closes it to new comments once live', async () => {
    const { container, unmount } = render(
      draft([approver(ap1, 'approved')], { stage: 'live', wentLiveAt: '2026-12-02T09:00:00.000Z' }),
      outsider
    );
    await flush();
    expect(container.textContent).toContain('Can we name the metric?');
    expect(container.querySelector('#comment-i1')).toBeNull();
    expect(button(container, 'Approve')).toBeUndefined();
    expect(container.textContent).toContain('with 1 of 1 approvals');
    unmount();
  });
});
