const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticate } = require('../middleware/auth');
const { listScope, writeScope } = require('../lib/boardScope');
const { canViewBoard } = require('../lib/boardAccess');
const { emailNotification } = require('../lib/email');
const { hasMajority, approvalCount } = require('../lib/initiativeApproval');

const router = express.Router();
const prisma = new PrismaClient();

const STATUSES = ['in_progress', 'achieved'];
const COMMENT_MAX = 5000;

// The tickets opened to fulfil an initiative, by title and status — enough to
// see whether the work is moving without leaving the page. Deliberately not the
// whole ticket, and the board is still reported per ticket: an initiative now
// belongs to one board, but tickets linked before the board-scoping migration
// may sit on another, and hiding which board a ticket is on would make that
// list unreadable.
//
// Approvers are included in full (name and decision) because every approver of
// a draft has to be able to see who else is approving it. The activity log is
// not: it grows without bound, so it has its own endpoint and is only loaded
// when someone opens the initiative.
const initiativeInclude = {
  board: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  tickets: {
    select: {
      id: true,
      title: true,
      status: true,
      column: { select: { board: { select: { id: true, name: true } } } },
    },
    orderBy: { updatedAt: 'desc' },
  },
  approvers: {
    select: {
      id: true,
      userId: true,
      status: true,
      decidedAt: true,
      createdAt: true,
      user: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
};

const activityInclude = { actor: { select: { id: true, name: true } } };

/** The creator sets the status; an admin can too, for when someone has left. */
function canEdit(initiative, user) {
  return initiative.createdById === user.id || user.role === 'admin';
}

function isApprover(initiative, user) {
  return (initiative.approvers || []).some((a) => a.userId === user.id);
}

/**
 * Who may see a draft: its creator, its approvers, and a system admin. A draft
 * has not gone live, so the rest of the board does not see it yet. Everyone
 * who can see the board sees a live one.
 */
function canSee(initiative, user) {
  if (initiative.stage !== 'draft') return true;
  return user.role === 'admin' || initiative.createdById === user.id || isApprover(initiative, user);
}

/** The same rule as a Prisma filter, for lists. */
function visibleWhere(user) {
  if (user.role === 'admin') return {};
  return {
    OR: [
      { stage: 'live' },
      { createdById: user.id },
      { approvers: { some: { userId: user.id } } },
    ],
  };
}

/** Who may write in the activity log: creator, approvers, system admin. */
function canComment(initiative, user) {
  return canEdit(initiative, user) || isApprover(initiative, user);
}

/** Load one with everything the routes check, or null. */
function load(id) {
  return prisma.initiative.findUnique({ where: { id }, include: initiativeInclude });
}

/**
 * Write an activity entry, and touch the initiative so its `updatedAt` moves.
 * The panel uses `updatedAt` to know when the log it is showing is stale, which
 * is how a comment left by one approver reaches another without a reload.
 */
async function logActivity(tx, initiativeId, actorId, type, body = null) {
  await tx.initiativeActivity.create({ data: { initiativeId, actorId, type, body } });
  await tx.initiative.update({ where: { id: initiativeId }, data: { updatedAt: new Date() } });
}

/**
 * Create notifications for a set of people, skipping whoever did the thing.
 * Returns the rows, to announce after the transaction commits.
 */
async function notify(tx, initiative, userIds, actorId, { type, title, body }) {
  const recipients = [...new Set(userIds)].filter((id) => id && id !== actorId);
  const rows = [];
  for (const userId of recipients) {
    rows.push(
      await tx.notification.create({
        data: { userId, type, title, body, boardId: initiative.boardId, initiativeId: initiative.id },
      })
    );
  }
  return rows;
}

/**
 * After a commit: send the notifications, and tell every open initiatives panel
 * that might be showing this initiative to refresh it.
 *
 * A draft is only announced to the people who can see it — its creator and
 * approvers, by their personal rooms — so its existence does not leak to the
 * rest of the board through the socket. A live one is announced to the board.
 */
function announce(req, initiative, notifications = [], extraUserIds = []) {
  for (const n of notifications) {
    req.io.to(`user:${n.userId}`).emit('notification', n);
    emailNotification(n);
  }
  const payload = { id: initiative.id, boardId: initiative.boardId };
  const people = new Set([
    initiative.createdById,
    ...(initiative.approvers || []).map((a) => a.userId),
    ...extraUserIds,
  ]);
  for (const userId of people) req.io.to(`user:${userId}`).emit('initiative-changed', payload);
  if (initiative.stage === 'live') req.io.to(`board:${initiative.boardId}`).emit('initiative-changed', payload);
}

/** The signed-in user's name. The session token carries only id, email and role. */
async function nameOf(req) {
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, select: { name: true } });
  return me?.name || 'Someone';
}

