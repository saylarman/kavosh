CREATE TABLE "WorkloadSchedule" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "name" VARCHAR(100) NOT NULL CHECK (char_length(btrim("name")) > 0),
  "scope" TEXT NOT NULL CHECK ("scope" IN ('mine', 'team', 'all')),
  "days" INTEGER NOT NULL CHECK ("days" IN (7, 30, 90)),
  "locale" TEXT NOT NULL CHECK ("locale" IN ('fa', 'en')),
  "format" TEXT NOT NULL CHECK ("format" IN ('xlsx', 'pdf')),
  "timezone" VARCHAR(80) NOT NULL,
  "cadence" TEXT NOT NULL CHECK ("cadence" IN ('daily', 'weekly')),
  "weekday" INTEGER,
  "localTime" VARCHAR(5) NOT NULL CHECK ("localTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  "state" TEXT NOT NULL DEFAULT 'ACTIVE' CHECK ("state" IN ('ACTIVE', 'PAUSED', 'DISABLED')),
  "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
  "nextRunAt" TIMESTAMPTZ(3),
  "lastRunAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  UNIQUE ("organizationId", "ownerId", "id"),
  CHECK (("state" = 'ACTIVE') = ("nextRunAt" IS NOT NULL)),
  CHECK (("cadence" = 'daily' AND "weekday" IS NULL)
    OR ("cadence" = 'weekly' AND "weekday" IS NOT NULL AND "weekday" BETWEEN 0 AND 6))
);
CREATE INDEX "WorkloadSchedule_state_nextRunAt_idx" ON "WorkloadSchedule"("state", "nextRunAt");
CREATE INDEX "WorkloadSchedule_organizationId_ownerId_createdAt_idx" ON "WorkloadSchedule"("organizationId", "ownerId", "createdAt");
ALTER TABLE "WorkloadExecution"
  ADD COLUMN "scheduleId" UUID,
  ADD COLUMN "scheduledFor" TIMESTAMPTZ(3),
  ADD CONSTRAINT "WorkloadExecution_schedule_owner_fkey" FOREIGN KEY ("organizationId", "ownerId", "scheduleId")
    REFERENCES "WorkloadSchedule"("organizationId", "ownerId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT "WorkloadExecution_schedule_slot_key" UNIQUE ("scheduleId", "scheduledFor"),
  ADD CHECK (("scheduleId" IS NULL) = ("scheduledFor" IS NULL));
