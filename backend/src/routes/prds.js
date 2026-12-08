const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticate } = require('../middleware/auth');
const { canViewBoard, canEditBoard } = require('../lib/boardAccess');
const { ticketInclude } = require('../lib/ticketInclude');
const { approvalBlockedReason } = require('../lib/prdAdminBlocks');
const { emailNotification } = require('../lib/email');

const router = express.Router();
const prisma = new PrismaClient();

const CLASSIFICATIONS = ['new_product', 'major_feature', 'minor_enhancement'];

/**
 * §17: the fewest approvers a PRD can be published with. Originally two; now
 * one, so a PRD can go out for sign-off to a single approver.
 */
const MIN_APPROVERS = 1;

const DECISIONS = ['approved', 'changes_requested'];

/**
 * The sections an author may write. The brief's numbering is kept in the
 * comments so the two can be read side by side.
 */
const SECTIONS = [
  'overview',
  'goals',
  'userStories',
  'functionalReqs',
  'nonFunctionalReqs',
  'userFlows',
  'assumptions',
  'platforms',
  'inScope',
  'outOfScope',
  'acceptanceCriteria',
  'successMetrics',
];

/**
 * Sections that must be filled in before a PRD can be published, with the
 * wording used to refuse. Required is a condition of *publishing*: a draft is
 * saved from the first keystroke and is allowed to be as empty as it likes.
 */
const REQUIRED_TO_PUBLISH = [
  ['overview', 'an overview and problem statement'],
  ['goals', 'goals'],
  ['inScope', 'what is in scope'],
  ['outOfScope', 'what is out of scope'],
  ['acceptanceCriteria', 'acceptance criteria'],
  ['successMetrics', 'success metrics'],
];

const prdInclude = {
  createdBy: { select: { id: true, name: true } },
  board: { select: { id: true, name: true } },
  canvasProject: { select: { id: true, name: true } },
  canvasFeature: { select: { id: true, text: true } },
  personas: {
    include: { persona: { select: { id: true, name: true, segment: true } } },
  },
  adminBlocks: {
    orderBy: { createdAt: 'asc' },
    include: {
      assignee: { select: { id: true, name: true, email: true } },
      ticket: { select: { id: true, title: true, status: true } },
    },
  },
  approvers: {
    orderBy: { createdAt: 'asc' },
    include: {
      user: { select: { id: true, name: true, email: true } },
      ticket: { select: { id: true, title: true, status: true } },
    },
  },
};

/** Loads a PRD with the board id needed to authorise against it. */
async function loadPrd(id) {
  return prisma.prd.findUnique({ where: { id }, include: prdInclude });
}

/** The creator owns the document; a system admin can act on it too. */
function isOwner(prd, user) {
  return prd.createdById === user.id || user.role === 'admin';
}

/**
 * Whether the author may still write to it.
 *
 * A draft, obviously — and a published PRD too, right up until it is approved.
 *
 * Publishing circulates a document for sign-off; it is not the moment the
 * document stops being written. The author and a workspace admin keep editing
 * it — the §16 administrative blocks included — while approvers are reading,
 * because that is exactly when the gaps they point out need filling, and
 * waiting for a formal change request to fix a typo helps nobody.
 *
 * Approval is what closes it. Once every named approver has approved, the
 * document they approved is the document that stands; editing it afterwards
 * would turn their sign-off into a signature on something else. That is the
 * one state this refuses.
 */
function isWritable(prd) {
  if (prd.status !== 'published') return true;
  const approvers = prd.approvers ?? [];
  return !(approvers.length > 0 && approvers.every((a) => a.status === 'approved'));
}

/** The wording used whenever a write is refused because it is signed off. */
const APPROVED_AND_CLOSED = 'This PRD has been approved, so it can no longer be changed';

/** Trims a section, turning a blank into null so "required" means something. */
function section(value) {
  return (value || '').trim() || null;
}

