CREATE TABLE "EvidencePreservationHold" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "fileId" UUID NOT NULL,
  "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "reason" VARCHAR(500) NOT NULL CHECK (btrim("reason") <> ''),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId", "fileId") REFERENCES "ProtectedFile"("organizationId", "id") ON DELETE RESTRICT
);
CREATE INDEX "EvidencePreservationHold_organizationId_fileId_id_idx" ON "EvidencePreservationHold"("organizationId", "fileId", "id");
CREATE TABLE "EvidencePreservationRelease" (
  "holdId" UUID PRIMARY KEY REFERENCES "EvidencePreservationHold"("id") ON DELETE RESTRICT,
  "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "reason" VARCHAR(500) NOT NULL CHECK (btrim("reason") <> ''),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
