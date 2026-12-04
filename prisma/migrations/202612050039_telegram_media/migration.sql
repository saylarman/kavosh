ALTER TABLE "ProtectedFile" ALTER COLUMN "caseId" DROP NOT NULL;
CREATE TABLE "TelegramMediaCollection" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "observationId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "webhookSecretDigest" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "providerUniqueId" TEXT NOT NULL,
  "mime" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "failure" TEXT,
  "leaseId" UUID,
  "leaseUntil" TIMESTAMPTZ(3),
  "fileId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TelegramMediaCollection_observation_fkey" FOREIGN KEY ("organizationId", "observationId") REFERENCES "ContentObservation" ("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TelegramMediaCollection_file_fkey" FOREIGN KEY ("organizationId", "fileId") REFERENCES "ProtectedFile" ("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TelegramMediaCollection_state_check" CHECK ("state" IN ('PENDING','RUNNING','READY','FAILED'))
);
CREATE UNIQUE INDEX "TelegramMediaCollection_observation_provider_key" ON "TelegramMediaCollection" ("organizationId", "observationId", "providerUniqueId");
CREATE UNIQUE INDEX "TelegramMediaCollection_organizationId_fileId_key" ON "TelegramMediaCollection" ("organizationId", "fileId");
CREATE INDEX "TelegramMediaCollection_state_createdAt_idx" ON "TelegramMediaCollection" ("state", "createdAt");
