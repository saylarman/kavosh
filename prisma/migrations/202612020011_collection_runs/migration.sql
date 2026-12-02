CREATE TABLE "CollectionSchedule" (
 "organizationId" UUID NOT NULL, "sourceId" UUID NOT NULL, "actorId" UUID NOT NULL REFERENCES "User"("id") ON UPDATE CASCADE,
 "intervalMinutes" INTEGER NOT NULL CHECK ("intervalMinutes" BETWEEN 5 AND 10080),
 "enabled" BOOLEAN NOT NULL, "nextAt" TIMESTAMPTZ(3) NOT NULL, "lastAt" TIMESTAMPTZ(3),
 PRIMARY KEY ("organizationId","sourceId"),
 FOREIGN KEY ("organizationId","sourceId") REFERENCES "MonitoringSource"("organizationId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CollectionSchedule_enabled_nextAt_idx" ON "CollectionSchedule"("enabled","nextAt");
CREATE TABLE "CollectionRun" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "sourceId" UUID NOT NULL, "actorId" UUID NOT NULL REFERENCES "User"("id") ON UPDATE CASCADE,
 "key" TEXT NOT NULL, "trigger" TEXT NOT NULL CHECK ("trigger" IN ('MANUAL','SCHEDULED')),
 "status" TEXT NOT NULL DEFAULT 'QUEUED' CHECK ("status" IN ('QUEUED','RUNNING','COMPLETED','FAILED','CANCELLED')),
 "attempts" INTEGER NOT NULL DEFAULT 0, "availableAt" TIMESTAMPTZ(3) NOT NULL,
 "leaseUntil" TIMESTAMPTZ(3), "leaseToken" UUID, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "finishedAt" TIMESTAMPTZ(3), "failureCode" TEXT, "metadata" JSONB,
 FOREIGN KEY ("organizationId","sourceId") REFERENCES "MonitoringSource"("organizationId","id") ON DELETE CASCADE ON UPDATE CASCADE,
 UNIQUE ("organizationId","sourceId","key")
);
CREATE INDEX "CollectionRun_status_availableAt_idx" ON "CollectionRun"("status","availableAt");
CREATE UNIQUE INDEX "CollectionRun_one_inflight_source" ON "CollectionRun"("organizationId","sourceId") WHERE "status" IN ('QUEUED','RUNNING');