const fail = (res, e) => { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); };

// A board's initiatives. `?boardId=` narrows to one board; without it you get
// the initiatives of every board you can see. Live work first, newest within
// that — descending, because "in_progress" sorts after "achieved"
// alphabetically.
//
// Drafts are included only for the people who may see them. `?stage=live`
// leaves drafts out altogether, for the ticket pickers: a ticket cannot be
// pointed at an initiative that has not been approved yet.
router.get('/', authenticate, async (req, res) => {
  try {
    const scope = await listScope(req);
    if (scope.error) return res.status(scope.status).json({ error: scope.error });

    const where = { AND: [scope.where, visibleWhere(req.user)] };
    if (req.query.stage === 'live') where.AND.push({ stage: 'live' });

    const initiatives = await prisma.initiative.findMany({
      where,
      include: initiativeInclude,
      orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
    });
    res.json(initiatives);
  } catch (e) { fail(res, e); }
});

// One initiative. Used to refresh a single row when something changes.
router.get('/:id', authenticate, async (req, res) => {
  try {
    const initiative = await load(req.params.id);
    if (!initiative || !canSee(initiative, req.user)) return res.status(404).json({ error: 'Not found' });
    if (!(await canViewBoard(req, initiative.boardId))) {
      return res.status(403).json({ error: 'You do not have access to that board' });
    }
    res.json(initiative);
  } catch (e) { fail(res, e); }
});

// Its activity log, oldest first. Everyone who can see the initiative can read
// it, so a live initiative carries the record of how it was approved.
router.get('/:id/activity', authenticate, async (req, res) => {
  try {
    const initiative = await load(req.params.id);
    if (!initiative || !canSee(initiative, req.user)) return res.status(404).json({ error: 'Not found' });
    if (!(await canViewBoard(req, initiative.boardId))) {
      return res.status(403).json({ error: 'You do not have access to that board' });
    }
    const activity = await prisma.initiativeActivity.findMany({
      where: { initiativeId: initiative.id },
      include: activityInclude,
      orderBy: { createdAt: 'asc' },
    });
    res.json(activity);
  } catch (e) { fail(res, e); }
});

// Create one on a board. Open to any member of that board.
//
// `requiresApproval: true` makes it a draft: it is not live until a majority of
// the approvers the creator names have approved it and the creator takes it
// live.
router.post('/', authenticate, async (req, res) => {
  try {
    const title = (req.body.title || '').trim();
    const description = (req.body.description || '').trim();
    if (!title) return res.status(400).json({ error: 'Say what the initiative is' });
    if (!description) return res.status(400).json({ error: 'Add a bit more about it' });

    const target = await writeScope(req, {
      boardId: req.body.boardId,
      requiredMessage: 'Choose the board this initiative belongs to',
    });
    if (target.error) return res.status(target.status).json({ error: target.error });

    const status = req.body.status && STATUSES.includes(req.body.status)
      ? req.body.status
      : 'in_progress';
    const requiresApproval = req.body.requiresApproval === true;

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.initiative.create({
        data: {
          title,
          description,
          status,
          boardId: target.boardId,
          createdById: req.user.id,
          requiresApproval,
          stage: requiresApproval ? 'draft' : 'live',
          wentLiveAt: requiresApproval ? null : new Date(),
        },
      });
      await tx.initiativeActivity.create({
        data: {
          initiativeId: row.id,
          actorId: req.user.id,
          type: 'created',
          body: requiresApproval ? 'Created as a draft that needs approval' : null,
        },
      });
      return row;
    });

    const initiative = await load(created.id);
    announce(req, initiative);
    res.json(initiative);
  } catch (e) { fail(res, e); }
});