/**
 * Escapes text going into a generated ticket description.
 *
 * Descriptions are rich-text HTML and are rendered with
 * dangerouslySetInnerHTML, so a PRD title or a role name containing markup
 * would otherwise be executed in every reader's browser.
 */
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Where a generated task lands: the board's "To Do" column, which is what the
 * brief means by "their To-do". Falls back to the first column, because a board
 * can have been renamed and a task nobody can find is worse than one in the
 * wrong column.
 */
async function todoColumnFor(boardId) {
  const columns = await prisma.column.findMany({
    where: { boardId },
    orderBy: { order: 'asc' },
    select: { id: true, name: true },
  });
  return columns.find((c) => c.name.trim().toLowerCase() === 'to do') ?? columns[0] ?? null;
}

/** The assignee has to be someone on the board, or the task lands where they cannot see it. */
async function isBoardMember(userId, boardId) {
  const membership = await prisma.boardMember.findUnique({
    where: { userId_boardId: { userId, boardId } },
  });
  return !!membership;
}

/**
 * Raise the task a §16 block's assignee gets, and tell them about it.
 *
 * Publishing is normally the moment this happens, but a block can also be added
 * to a PRD that is already published and still waiting on its approvers — and
 * an assignee nobody tells has no way of knowing they owe an answer. So the
 * same work happens whenever a block first becomes visible to the person who
 * owns it, rather than only inside the publish route.
 *
 * Nobody is notified about their own doing, so an author assigning themselves a
 * block gets the task without the notification.
 *
 * These tasks are assigned with no sprint, which the ticket routes would refuse
 * — nothing in the backlog can be given an owner. Deliberately so: a PRD block
 * is handed to a named person because the document names them, not queued for
 * somebody to schedule. They show up in the board's backlog list, which names
 * their assignee for exactly this reason.
 */
async function raiseAdminBlockTask(tx, prd, block, actor, column) {
  const ticket = await tx.ticket.create({
    data: {
      title: `${prd.title} — ${block.role}`,
      description:
        `<p>Your <strong>${escapeHtml(block.role)}</strong> section of the PRD ` +
        `“${escapeHtml(prd.title)}” is ready to fill in: the data you need, and the ` +
        `actions you need to take with this product.</p>` +
        `<p>Use <strong>Open PRD</strong> on this ticket to read the whole document. ` +
        `Everything else is read-only to you — your two answers are the only part ` +
        `you can change.</p>`,
      status: column.name,
      columnId: column.id,
      assigneeId: block.assigneeId,
      createdById: actor.id,
      prdId: prd.id,
    },
  });
  await tx.prdAdminBlock.update({ where: { id: block.id }, data: { ticketId: ticket.id } });

  if (block.assigneeId === actor.id) return { ticket, notification: null };
  const notification = await tx.notification.create({
    data: {
      userId: block.assigneeId,
      type: 'prd_admin_block',
      title: 'You have a PRD section to complete',
      body: `"${prd.title}" — ${block.role}`,
      ticketId: ticket.id,
      boardId: prd.boardId,
    },
  });
  return { ticket, notification };
}

/** The same, for §17: the task and notification that ask someone to approve. */
async function raiseApproverTask(tx, prd, approver, actor, column) {
  const ticket = await tx.ticket.create({
    data: {
      title: `Approve: ${prd.title}`,
      description:
        `<p>You have been asked to approve the PRD ` +
        `“${escapeHtml(prd.title)}”. Use <strong>Open PRD</strong> on this ticket to read ` +
        `every section, including the administrative blocks and whatever has been ` +
        `filled in so far.</p>` +
        `<p>Approving is only possible once every administrative block has been ` +
        `answered. Until then you can still request changes, which is how you chase ` +
        `an outstanding one.</p>`,
      status: column.name,
      columnId: column.id,
      assigneeId: approver.userId,
      createdById: actor.id,
      prdId: prd.id,
    },
  });
  await tx.prdApprover.update({ where: { id: approver.id }, data: { ticketId: ticket.id } });

  if (approver.userId === actor.id) return { ticket, notification: null };
  const notification = await tx.notification.create({
    data: {
      userId: approver.userId,
      type: 'prd_approval_requested',
      title: 'You were asked to approve a PRD',
      body: `"${prd.title}"`,
      ticketId: ticket.id,
      boardId: prd.boardId,
    },
  });
  return { ticket, notification };
}

