ALTER TABLE "WorkloadExport" ADD COLUMN "format" TEXT NOT NULL DEFAULT 'xlsx' CHECK ("format" IN ('xlsx', 'pdf'));
CREATE TABLE "WorkloadExecution" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "requestKey" UUID NOT NULL,
  "correlationId" TEXT NOT NULL,
  "scope" TEXT NOT NULL CHECK ("scope" IN ('mine', 'team', 'all')),
  "days" INTEGER NOT NULL CHECK ("days" IN (7, 30, 90)),
  "locale" TEXT NOT NULL CHECK ("locale" IN ('fa', 'en')),
  "format" TEXT NOT NULL DEFAULT 'xlsx' CHECK ("format" IN ('xlsx', 'pdf')),
  "status" TEXT NOT NULL DEFAULT 'QUEUED' CHECK ("status" IN ('QUEUED','RUNNING','COMPLETED','FAILED','CANCELLED')),
  "generation" INTEGER NOT NULL DEFAULT 0,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "leaseId" UUID,
  "leaseUntil" TIMESTAMPTZ(3),
  "failureCode" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ(3),
  "exportId" UUID UNIQUE REFERENCES "WorkloadExport"("id") ON DELETE SET NULL,
  UNIQUE ("organizationId", "ownerId", "requestKey"),
  CHECK (("status" = 'RUNNING') = ("leaseId" IS NOT NULL AND "leaseUntil" IS NOT NULL))
);
CREATE INDEX "WorkloadExecution_status_leaseUntil_createdAt_idx" ON "WorkloadExecution"("status", "leaseUntil", "createdAt");
CREATE INDEX "WorkloadExecution_organizationId_ownerId_createdAt_idx" ON "WorkloadExecution"("organizationId", "ownerId", "createdAt");