// Update one — its creator or an admin. Status, title and description.
router.patch('/:id', authenticate, async (req, res) => {
  try {
    const existing = await load(req.params.id);
    if (!existing || !canSee(existing, req.user)) return res.status(404).json({ error: 'Not found' });
    if (!canEdit(existing, req.user)) {
      return res.status(403).json({ error: 'Only the creator of an initiative can change it' });
    }

    const data = {};
    const changed = [];
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) {
        return res.status(400).json({ error: 'Status must be in_progress or achieved' });
      }
      // Progress is a property of live work. A draft has no progress to report.
      if (existing.stage === 'draft' && req.body.status !== existing.status) {
        return res.status(409).json({ error: 'Take the initiative live before changing its status' });
      }
      if (req.body.status !== existing.status) changed.push('status');
      data.status = req.body.status;
    }
    if (req.body.title !== undefined) {
      const title = (req.body.title || '').trim();
      if (!title) return res.status(400).json({ error: 'Say what the initiative is' });
      if (title !== existing.title) changed.push('title');
      data.title = title;
    }
    if (req.body.description !== undefined) {
      const description = (req.body.description || '').trim();
      if (!description) return res.status(400).json({ error: 'Add a bit more about it' });
      if (description !== existing.description) changed.push('description');
      data.description = description;
    }
    if (req.body.boardId !== undefined) {
      // Approvers are chosen from the board's members, so moving a draft would
      // leave it with approvers who may not be on the new board.
      if (existing.stage === 'draft' && req.body.boardId !== existing.boardId) {
        return res.status(409).json({ error: 'A draft cannot move to another board' });
      }
      const target = await writeScope(req, {
        boardId: req.body.boardId,
        requiredMessage: 'An initiative has to belong to a board',
      });
      if (target.error) return res.status(target.status).json({ error: target.error });
      data.boardId = target.boardId;
    }

    await prisma.$transaction(async (tx) => {
      await tx.initiative.update({ where: { id: existing.id }, data });
      if (changed.length) {
        const words = { title: 'the title', description: 'the description', status: 'the status' };
        await logActivity(tx, existing.id, req.user.id, 'edited',
          `Changed ${changed.map((c) => words[c]).join(' and ')}` +
          (changed.includes('status') ? ` to ${data.status === 'achieved' ? 'Achieved' : 'In Progress'}` : ''));
      }
    });

    const initiative = await load(existing.id);
    announce(req, initiative);
    res.json(initiative);
  } catch (e) { fail(res, e); }
});

// Remove one — its creator or an admin. The tickets raised for it survive: the
// foreign key is SET NULL, so retiring an initiative never deletes work.
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const existing = await load(req.params.id);
    if (!existing || !canSee(existing, req.user)) return res.status(404).json({ error: 'Not found' });
    if (!canEdit(existing, req.user)) {
      return res.status(403).json({ error: 'Only the creator of an initiative can remove it' });
    }
    await prisma.initiative.delete({ where: { id: existing.id } });
    announce(req, existing);
    res.json({ success: true });
  } catch (e) { fail(res, e); }
});

// ── Approval ────────────────────────────────────────────────────────────────

/** Shared guard for the routes that only make sense on a draft. */
async function loadDraft(req, res) {
  const initiative = await load(req.params.id);
  if (!initiative || !canSee(initiative, req.user)) {
    res.status(404).json({ error: 'Not found' });
    return null;
  }
  if (initiative.stage !== 'draft') {
    res.status(409).json({ error: 'This initiative is already live, so its approval is closed' });
    return null;
  }
  return initiative;
}

