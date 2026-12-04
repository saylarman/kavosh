CREATE TABLE "StorageScan" (
  "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE, "requestKey" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED' CHECK ("status" IN ('QUEUED','RUNNING','COMPLETED','FAILED','CANCELLED')),
  "generation" INTEGER NOT NULL DEFAULT 0, "attempts" INTEGER NOT NULL DEFAULT 0,
  "checkpoint" UUID, "leaseId" UUID, "leaseUntil" TIMESTAMPTZ(3),
  "failureCode" TEXT, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ(3), UNIQUE ("organizationId","id"), UNIQUE ("organizationId","ownerId","requestKey")
);
CREATE INDEX "StorageScan_status_leaseUntil_createdAt_idx" ON "StorageScan"("status","leaseUntil","createdAt");
CREATE TABLE "StorageScanFinding" (
  "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "scanId" UUID NOT NULL, "fileId" UUID NOT NULL,
  "state" TEXT NOT NULL CHECK ("state" IN ('OK','MISSING','INCONSISTENT','DELETED','INTERRUPTED')),
  "observedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId","scanId") REFERENCES "StorageScan"("organizationId","id") ON DELETE CASCADE,
  FOREIGN KEY ("organizationId","fileId") REFERENCES "ProtectedFile"("organizationId","id") ON DELETE CASCADE,
  UNIQUE ("scanId","fileId")
);
CREATE TABLE "StorageScanResolution" (
  "findingId" UUID PRIMARY KEY REFERENCES "StorageScanFinding"("id") ON DELETE CASCADE,
  "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL, "reason" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
