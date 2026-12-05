ALTER TABLE "ProtectedFile"
  ALTER COLUMN "observationId" DROP NOT NULL,
  ADD COLUMN "sourceId" UUID,
  ADD CONSTRAINT "ProtectedFile_organizationId_sourceId_fkey"
    FOREIGN KEY ("organizationId", "sourceId") REFERENCES "MonitoringSource" ("organizationId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  ADD CONSTRAINT "ProtectedFile_provenance_check" CHECK (
    ("observationId" IS NOT NULL AND "sourceId" IS NULL)
    OR ("sourceId" IS NOT NULL AND "observationId" IS NULL AND "caseId" IS NULL)
  );
CREATE INDEX "ProtectedFile_organizationId_sourceId_createdAt_idx" ON "ProtectedFile" ("organizationId", "sourceId", "createdAt");

ALTER TABLE "TelegramMediaCollection"
  ALTER COLUMN "observationId" DROP NOT NULL,
  ALTER COLUMN "webhookSecretDigest" DROP NOT NULL,
  ADD COLUMN "sourceId" UUID,
  ADD CONSTRAINT "TelegramMediaCollection_organizationId_sourceId_fkey"
    FOREIGN KEY ("organizationId", "sourceId") REFERENCES "MonitoringSource" ("organizationId", "id") ON DELETE CASCADE ON UPDATE NO ACTION,
  ADD CONSTRAINT "TelegramMediaCollection_provenance_check" CHECK (
    ("observationId" IS NOT NULL AND "sourceId" IS NULL AND "webhookSecretDigest" IS NOT NULL)
    OR ("sourceId" IS NOT NULL AND "observationId" IS NULL AND "webhookSecretDigest" IS NULL)
  );
CREATE UNIQUE INDEX "TelegramMediaCollection_source_provider_key" ON "TelegramMediaCollection" ("organizationId", "sourceId", "providerUniqueId");
