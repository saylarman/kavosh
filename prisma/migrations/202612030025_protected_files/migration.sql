CREATE TABLE "ProtectedFile" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "caseId" UUID NOT NULL,
 "observationId" UUID NOT NULL, "creatorId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
 "filename" VARCHAR(180) NOT NULL, "storageKey" UUID NOT NULL UNIQUE,
 "mime" TEXT NOT NULL, "bytes" INTEGER NOT NULL, "checksum" TEXT NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "detachedAt" TIMESTAMPTZ(3),
 FOREIGN KEY ("organizationId","caseId") REFERENCES "ReviewCase"("organizationId","id"),
 FOREIGN KEY ("organizationId","observationId") REFERENCES "ContentObservation"("organizationId","id"),
 UNIQUE ("organizationId","id")
);
CREATE INDEX "ProtectedFile_organizationId_caseId_idx" ON "ProtectedFile"("organizationId","caseId");
CREATE TABLE "ProtectedFileGrant" (
 "digest" TEXT PRIMARY KEY, "organizationId" UUID NOT NULL, "fileId" UUID NOT NULL,
 "actorId" UUID NOT NULL, "operation" TEXT NOT NULL CHECK ("operation" IN ('preview','download')),
 "expiresAt" TIMESTAMPTZ(3) NOT NULL, "usedAt" TIMESTAMPTZ(3),
 FOREIGN KEY ("organizationId","fileId") REFERENCES "ProtectedFile"("organizationId","id") ON DELETE CASCADE
);
