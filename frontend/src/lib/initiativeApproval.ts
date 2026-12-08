import { Initiative, InitiativeApprover } from '@/types';

/**
 * The approval rule for initiatives. Mirrors backend/src/lib/initiativeApproval.js,
 * which is what actually enforces it; this exists so the "Take live" button can
 * say why it is disabled instead of offering a click that comes back 409.
 */

export function isDraft(initiative: Pick<Initiative, 'stage'>): boolean {
  return initiative.stage === 'draft';
}

/** How many have approved, for "2 of 3 approved". */
export function approvalCount(approvers: InitiativeApprover[] | undefined) {
  const list = approvers ?? [];
  return { approved: list.filter((a) => a.status === 'approved').length, total: list.length };
}

/** How many approvals a set of this size needs: strictly more than half. */
export function approvalsNeeded(total: number): number {
  return Math.floor(total / 2) + 1;
}

/**
 * Whether more than half of the approvers have approved. A tie is not a
 * majority, and no approvers at all is never one.
 */
export function hasMajority(approvers: InitiativeApprover[] | undefined): boolean {
  const { approved, total } = approvalCount(approvers);
  return total > 0 && approved * 2 > total;
}

/** Why the creator cannot take it live yet, or null when they can. */
export function goLiveBlockedReason(approvers: InitiativeApprover[] | undefined): string | null {
  const { approved, total } = approvalCount(approvers);
  if (total === 0) return 'Add approvers first. It can go live once most of them approve.';
  if (hasMajority(approvers)) return null;
  const more = approvalsNeeded(total) - approved;
  return `${approved} of ${total} approved. ${more} more ${more === 1 ? 'approval is' : 'approvals are'} needed to go live.`;
}
