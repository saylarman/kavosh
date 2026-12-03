CREATE TABLE "WorkloadExport" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
 "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "scope" TEXT NOT NULL CHECK ("scope" IN ('mine','team','all')),
 "days" INTEGER NOT NULL CHECK ("days" IN (7,30,90)),
 "snapshot" JSONB NOT NULL, "artifact" BYTEA NOT NULL, "checksum" TEXT NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WorkloadExport_organizationId_ownerId_createdAt_idx" ON "WorkloadExport"("organizationId","ownerId","createdAt");
CREATE TABLE "WorkloadExportGrant" (
 "digest" TEXT PRIMARY KEY, "exportId" UUID NOT NULL REFERENCES "WorkloadExport"("id") ON DELETE CASCADE,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL, "usedAt" TIMESTAMPTZ(3)
);
