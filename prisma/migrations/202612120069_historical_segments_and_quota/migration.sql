CREATE UNIQUE INDEX "HistoricalMatchingJob_tenant_id_key"
  ON "HistoricalMatchingJob" ("organizationId", "id");
CREATE INDEX "HistoricalMatchingJob_tenant_status_idx"
  ON "HistoricalMatchingJob" ("organizationId", "status");
ALTER TABLE "HistoricalMatchingJob"
  ADD COLUMN "selectedCount" INTEGER,
  ADD CONSTRAINT "HistoricalMatchingJob_segment_count_check"
    CHECK ("selectedCount" IS NULL OR ("selectedCount" BETWEEN 0 AND 5000
      AND cardinality("observationIds") = 0 AND "processed" <= "selectedCount"));
DO $$
DECLARE legacy_check TEXT;
BEGIN
  SELECT conname INTO STRICT legacy_check FROM pg_constraint
  WHERE conrelid = '"HistoricalMatchingJob"'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%processed%'
    AND pg_get_constraintdef(oid) LIKE '%cardinality%'
    AND conname <> 'HistoricalMatchingJob_segment_count_check';
  EXECUTE format('ALTER TABLE "HistoricalMatchingJob" DROP CONSTRAINT %I', legacy_check);
END $$;
ALTER TABLE "HistoricalMatchingJob" ADD CONSTRAINT "HistoricalMatchingJob_processed_check"
  CHECK ("processed" BETWEEN 0 AND COALESCE("selectedCount", cardinality("observationIds")));
ALTER TABLE "HistoricalMatchingRun" DROP CONSTRAINT "HistoricalMatchingRun_counts_check";
ALTER TABLE "HistoricalMatchingRun" ADD CONSTRAINT "HistoricalMatchingRun_counts_check"
  CHECK (0 <= "inserted" AND "inserted" <= "matched" AND "matched" <= "evaluated"
    AND "evaluated" <= CASE WHEN "jobId" IS NULL THEN 100 ELSE 5000 END);

CREATE TABLE "HistoricalMatchingSegment" (
  "organizationId" UUID NOT NULL,
  "jobId" UUID NOT NULL,
  "offset" INTEGER NOT NULL CHECK ("offset" BETWEEN 0 AND 4999 AND "offset" % 100 = 0),
  "observationIds" UUID[] NOT NULL CHECK (cardinality("observationIds") BETWEEN 1 AND 100),
  "matches" JSONB NOT NULL CHECK (
    jsonb_typeof("matches") = 'array' AND jsonb_array_length("matches") <= 100
  ),
  PRIMARY KEY ("organizationId", "jobId", "offset"),
  CONSTRAINT "HistoricalMatchingSegment_job_fkey"
    FOREIGN KEY ("organizationId", "jobId") REFERENCES "HistoricalMatchingJob" ("organizationId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "HistoricalMatchingAdmission" (
  "organizationId" UUID PRIMARY KEY REFERENCES "Organization" ("id") ON DELETE CASCADE,
  "revision" BIGINT NOT NULL DEFAULT 0,
  "configVersion" INTEGER NOT NULL DEFAULT 0 CHECK ("configVersion" >= 0),
  "activeLimit" INTEGER CHECK ("activeLimit" BETWEEN 1 AND 1000),
  "runningLimit" INTEGER CHECK ("runningLimit" BETWEEN 1 AND 100),
  CHECK (("activeLimit" IS NULL) = ("runningLimit" IS NULL)),
  CHECK ("runningLimit" <= "activeLimit")
);
