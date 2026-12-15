CREATE TABLE "TermRecommendation" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "sourceId" UUID NOT NULL,
  "actorId" UUID NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  "fingerprint" CHAR(64) NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('KEYWORD', 'HASHTAG')),
  "value" VARCHAR(64) NOT NULL,
  "analysisVersion" TEXT NOT NULL,
  "evidenceIds" UUID[] NOT NULL CHECK (cardinality("evidenceIds") BETWEEN 2 AND 100),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL CHECK ("expiresAt" > "createdAt"),
  "decision" TEXT CHECK ("decision" IN ('USEFUL', 'DISMISSED')),
  "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" >= 0),
  CONSTRAINT "TermRecommendation_source_fkey" FOREIGN KEY ("organizationId", "sourceId")
    REFERENCES "MonitoringSource" ("organizationId", "id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "TermRecommendation_identity_key" UNIQUE ("organizationId", "sourceId", "actorId", "fingerprint")
);
CREATE INDEX "TermRecommendation_history_idx"
  ON "TermRecommendation" ("organizationId", "sourceId", "actorId", "createdAt", "id");

CREATE TABLE "TermRecommendationEvent" (
  "recommendationId" UUID NOT NULL REFERENCES "TermRecommendation" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "decision" TEXT CHECK ("decision" IN ('USEFUL', 'DISMISSED')),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("recommendationId", "revision")
);
