-- Badges on a board's features.
--
-- Additive only.
--
-- BoardFeatureSeen records when a person last opened one feature of one board
-- (initiatives, dictionary, personas, sprints). A dot badge means something
-- changed there since then. A person with no row yet has nothing "new": the
-- row is created the first time their badges are read, so turning this on does
-- not light every dot for everyone at once.
CREATE TABLE "BoardFeatureSeen" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "boardId" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BoardFeatureSeen_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BoardFeatureSeen_userId_boardId_feature_key" ON "BoardFeatureSeen"("userId", "boardId", "feature");

ALTER TABLE "BoardFeatureSeen" ADD CONSTRAINT "BoardFeatureSeen_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BoardFeatureSeen" ADD CONSTRAINT "BoardFeatureSeen_boardId_fkey"
  FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- When a sprint last started or ended. Sprints had no timestamp for that, and
-- the Sprints dot is about exactly that moment.
ALTER TABLE "Sprint" ADD COLUMN IF NOT EXISTS "statusChangedAt" TIMESTAMP(3);
