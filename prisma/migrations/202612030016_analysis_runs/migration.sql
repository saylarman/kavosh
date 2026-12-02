CREATE TABLE "AnalysisRun" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "observationId" UUID NOT NULL,
 "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "status" TEXT NOT NULL DEFAULT 'QUEUED' CHECK ("status" IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED')),
 "attempts" INTEGER NOT NULL DEFAULT 0, "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "leaseUntil" TIMESTAMPTZ(3), "leaseToken" UUID, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "finishedAt" TIMESTAMPTZ(3), "failureCode" TEXT, "result" JSONB,
 FOREIGN KEY ("organizationId","observationId") REFERENCES "ContentObservation"("organizationId","id") ON DELETE CASCADE,
 CONSTRAINT "AnalysisRun_actor_observation_key" UNIQUE ("organizationId","observationId","actorId")
);
CREATE INDEX "AnalysisRun_status_availableAt_idx" ON "AnalysisRun"("status","availableAt");