// Name an approver. Creator (or admin) only, while it is a draft. Approvers come
// from the initiative's board, and the creator cannot approve their own work.
router.post('/:id/approvers', authenticate, async (req, res) => {
  try {
    const initiative = await loadDraft(req, res);
    if (!initiative) return;
    if (!canEdit(initiative, req.user)) {
      return res.status(403).json({ error: 'Only the creator of an initiative can choose its approvers' });
    }

    const userId = typeof req.body.userId === 'string' ? req.body.userId : '';
    if (!userId) return res.status(400).json({ error: 'Choose someone to approve it' });
    if (userId === initiative.createdById) {
      return res.status(400).json({ error: 'The creator cannot approve their own initiative' });
    }
    const membership = await prisma.boardMember.findUnique({
      where: { userId_boardId: { userId, boardId: initiative.boardId } },
      include: { user: { select: { name: true } } },
    });
    if (!membership) return res.status(400).json({ error: 'Approvers have to be members of the board' });

    let notifications;
    try {
      notifications = await prisma.$transaction(async (tx) => {
        await tx.initiativeApprover.create({ data: { initiativeId: initiative.id, userId } });
        await logActivity(tx, initiative.id, req.user.id, 'approver_added', membership.user.name);
        return notify(tx, initiative, [userId], req.user.id, {
          type: 'initiative_approval_requested',
          title: 'You were asked to approve an initiative',
          body: `"${initiative.title}"`,
        });
      });
    } catch (e) {
      if (e.code === 'P2002') return res.status(409).json({ error: 'They are already an approver' });
      throw e;
    }

    const updated = await load(initiative.id);
    announce(req, updated, notifications);
    res.json(updated);
  } catch (e) { fail(res, e); }
});

// Remove an approver. Creator (or admin) only, while it is a draft. Their
// earlier comments stay in the log: the record is not rewritten.
router.delete('/:id/approvers/:userId', authenticate, async (req, res) => {
  try {
    const initiative = await loadDraft(req, res);
    if (!initiative) return;
    if (!canEdit(initiative, req.user)) {
      return res.status(403).json({ error: 'Only the creator of an initiative can change its approvers' });
    }
    const approver = initiative.approvers.find((a) => a.userId === req.params.userId);
    if (!approver) return res.status(404).json({ error: 'They are not an approver' });

    await prisma.$transaction(async (tx) => {
      await tx.initiativeApprover.delete({ where: { id: approver.id } });
      await logActivity(tx, initiative.id, req.user.id, 'approver_removed', approver.user.name);
    });

    const updated = await load(initiative.id);
    // The removed approver can no longer see the draft; their panel needs telling.
    announce(req, updated, [], [approver.userId]);
    res.json(updated);
  } catch (e) { fail(res, e); }
});

// Leave a comment. The creator and every approver can, before or after
// approving: the point is that approvers can ask for changes and the creator
// can answer them. Closed once the initiative is live — the log then stands as
// the record of how it was approved.
router.post('/:id/comments', authenticate, async (req, res) => {
  try {
    const initiative = await loadDraft(req, res);
    if (!initiative) return;
    if (!canComment(initiative, req.user)) {
      return res.status(403).json({ error: 'Only the creator and the approvers can comment' });
    }
    const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
    if (!body) return res.status(400).json({ error: 'Write a comment first' });
    if (body.length > COMMENT_MAX) {
      return res.status(400).json({ error: `Keep a comment under ${COMMENT_MAX} characters` });
    }

    const actorName = await nameOf(req);
    const everyone = [initiative.createdById, ...initiative.approvers.map((a) => a.userId)];
    const notifications = await prisma.$transaction(async (tx) => {
      await logActivity(tx, initiative.id, req.user.id, 'comment', body);
      return notify(tx, initiative, everyone, req.user.id, {
        type: 'initiative_comment',
        title: `${actorName} commented on an initiative`,
        body: `"${initiative.title}": ${body.length > 200 ? `${body.slice(0, 200)}…` : body}`,
      });
    });

    const updated = await load(initiative.id);
    announce(req, updated, notifications);
    res.json(updated);
  } catch (e) { fail(res, e); }
});

