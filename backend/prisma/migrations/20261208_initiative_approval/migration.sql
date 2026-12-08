-- Initiative approval: a creator can choose, when creating an initiative, that
-- it must be approved before it goes live.
--
-- Additive only. Every existing initiative is already live and never needed
-- approval, which is exactly what the two defaults say, so nothing existing
-- changes meaning.

ALTER TABLE "Initiative" ADD COLUMN IF NOT EXISTS "requiresApproval" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Initiative" ADD COLUMN IF NOT EXISTS "stage" TEXT NOT NULL DEFAULT 'live';
ALTER TABLE "Initiative" ADD COLUMN IF NOT EXISTS "wentLiveAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Initiative_stage_idx" ON "Initiative"("stage");

-- The people the creator asked to approve a draft. Majority approval, not
-- unanimity, is what lets the creator take it live; that rule is enforced in
-- the route, since it is a property of the whole set rather than of one row.
CREATE TABLE "InitiativeApprover" (
  "id" TEXT NOT NULL,
  "initiativeId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InitiativeApprover_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InitiativeApprover_initiativeId_userId_key" ON "InitiativeApprover"("initiativeId", "userId");
CREATE INDEX "InitiativeApprover_userId_idx" ON "InitiativeApprover"("userId");

ALTER TABLE "InitiativeApprover" ADD CONSTRAINT "InitiativeApprover_initiativeId_fkey"
  FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InitiativeApprover" ADD CONSTRAINT "InitiativeApprover_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The activity log: every comment, approval and change, in order.
--
-- Kept after the initiative goes live, which is the point of it. The actor is
-- SET NULL rather than CASCADE so that removing a user's account does not
-- quietly rewrite the record of who approved what.
CREATE TABLE "InitiativeActivity" (
  "id" TEXT NOT NULL,
  "initiativeId" TEXT NOT NULL,
  "actorId" TEXT,
  "type" TEXT NOT NULL,
  "body" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InitiativeActivity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InitiativeActivity_initiativeId_createdAt_idx" ON "InitiativeActivity"("initiativeId", "createdAt");

ALTER TABLE "InitiativeActivity" ADD CONSTRAINT "InitiativeActivity_initiativeId_fkey"
  FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InitiativeActivity" ADD CONSTRAINT "InitiativeActivity_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- So a notification about an initiative can open that initiative. No foreign
-- key: a notification about an initiative that was later removed should still
-- be readable, it just opens the board.
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "initiativeId" TEXT;
