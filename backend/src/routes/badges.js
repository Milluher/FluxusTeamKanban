const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticate } = require('../middleware/auth');
const { canViewBoard } = require('../lib/boardAccess');

const router = express.Router();
const prisma = new PrismaClient();

/**
 * Badges for one board's features, for the person asking.
 *
 * Two kinds, on purpose:
 *   - a count where there is work the person owes. Initiatives: drafts on this
 *     board waiting for their approval. The count only falls when they act, not
 *     when they look. (The Backlog count is worked out in the browser from the
 *     tickets the board page already has.)
 *   - a dot where something changed since they last opened the feature and
 *     nothing is owed: a newly live initiative, a new or edited dictionary term
 *     or persona, a sprint that started or ended. Opening the feature clears it.
 *
 * Changes a person made themselves do not light their own dots.
 */
const FEATURES = ['initiatives', 'dictionary', 'personas', 'sprints'];

router.get('/:boardId/badges', authenticate, async (req, res) => {
  try {
    const { boardId } = req.params;
    if (!(await canViewBoard(req, boardId))) {
      return res.status(403).json({ error: 'You do not have access to that board' });
    }
    const me = req.user.id;

    // First read for this person on this board: start the clock now, so no dot
    // is lit for things that happened before badges existed for them.
    await prisma.boardFeatureSeen.createMany({
      data: FEATURES.map((feature) => ({ userId: me, boardId, feature })),
      skipDuplicates: true,
    });
    const rows = await prisma.boardFeatureSeen.findMany({ where: { userId: me, boardId } });
    const seen = Object.fromEntries(rows.map((r) => [r.feature, r.seenAt]));

    const [awaiting, newInitiative, newTerm, newPersona, sprintChange] = await Promise.all([
      prisma.initiative.count({
        where: { boardId, stage: 'draft', approvers: { some: { userId: me, status: 'pending' } } },
      }),
      prisma.initiative.findFirst({
        where: { boardId, stage: 'live', createdById: { not: me }, wentLiveAt: { gt: seen.initiatives } },
        select: { id: true },
      }),
      prisma.dictionaryTerm.findFirst({
        where: { boardId, createdById: { not: me }, updatedAt: { gt: seen.dictionary } },
        select: { id: true },
      }),
      prisma.persona.findFirst({
        where: { boardId, createdById: { not: me }, updatedAt: { gt: seen.personas } },
        select: { id: true },
      }),
      prisma.sprint.findFirst({
        where: { boardId, status: { in: ['active', 'completed'] }, statusChangedAt: { gt: seen.sprints } },
        select: { id: true },
      }),
    ]);

    res.json({
      initiativesAwaitingMe: awaiting,
      dots: {
        initiatives: !!newInitiative,
        dictionary: !!newTerm,
        personas: !!newPersona,
        sprints: !!sprintChange,
      },
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

// The person opened a feature: clear its dot.
router.post('/:boardId/seen', authenticate, async (req, res) => {
  try {
    const { boardId } = req.params;
    const feature = req.body.feature;
    if (!FEATURES.includes(feature)) return res.status(400).json({ error: 'Unknown feature' });
    if (!(await canViewBoard(req, boardId))) {
      return res.status(403).json({ error: 'You do not have access to that board' });
    }
    const now = new Date();
    await prisma.boardFeatureSeen.upsert({
      where: { userId_boardId_feature: { userId: req.user.id, boardId, feature } },
      create: { userId: req.user.id, boardId, feature, seenAt: now },
      update: { seenAt: now },
    });
    res.json({ success: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

module.exports = router;