// An approver approves, or withdraws an approval they gave. Only the named
// approver, and only while it is a draft.
router.post('/:id/approval', authenticate, async (req, res) => {
  try {
    const initiative = await loadDraft(req, res);
    if (!initiative) return;
    const mine = initiative.approvers.find((a) => a.userId === req.user.id);
    if (!mine) return res.status(403).json({ error: 'Only an approver of this initiative can approve it' });

    const approve = req.body.approve !== false;
    if ((mine.status === 'approved') === approve) {
      const updated = await load(initiative.id);
      return res.json(updated);
    }

    const actorName = await nameOf(req);
    const hadMajority = hasMajority(initiative.approvers);
    const nextApprovers = initiative.approvers.map((a) =>
      a.id === mine.id ? { ...a, status: approve ? 'approved' : 'pending' } : a
    );
    const nowMajority = hasMajority(nextApprovers);
    const { approved, total } = approvalCount(nextApprovers);

    const notifications = await prisma.$transaction(async (tx) => {
      await tx.initiativeApprover.update({
        where: { id: mine.id },
        data: approve ? { status: 'approved', decidedAt: new Date() } : { status: 'pending', decidedAt: null },
      });
      await logActivity(tx, initiative.id, req.user.id, approve ? 'approved' : 'approval_withdrawn',
        `${approved} of ${total} approved`);

      const rows = await notify(tx, initiative, [initiative.createdById], req.user.id, {
        type: approve ? 'initiative_approved' : 'initiative_approval_withdrawn',
        title: approve
          ? `${actorName} approved your initiative`
          : `${actorName} withdrew their approval`,
        body: `"${initiative.title}": ${approved} of ${total} approved`,
      });
      if (!hadMajority && nowMajority) {
        rows.push(...(await notify(tx, initiative, [initiative.createdById], req.user.id, {
          type: 'initiative_ready',
          title: 'Your initiative can go live',
          body: `A majority of approvers approved "${initiative.title}". Open it to take it live.`,
        })));
      }
      return rows;
    });

    const updated = await load(initiative.id);
    announce(req, updated, notifications);
    res.json(updated);
  } catch (e) { fail(res, e); }
});

// Take a draft live. The creator (or an admin), and only once more than half
// of its approvers have approved.
router.post('/:id/go-live', authenticate, async (req, res) => {
  try {
    const initiative = await loadDraft(req, res);
    if (!initiative) return;
    if (!canEdit(initiative, req.user)) {
      return res.status(403).json({ error: 'Only the creator of an initiative can take it live' });
    }
    if (!hasMajority(initiative.approvers)) {
      const { approved, total } = approvalCount(initiative.approvers);
      return res.status(409).json({
        error: total === 0
          ? 'Add approvers first. It can go live once most of them approve.'
          : `Only ${approved} of ${total} approvers have approved. It needs a majority to go live.`,
      });
    }

    const { approved, total } = approvalCount(initiative.approvers);
    const notifications = await prisma.$transaction(async (tx) => {
      // Conditional on still being a draft, so two clicks cannot both succeed.
      const { count } = await tx.initiative.updateMany({
        where: { id: initiative.id, stage: 'draft' },
        data: { stage: 'live', wentLiveAt: new Date() },
      });
      if (count === 0) return null;
      await logActivity(tx, initiative.id, req.user.id, 'went_live', `with ${approved} of ${total} approvals`);
      return notify(tx, initiative, initiative.approvers.map((a) => a.userId), req.user.id, {
        type: 'initiative_live',
        title: 'An initiative you approved is live',
        body: `"${initiative.title}"`,
      });
    });
    if (notifications === null) {
      return res.status(409).json({ error: 'This initiative is already live' });
    }

    const updated = await load(initiative.id);
    announce(req, updated, notifications);
    res.json(updated);
  } catch (e) { fail(res, e); }
});

module.exports = router;
