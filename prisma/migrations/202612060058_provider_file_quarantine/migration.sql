ALTER TABLE "ProtectedFile"
  ADD COLUMN "quarantinedAt" TIMESTAMPTZ(3),
  ADD COLUMN "quarantineVersion" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "ProtectedFile_quarantine_version_check" CHECK (
    "quarantineVersion" >= 0
    AND ("quarantinedAt" IS NOT NULL) = ("quarantineVersion" % 2 = 1)
  );

CREATE TABLE "ProtectedFileQuarantineEvent" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "fileId" UUID NOT NULL,
  "actorId" UUID,
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "state" TEXT NOT NULL CHECK ("state" IN ('QUARANTINED', 'RELEASED')),
  "reason" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProtectedFileQuarantineEvent_file_fkey"
    FOREIGN KEY ("organizationId", "fileId") REFERENCES "ProtectedFile" ("organizationId", "id") ON DELETE RESTRICT,
  CONSTRAINT "ProtectedFileQuarantineEvent_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE SET NULL
);
CREATE UNIQUE INDEX "ProtectedFileQuarantineEvent_file_version_key"
  ON "ProtectedFileQuarantineEvent" ("organizationId", "fileId", "version");
