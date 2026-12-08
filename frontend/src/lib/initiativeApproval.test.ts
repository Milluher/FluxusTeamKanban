import { describe, expect, it } from 'vitest';
import { InitiativeApprover } from '@/types';
import { approvalsNeeded, goLiveBlockedReason, hasMajority } from './initiativeApproval';

const set = (...statuses: ('approved' | 'pending')[]): InitiativeApprover[] =>
  statuses.map((status, i) => ({
    id: `a${i}`,
    userId: `u${i}`,
    status,
    decidedAt: null,
    user: { id: `u${i}`, name: `User ${i}` },
  }));

describe('initiative approval majority', () => {
  it('is never a majority with no approvers', () => {
    expect(hasMajority([])).toBe(false);
    expect(goLiveBlockedReason([])).toMatch(/Add approvers first/);
  });

  it('needs strictly more than half, so a tie does not count', () => {
    expect(hasMajority(set('approved', 'pending'))).toBe(false);
    expect(hasMajority(set('approved', 'approved'))).toBe(true);
    expect(hasMajority(set('approved', 'approved', 'pending'))).toBe(true);
    expect(hasMajority(set('approved', 'pending', 'pending'))).toBe(false);
    expect(hasMajority(set('approved', 'approved', 'pending', 'pending'))).toBe(false);
  });

  it('a single approver has to approve', () => {
    expect(hasMajority(set('pending'))).toBe(false);
    expect(hasMajority(set('approved'))).toBe(true);
  });

  it('says how many more approvals are needed', () => {
    expect(approvalsNeeded(4)).toBe(3);
    expect(goLiveBlockedReason(set('approved', 'pending', 'pending', 'pending'))).toBe(
      '1 of 4 approved. 2 more approvals are needed to go live.'
    );
    expect(goLiveBlockedReason(set('approved', 'approved', 'pending'))).toBeNull();
  });
});
