ALTER TABLE "MatchingRule"
  ADD COLUMN "teamId" UUID,
  DROP CONSTRAINT "MatchingRule_visibility_source_check",
  ADD CONSTRAINT "MatchingRule_visibility_source_check" CHECK (
    ("visibility" = 'PERSONAL' AND "sourceId" IS NULL AND "teamId" IS NULL)
    OR ("visibility" = 'ORGANIZATION' AND "sourceId" IS NOT NULL AND "teamId" IS NULL)
    OR ("visibility" = 'TEAM' AND "sourceId" IS NOT NULL AND "teamId" IS NOT NULL)
  ),
  ADD CONSTRAINT "MatchingRule_team_fkey" FOREIGN KEY ("organizationId", "teamId")
    REFERENCES "Team"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "MatchingRule_team_idx" ON "MatchingRule" ("organizationId", "teamId");
