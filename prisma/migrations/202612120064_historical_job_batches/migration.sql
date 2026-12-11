ALTER TABLE "HistoricalMatchingJob"
  DROP CONSTRAINT "HistoricalMatchingJob_observationIds_check",
  ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "processed" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "characters" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "staged" JSONB NOT NULL DEFAULT '[]',
  ADD CHECK (cardinality("observationIds") <= 1000),
  ADD CHECK ("processed" BETWEEN 0 AND cardinality("observationIds")),
  ADD CHECK ("characters" BETWEEN 0 AND 2000000),
  ADD CHECK (jsonb_typeof("staged") = 'array');
UPDATE "HistoricalMatchingJob" SET "generation" = "attempts";
ALTER TABLE "HistoricalMatchingRun"
  DROP CONSTRAINT "HistoricalMatchingRun_counts_check",
  ADD CONSTRAINT "HistoricalMatchingRun_counts_check"
    CHECK (0 <= "inserted" AND "inserted" <= "matched" AND "matched" <= "evaluated"
           AND "evaluated" <= CASE WHEN "jobId" IS NULL THEN 100 ELSE 1000 END);
