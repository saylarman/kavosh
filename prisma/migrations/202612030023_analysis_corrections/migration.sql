ALTER TABLE "AnalysisRun" ADD CONSTRAINT "AnalysisRun_organizationId_id_key" UNIQUE ("organizationId","id");
CREATE TABLE "AnalysisCorrection" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "runId" UUID NOT NULL,
 "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
 "summary" VARCHAR(2000) NOT NULL, "reason" VARCHAR(1000) NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("organizationId","runId") REFERENCES "AnalysisRun"("organizationId","id") ON DELETE CASCADE
);
CREATE INDEX "AnalysisCorrection_organizationId_runId_createdAt_idx" ON "AnalysisCorrection"("organizationId","runId","createdAt");