/**
 * Tell everyone about tasks and notifications a transaction has just committed.
 *
 * Always after the commit, never inside it: a notification emitted from a
 * transaction that then rolls back tells somebody about work that does not
 * exist. Tickets are re-read in full rather than echoed from the narrow row
 * that created them, because the board renders fields a partial ticket would
 * reach it missing.
 */
async function announceRaised(req, boardId, ticketIds, notifications) {
  for (const notification of notifications) {
    req.io.to(`user:${notification.userId}`).emit('notification', notification);
    emailNotification(notification);
  }
  const ids = ticketIds.filter(Boolean);
  if (!ids.length) return;
  const raised = await prisma.ticket.findMany({ where: { id: { in: ids } }, include: ticketInclude });
  for (const ticket of raised) req.io.to(`board:${boardId}`).emit('ticket-created', ticket);
}

/**
 * Drop the task a block or approver row raised, when that row is removed.
 *
 * A published PRD stays editable until it is approved, so a block can be taken
 * off one after its task already exists. Leaving the task behind would leave
 * somebody holding a to-do for a section of the document that is gone.
 */
async function dropRaisedTask(req, boardId, ticketId) {
  if (!ticketId) return;
  try {
    await prisma.ticket.delete({ where: { id: ticketId } });
    req.io.to(`board:${boardId}`).emit('ticket-deleted', ticketId);
  } catch (e) {
    // Already gone — somebody deleted it from the board. Nothing to undo.
    if (e.code !== 'P2025') throw e;
  }
}

