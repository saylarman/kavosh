CREATE TABLE "EvidenceDeletion" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "fileId" UUID NOT NULL UNIQUE,
  "detachedAt" TIMESTAMPTZ(3) NOT NULL,
  "policyVersion" INTEGER NOT NULL CHECK ("policyVersion" > 0),
  "eligibleAt" TIMESTAMPTZ(3) NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "state" TEXT NOT NULL CHECK ("state" IN ('DELETING','DELETED','FAILED','MISSING','RECONCILIATION_REQUIRED')),
  "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
  "leaseId" UUID,
  "leaseUntil" TIMESTAMPTZ(3),
  "failure" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMPTZ(3),
  UNIQUE ("organizationId", "fileId"),
  FOREIGN KEY ("organizationId", "fileId") REFERENCES "ProtectedFile"("organizationId", "id") ON DELETE RESTRICT
);
