CREATE TABLE "RegistrationProposalSchedule" (
 "organizationId" UUID NOT NULL,
 "sourceId" UUID NOT NULL,
 "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "enabled" BOOLEAN NOT NULL,
 "intervalHours" INTEGER NOT NULL CHECK ("intervalHours" IN (1,6,24)),
 "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision">0),
 "nextAt" TIMESTAMPTZ(3),
 PRIMARY KEY ("organizationId","sourceId","actorId"),
 FOREIGN KEY ("organizationId","sourceId") REFERENCES "MonitoringSource"("organizationId","id") ON DELETE CASCADE,
 CHECK ("enabled" = ("nextAt" IS NOT NULL))
);
CREATE INDEX "RegistrationProposalSchedule_enabled_nextAt_idx" ON "RegistrationProposalSchedule"("enabled","nextAt");
