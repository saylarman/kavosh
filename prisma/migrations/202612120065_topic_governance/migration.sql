ALTER TABLE "MatchingTopic"
  ADD COLUMN "description" VARCHAR(1000) NOT NULL DEFAULT '',
  ADD COLUMN "category" VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 50 CHECK ("priority" BETWEEN 0 AND 100),
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality("tags") <= 12),
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACTIVE' CHECK ("status" IN ('ACTIVE', 'ARCHIVED')),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
  ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'ORGANIZATION',
  ADD COLUMN "ownerId" UUID REFERENCES "User"("id") ON DELETE CASCADE,
  ADD COLUMN "teamId" UUID,
  ADD COLUMN "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD FOREIGN KEY ("organizationId", "teamId") REFERENCES "Team"("organizationId", "id") ON DELETE CASCADE,
  ADD CHECK (
    ("visibility" = 'ORGANIZATION' AND "teamId" IS NULL AND "ownerId" IS NULL) OR
    ("visibility" = 'PERSONAL' AND "teamId" IS NULL AND "ownerId" IS NOT NULL) OR
    ("visibility" = 'TEAM' AND "teamId" IS NOT NULL AND "ownerId" IS NULL)
  );
ALTER TABLE "MatchingTopic" DROP CONSTRAINT "MatchingTopic_organizationId_name_key";
CREATE UNIQUE INDEX "MatchingTopic_org_name" ON "MatchingTopic" ("organizationId", "name") WHERE "visibility" = 'ORGANIZATION';
CREATE UNIQUE INDEX "MatchingTopic_team_name" ON "MatchingTopic" ("organizationId", "teamId", "name") WHERE "visibility" = 'TEAM';
CREATE UNIQUE INDEX "MatchingTopic_personal_name" ON "MatchingTopic" ("organizationId", "ownerId", "name") WHERE "visibility" = 'PERSONAL';
