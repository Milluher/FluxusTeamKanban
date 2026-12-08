// The approval rule for initiatives, in one place.
//
// Mirrored by frontend/src/lib/initiativeApproval.ts so the "Take live" button
// can be disabled with a reason instead of offering a click that comes back 409.
// This file is the one that is enforced.

/** How many approvers have approved, out of how many. */
function approvalCount(approvers) {
  const list = approvers || [];
  return {
    approved: list.filter((a) => a.status === 'approved').length,
    total: list.length,
  };
}

/**
 * Whether more than half of the approvers have approved.
 *
 * Strictly more than half, so a tie is not a majority: 1 of 2 cannot take an
 * initiative live, 2 of 3 can. With no approvers at all there is no majority,
 * which is what stops a draft going live without anyone having looked at it.
 */
function hasMajority(approvers) {
  const { approved, total } = approvalCount(approvers);
  return total > 0 && approved * 2 > total;
}

/** How many approvals a set of this size needs. */
function needed(total) {
  return Math.floor(total / 2) + 1;
}

module.exports = { approvalCount, hasMajority, needed };
