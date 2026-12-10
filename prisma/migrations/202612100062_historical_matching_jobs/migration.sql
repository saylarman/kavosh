CREATE TABLE "HistoricalMatchingJob" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "ruleId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "sourceId" UUID NOT NULL,
  "from" DATE NOT NULL,
  "through" DATE NOT NULL,
  "key" UUID NOT NULL,
  "correlationId" UUID NOT NULL,
  "observationIds" UUID[] NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" TIMESTAMPTZ(3),
  "leaseToken" UUID,
  "evaluated" INTEGER,
  "matched" INTEGER,
  "inserted" INTEGER,
  "failureCode" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ(3),
  CONSTRAINT "HistoricalMatchingJob_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HistoricalMatchingJob_version_fkey" FOREIGN KEY ("organizationId", "ruleId", "version") REFERENCES "MatchingRuleVersion"("organizationId", "ruleId", "version") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HistoricalMatchingJob_source_fkey" FOREIGN KEY ("organizationId", "sourceId") REFERENCES "MonitoringSource"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ("through" - "from" BETWEEN 0 AND 89),
  CHECK (cardinality("observationIds") <= 250),
  CHECK ("status" IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED')),
  CHECK ("attempts" BETWEEN 0 AND 4),
  CHECK (("status" = 'RUNNING') = ("leaseUntil" IS NOT NULL AND "leaseToken" IS NOT NULL)),
  CHECK (("status" IN ('SUCCEEDED', 'FAILED')) = ("finishedAt" IS NOT NULL)),
  CHECK (
    ("status" = 'SUCCEEDED'
      AND "evaluated" IS NOT NULL AND "matched" IS NOT NULL AND "inserted" IS NOT NULL
      AND "evaluated" >= "matched" AND "matched" >= "inserted" AND "inserted" >= 0)
    OR ("status" <> 'SUCCEEDED' AND "evaluated" IS NULL AND "matched" IS NULL AND "inserted" IS NULL)
  )
);
CREATE UNIQUE INDEX "HistoricalMatchingJob_request_key" ON "HistoricalMatchingJob" ("organizationId", "actorId", "key");
CREATE INDEX "HistoricalMatchingJob_dispatch_idx" ON "HistoricalMatchingJob" ("status", "availableAt", "leaseUntil");
CREATE INDEX "HistoricalMatchingJob_history_idx" ON "HistoricalMatchingJob" ("organizationId", "actorId", "ruleId", "createdAt", "id");

ALTER TABLE "HistoricalMatchingRun"
  DROP CONSTRAINT "HistoricalMatchingRun_check",
  DROP CONSTRAINT "HistoricalMatchingRun_check1",
  ADD COLUMN "jobId" UUID,
  ADD CONSTRAINT "HistoricalMatchingRun_job_fkey" FOREIGN KEY ("jobId")
    REFERENCES "HistoricalMatchingJob"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "HistoricalMatchingRun_window_check"
    CHECK ("through" - "from" BETWEEN 0 AND CASE WHEN "jobId" IS NULL THEN 30 ELSE 89 END),
  ADD CONSTRAINT "HistoricalMatchingRun_counts_check"
    CHECK (0 <= "inserted" AND "inserted" <= "matched" AND "matched" <= "evaluated"
           AND "evaluated" <= CASE WHEN "jobId" IS NULL THEN 100 ELSE 250 END);
CREATE UNIQUE INDEX "HistoricalMatchingRun_job_key" ON "HistoricalMatchingRun" ("jobId");