// Every PRD on a board, to anyone who can see that board. Drafts included:
// a board member seeing that a document exists and is unfinished is the point
// of having it in the tool rather than in somebody's notes app.
router.get('/', authenticate, async (req, res) => {
  try {
    const { boardId } = req.query;
    if (!boardId) return res.status(400).json({ error: 'boardId required' });
    if (!(await canViewBoard(req, boardId))) return res.status(403).json({ error: 'Access denied' });

    const prds = await prisma.prd.findMany({
      where: { boardId },
      include: prdInclude,
      orderBy: [{ updatedAt: 'desc' }],
    });
    res.json(prds);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

router.get('/:id', authenticate, async (req, res) => {
  try {
    const prd = await loadPrd(req.params.id);
    if (!prd) return res.status(404).json({ error: 'Not found' });
    if (!(await canViewBoard(req, prd.boardId))) return res.status(403).json({ error: 'Access denied' });
    res.json(prd);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

// Start one. Opens as a draft with nothing but a title, because the builder is
// reached by adding a product to the canvas — the author has not written
// anything yet at the moment it opens.
//
// `canvasProjectId` attaches it to a project as one of its products, which is
// how documents are started now. `canvasFeatureId` is still accepted so the PRDs
// already attached to a feature keep working; nothing in the UI creates one that
// way any more.
router.post('/', authenticate, async (req, res) => {
  try {
    const { boardId, canvasFeatureId, canvasProjectId } = req.body;
    const title = (req.body.title || '').trim();
    if (!boardId) return res.status(400).json({ error: 'boardId required' });
    if (!title) return res.status(400).json({ error: 'A PRD needs a title' });
    if (!(await canEditBoard(req, boardId))) {
      return res.status(403).json({ error: 'Only a board admin can start a PRD' });
    }

    if (canvasFeatureId) {
      const existing = await prisma.prd.findUnique({ where: { canvasFeatureId } });
      if (existing) return res.status(409).json({ error: 'That feature already has a PRD' });
    }

    // A product belongs to a project on the PRD's own board. Checked rather than
    // trusted: the id arrives from the client, and attaching a document to
    // another board's project would show it to people who cannot see the board
    // it was written for.
    if (canvasProjectId) {
      const project = await prisma.canvasProject.findUnique({
        where: { id: canvasProjectId },
        select: { boardId: true },
      });
      if (!project) return res.status(404).json({ error: 'That project no longer exists' });
      if (project.boardId !== boardId) {
        return res.status(422).json({ error: 'That project belongs to another board' });
      }
    }

    const prd = await prisma.prd.create({
      data: {
        title,
        boardId,
        canvasProjectId: canvasProjectId || null,
        canvasFeatureId: canvasFeatureId || null,
        version: (req.body.version || '').trim() || null,
        createdById: req.user.id,
      },
      include: prdInclude,
    });
    req.io.to(`board:${boardId}`).emit('prd-changed', { boardId, prdId: prd.id });
    res.json(prd);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

// Save progress. Any subset of the sections, so the form can autosave as it is
// written rather than only on a deliberate Save.
router.patch('/:id', authenticate, async (req, res) => {
  try {
    const prd = await loadPrd(req.params.id);
    if (!prd) return res.status(404).json({ error: 'Not found' });
    if (!isOwner(prd, req.user)) {
      return res.status(403).json({ error: 'Only the author of a PRD can change it' });
    }
    if (!isWritable(prd)) {
      return res.status(409).json({ error: APPROVED_AND_CLOSED });
    }

    const data = {};
    if (req.body.title !== undefined) {
      const title = (req.body.title || '').trim();
      if (!title) return res.status(400).json({ error: 'A PRD needs a title' });
      data.title = title;
    }
    if (req.body.version !== undefined) data.version = section(req.body.version);
    if (req.body.classification !== undefined) {
      const value = (req.body.classification || '').trim();
      if (value && !CLASSIFICATIONS.includes(value)) {
        return res.status(400).json({ error: 'Classification must be new_product, major_feature or minor_enhancement' });
      }
      data.classification = value || null;
    }
    for (const field of SECTIONS) {
      if (req.body[field] !== undefined) data[field] = section(req.body[field]);
    }

    // §10 Target Personas: the whole selection is replaced, so unticking one
    // removes it without a separate call.
    const personaIds = Array.isArray(req.body.personaIds) ? [...new Set(req.body.personaIds)] : null;

    // A persona belongs to one board since 20261104_board_scoping, so a PRD may
    // only target personas on its own board.
    //
    // Only *newly added* personas are checked. A PRD written before that
    // migration can legitimately hold a persona from another board, and every
    // save sends the whole selection — so validating the selection as a whole
    // would make such a PRD unsaveable until the author removed a persona they
    // cannot see in the picker. Already-joined personas are therefore allowed
    // through unchanged; reaching for a *new* foreign one is refused.
    if (personaIds && personaIds.length) {
      const alreadyJoined = new Set(prd.personas.map((p) => p.personaId));
      const added = personaIds.filter((id) => !alreadyJoined.has(id));

      if (added.length) {
        const chosen = await prisma.persona.findMany({
          where: { id: { in: added } },
          select: { id: true, name: true, boardId: true },
        });
        if (chosen.length !== added.length) {
          return res.status(400).json({ error: 'One of those personas no longer exists' });
        }
        const foreign = chosen.filter((c) => c.boardId !== prd.boardId);
        if (foreign.length) {
          return res.status(422).json({
            error: `${foreign.map((f) => f.name).join(', ')} ${foreign.length > 1 ? 'belong' : 'belongs'} to another board`,
          });
        }
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (personaIds) {
        await tx.prdPersona.deleteMany({ where: { prdId: prd.id } });
        if (personaIds.length) {
          await tx.prdPersona.createMany({
            data: personaIds.map((personaId) => ({ prdId: prd.id, personaId })),
            skipDuplicates: true,
          });
        }
      }
      return tx.prd.update({ where: { id: prd.id }, data, include: prdInclude });
    });

    req.io.to(`board:${prd.boardId}`).emit('prd-changed', { boardId: prd.boardId, prdId: prd.id });
    res.json(updated);
  } catch (e) {
    if (e.code === 'P2003' || e.code === 'P2025') {
      return res.status(400).json({ error: 'One of those personas no longer exists' });
    }
    console.error(e);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

// --- §16 Administrative blocks ---

// Add a block: a role, and the board member who owns it.
//
// Open for as long as the PRD is writable, which now includes a published one
// still waiting on its approvers — a missing administrative section is one of
// the commonest things an approver points out, and the author has to be able to
// fix it where they are. A block added after publishing raises its task and
// notifies its assignee straight away, since publishing is no longer the moment
// that happens for every block.
router.post('/:id/admin-blocks', authenticate, async (req, res) => {
  try {
    const prd = await loadPrd(req.params.id);
    if (!prd) return res.status(404).json({ error: 'Not found' });
    if (!isOwner(prd, req.user)) {
      return res.status(403).json({ error: 'Only the author of a PRD can assign its admin blocks' });
    }
    if (!isWritable(prd)) {
      return res.status(409).json({ error: `${APPROVED_AND_CLOSED}, including its admin blocks` });
    }

    const role = (req.body.role || '').trim();
    const { assigneeId } = req.body;
    if (!role) return res.status(400).json({ error: 'Give the block a role' });
    if (!assigneeId) return res.status(400).json({ error: 'Choose who the block is for' });
    if (!(await isBoardMember(assigneeId, prd.boardId))) {
      return res.status(400).json({ error: 'That person is not a member of this board' });
    }

    const live = prd.status === 'published';
    const column = live ? await todoColumnFor(prd.boardId) : null;
    if (live && !column) {
      return res.status(400).json({ error: 'This board has no columns, so the block\'s task cannot be raised' });
    }

    const raised = await prisma.$transaction(async (tx) => {
      const block = await tx.prdAdminBlock.create({ data: { prdId: prd.id, role, assigneeId } });
      if (!live) return { ticket: null, notification: null };
      return raiseAdminBlockTask(tx, prd, block, req.user, column);
    });

    await announceRaised(
      req,
      prd.boardId,
      [raised.ticket?.id],
      raised.notification ? [raised.notification] : []
    );

    const updated = await loadPrd(prd.id);
    req.io.to(`board:${prd.boardId}`).emit('prd-changed', { boardId: prd.boardId, prdId: prd.id });
    res.json(updated);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

/**
 * Fill in or retarget a block.
 *
 * The author owns the role and the assignee; the assignee owns the two answers.
 * Neither writes the other's half — that is what assigning a block means, and
 * the brief says the assignee "is only able to fill out the admin role block
 * they've been assigned".
 */
router.patch('/admin-blocks/:blockId', authenticate, async (req, res) => {
  try {
    const block = await prisma.prdAdminBlock.findUnique({
      where: { id: req.params.blockId },
      include: { prd: { select: { id: true, boardId: true, status: true, createdById: true, approvers: { select: { status: true } } } } },
    });
    if (!block) return res.status(404).json({ error: 'Not found' });

    const owner = isOwner(block.prd, req.user);
    const assignee = block.assigneeId === req.user.id;
    if (!owner && !assignee) return res.status(403).json({ error: 'That block is not yours to change' });

    const data = {};

    if (req.body.dataNeeded !== undefined || req.body.actionsNeeded !== undefined) {
      if (!assignee) {
        return res.status(403).json({ error: 'Only the person a block is assigned to can answer it' });
      }
      if (req.body.dataNeeded !== undefined) data.dataNeeded = section(req.body.dataNeeded);
      if (req.body.actionsNeeded !== undefined) data.actionsNeeded = section(req.body.actionsNeeded);
    }

    if (req.body.role !== undefined || req.body.assigneeId !== undefined) {
      if (!owner) return res.status(403).json({ error: 'Only the author of a PRD can retarget a block' });
      if (!isWritable(block.prd)) {
        return res.status(409).json({ error: `${APPROVED_AND_CLOSED}, including its admin blocks` });
      }
      if (req.body.role !== undefined) {
        const role = (req.body.role || '').trim();
        if (!role) return res.status(400).json({ error: 'Give the block a role' });
        data.role = role;
      }
      if (req.body.assigneeId !== undefined) {
        if (!(await isBoardMember(req.body.assigneeId, block.prd.boardId))) {
          return res.status(400).json({ error: 'That person is not a member of this board' });
        }
        data.assigneeId = req.body.assigneeId;
      }
    }

    await prisma.prdAdminBlock.update({ where: { id: block.id }, data });
    const updated = await loadPrd(block.prd.id);
    req.io.to(`board:${block.prd.boardId}`).emit('prd-changed', { boardId: block.prd.boardId, prdId: block.prd.id });
    res.json(updated);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

router.delete('/admin-blocks/:blockId', authenticate, async (req, res) => {
  try {
    const block = await prisma.prdAdminBlock.findUnique({
      where: { id: req.params.blockId },
      include: { prd: { select: { id: true, boardId: true, status: true, createdById: true, approvers: { select: { status: true } } } } },
    });
    if (!block) return res.status(404).json({ error: 'Not found' });
    if (!isOwner(block.prd, req.user)) {
      return res.status(403).json({ error: 'Only the author of a PRD can remove its admin blocks' });
    }
    if (!isWritable(block.prd)) {
      return res.status(409).json({ error: `${APPROVED_AND_CLOSED}, including its admin blocks` });
    }

    await prisma.prdAdminBlock.delete({ where: { id: block.id } });
    // A block removed after publishing takes its task with it: a to-do for a
    // section that no longer exists is work nobody can finish.
    await dropRaisedTask(req, block.prd.boardId, block.ticketId);
    const updated = await loadPrd(block.prd.id);
    req.io.to(`board:${block.prd.boardId}`).emit('prd-changed', { boardId: block.prd.boardId, prdId: block.prd.id });
    res.json(updated);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

// --- §17 Approvers ---

// Name an approver. Allowed for as long as the PRD is writable, a published one
// awaiting sign-off included — somebody whose opinion turns out to be needed is
// asked there and then, and is told the same way they would have been at
// publishing time.
router.post('/:id/approvers', authenticate, async (req, res) => {
  try {
    const prd = await loadPrd(req.params.id);
    if (!prd) return res.status(404).json({ error: 'Not found' });
    if (!isOwner(prd, req.user)) {
      return res.status(403).json({ error: 'Only the author of a PRD can choose its approvers' });
    }
    if (!isWritable(prd)) {
      return res.status(409).json({ error: `${APPROVED_AND_CLOSED}, including its approvers` });
    }

    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'Choose who should approve' });
    if (!(await isBoardMember(userId, prd.boardId))) {
      return res.status(400).json({ error: 'That person is not a member of this board' });
    }

    const live = prd.status === 'published';
    const column = live ? await todoColumnFor(prd.boardId) : null;
    if (live && !column) {
      return res.status(400).json({ error: 'This board has no columns, so the approval task cannot be raised' });
    }

    let raised = { ticket: null, notification: null };
    try {
      raised = await prisma.$transaction(async (tx) => {
        const approver = await tx.prdApprover.create({ data: { prdId: prd.id, userId } });
        if (!live) return { ticket: null, notification: null };
        return raiseApproverTask(tx, prd, approver, req.user, column);
      });
    } catch (e) {
      if (e.code === 'P2002') return res.status(409).json({ error: 'They are already an approver' });
      throw e;
    }

    await announceRaised(
      req,
      prd.boardId,
      [raised.ticket?.id],
      raised.notification ? [raised.notification] : []
    );

    const updated = await loadPrd(prd.id);
    req.io.to(`board:${prd.boardId}`).emit('prd-changed', { boardId: prd.boardId, prdId: prd.id });
    res.json(updated);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

router.delete('/approvers/:approverId', authenticate, async (req, res) => {
  try {
    const approver = await prisma.prdApprover.findUnique({
      where: { id: req.params.approverId },
      include: { prd: { select: { id: true, boardId: true, status: true, createdById: true, approvers: { select: { status: true } } } } },
    });
    if (!approver) return res.status(404).json({ error: 'Not found' });
    if (!isOwner(approver.prd, req.user)) {
      return res.status(403).json({ error: 'Only the author of a PRD can change its approvers' });
    }
    if (!isWritable(approver.prd)) {
      return res.status(409).json({ error: `${APPROVED_AND_CLOSED}, including its approvers` });
    }

    await prisma.prdApprover.delete({ where: { id: approver.id } });
    await dropRaisedTask(req, approver.prd.boardId, approver.ticketId);
    const updated = await loadPrd(approver.prd.id);
    req.io.to(`board:${approver.prd.boardId}`).emit('prd-changed', {
      boardId: approver.prd.boardId,
      prdId: approver.prd.id,
    });
    res.json(updated);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

/**
 * Approve, or ask for changes with a note.
 *
 * Only the named approver, and only once the PRD is published — there is
 * nothing to sign off on a draft, and the brief is explicit that approvers are
 * not involved until it is created.
 *
 * Either way the author is told: an approval they do not see is as useless as
 * a change request they do not see.
 */
router.post('/approvers/:approverId/decision', authenticate, async (req, res) => {
  try {
    const approver = await prisma.prdApprover.findUnique({
      where: { id: req.params.approverId },
      include: { prd: { select: { id: true, title: true, boardId: true, status: true, createdById: true } } },
    });
    if (!approver) return res.status(404).json({ error: 'Not found' });
    if (approver.userId !== req.user.id) {
      return res.status(403).json({ error: 'Only the named approver can decide' });
    }
    if (approver.prd.status !== 'published') {
      return res.status(409).json({ error: 'There is nothing to approve until the PRD is published' });
    }

    const { status } = req.body;
    if (!DECISIONS.includes(status)) {
      return res.status(400).json({ error: 'Decision must be approved or changes_requested' });
    }

    // §16 has to be complete before anyone signs the document off: approving
    // while a block is unanswered is signing off on a section nobody wrote.
    // Only approval is gated — unanswered blocks are a good reason to send a
    // PRD back, so "request changes" stays open.
    if (status === 'approved') {
      const blocks = await prisma.prdAdminBlock.findMany({
        where: { prdId: approver.prd.id },
        select: { role: true, dataNeeded: true, actionsNeeded: true },
        orderBy: { createdAt: 'asc' },
      });
      const blocked = approvalBlockedReason(blocks);
      if (blocked) return res.status(409).json({ error: blocked });
    }

    await prisma.prdApprover.update({
      where: { id: approver.id },
      data: { status, note: section(req.body.note), decidedAt: new Date() },
    });

    let notification = null;
    if (approver.prd.createdById !== req.user.id) {
      notification = await prisma.notification.create({
        data: {
          userId: approver.prd.createdById,
          type: status === 'approved' ? 'prd_approved' : 'prd_changes_requested',
          title: status === 'approved' ? 'A PRD of yours was approved' : 'Changes were requested on your PRD',
          body: `"${approver.prd.title}" — ${req.user.name}`,
          ticketId: approver.ticketId,
          boardId: approver.prd.boardId,
        },
      });
      req.io.to(`user:${approver.prd.createdById}`).emit('notification', notification);
      emailNotification(notification);
    }

    const updated = await loadPrd(approver.prd.id);
    req.io.to(`board:${approver.prd.boardId}`).emit('prd-changed', {
      boardId: approver.prd.boardId,
      prdId: approver.prd.id,
    });
    res.json(updated);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

/**
 * Publish. This is where "required" is enforced, and the moment the brief ties
 * notifications and generated tickets to — so a draft can be as incomplete as
 * its author likes without telling anybody anything.
 */
router.post('/:id/publish', authenticate, async (req, res) => {
  try {
    const prd = await loadPrd(req.params.id);
    if (!prd) return res.status(404).json({ error: 'Not found' });
    if (!isOwner(prd, req.user)) {
      return res.status(403).json({ error: 'Only the author of a PRD can publish it' });
    }
    if (prd.status === 'published') {
      return res.status(409).json({ error: 'That PRD is already published' });
    }

    const missing = REQUIRED_TO_PUBLISH.filter(([field]) => !prd[field]).map(([, label]) => label);
    if (missing.length) {
      return res.status(400).json({
        error: `Before publishing, fill in ${missing.join(', ')}.`,
        missing: REQUIRED_TO_PUBLISH.filter(([field]) => !prd[field]).map(([field]) => field),
      });
    }

    if (prd.approvers.length < MIN_APPROVERS) {
      return res.status(400).json({
        error: MIN_APPROVERS === 1
          ? 'Name an approver before publishing this PRD.'
          : `A PRD needs at least ${MIN_APPROVERS} approvers before it can be published.`,
      });
    }

    // §16: publishing is the moment the people with blocks are told. Each gets
    // a real Ticket on the board, because "their To-do on the workspace Kanban
    // board" is a view over tickets assigned to them — a separate kind of task
    // would simply not appear there.
    const needsTasks = prd.adminBlocks.length > 0 || prd.approvers.length > 0;
    const column = needsTasks ? await todoColumnFor(prd.boardId) : null;
    if (needsTasks && !column) {
      return res.status(400).json({ error: 'This board has no columns, so the PRD tasks cannot be raised' });
    }

    const notifications = [];
    const published = await prisma.$transaction(async (tx) => {
      for (const block of prd.adminBlocks) {
        // Idempotent by construction: a block that already has a task keeps it.
        if (block.ticketId) continue;
        const { notification } = await raiseAdminBlockTask(tx, prd, block, req.user, column);
        if (notification) notifications.push(notification);
      }

      // §17: the approvers are told at the same moment, and for the same
      // reason — the PRD only reaches their board when it is published.
      for (const approver of prd.approvers) {
        if (approver.ticketId) continue;
        const { notification } = await raiseApproverTask(tx, prd, approver, req.user, column);
        if (notification) notifications.push(notification);
      }

      return tx.prd.update({
        where: { id: prd.id },
        data: { status: 'published', publishedAt: new Date() },
        include: prdInclude,
      });
    });

    await announceRaised(
      req,
      prd.boardId,
      [...published.adminBlocks.map((b) => b.ticketId), ...published.approvers.map((a) => a.ticketId)],
      notifications
    );
    req.io.to(`board:${prd.boardId}`).emit('prd-changed', { boardId: prd.boardId, prdId: prd.id });
    res.json(published);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

router.delete('/:id', authenticate, async (req, res) => {
  try {
    const prd = await loadPrd(req.params.id);
    if (!prd) return res.status(404).json({ error: 'Not found' });
    if (!isOwner(prd, req.user)) {
      return res.status(403).json({ error: 'Only the author of a PRD can remove it' });
    }
    await prisma.prd.delete({ where: { id: prd.id } });
    req.io.to(`board:${prd.boardId}`).emit('prd-changed', { boardId: prd.boardId, prdId: prd.id });
    res.json({ success: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

module.exports = router;
module.exports.REQUIRED_TO_PUBLISH = REQUIRED_TO_PUBLISH;
module.exports.SECTIONS = SECTIONS;
module.exports.CLASSIFICATIONS = CLASSIFICATIONS;
module.exports.MIN_APPROVERS = MIN_APPROVERS;
