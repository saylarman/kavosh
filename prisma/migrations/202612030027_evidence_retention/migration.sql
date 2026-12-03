CREATE TABLE "EvidenceRetentionPolicy" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
 "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL, "version" INTEGER NOT NULL CHECK ("version" > 0),
 "detachedRetentionDays" INTEGER NOT NULL CHECK ("detachedRetentionDays" BETWEEN 30 AND 3650),
 "effectiveAt" TIMESTAMPTZ(3) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "reason" VARCHAR(500) NOT NULL, UNIQUE ("organizationId","version")
);
CREATE INDEX "EvidenceRetentionPolicy_organizationId_effectiveAt_idx" ON "EvidenceRetentionPolicy"("organizationId","effectiveAt");
