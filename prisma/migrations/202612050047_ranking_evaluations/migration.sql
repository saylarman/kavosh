CREATE TABLE "RankingEvaluation" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "calculatedAt" TIMESTAMPTZ(3) NOT NULL,
  "sourceIds" UUID[] NOT NULL,
  "result" JSONB NOT NULL
);
CREATE INDEX "RankingEvaluation_organizationId_actorId_calculatedAt_id_idx"
  ON "RankingEvaluation"("organizationId", "actorId", "calculatedAt", "id");
