CREATE TABLE "RankingPolicyVersion" (
  "version" SERIAL PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "posts" INTEGER NOT NULL CHECK ("posts" BETWEEN 0 AND 20),
  "rules" INTEGER NOT NULL CHECK ("rules" BETWEEN 0 AND 20),
  "recency" INTEGER NOT NULL CHECK ("recency" BETWEEN 0 AND 20),
  "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
  "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("posts" + "rules" + "recency" > 0)
);
CREATE INDEX "RankingPolicyVersion_organizationId_effectiveAt_version_idx"
  ON "RankingPolicyVersion"("organizationId", "effectiveAt", "version");
