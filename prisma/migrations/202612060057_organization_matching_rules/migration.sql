ALTER TABLE "MatchingRule"
  ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'PERSONAL',
  ADD COLUMN "sourceId" UUID,
  ADD CONSTRAINT "MatchingRule_visibility_source_check" CHECK (
    ("visibility" = 'PERSONAL' AND "sourceId" IS NULL)
    OR ("visibility" = 'ORGANIZATION' AND "sourceId" IS NOT NULL)
  ),
  ADD CONSTRAINT "MatchingRule_source_fkey" FOREIGN KEY ("organizationId", "sourceId")
    REFERENCES "MonitoringSource"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "MatchingRule_visibility_source_idx"
  ON "MatchingRule" ("organizationId", "visibility", "sourceId", "active");
