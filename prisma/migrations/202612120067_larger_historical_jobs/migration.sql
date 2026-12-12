ALTER TABLE "HistoricalMatchingJob"
  DROP CONSTRAINT "HistoricalMatchingJob_observationIds_check",
  ADD CONSTRAINT "HistoricalMatchingJob_observationIds_check"
    CHECK (cardinality("observationIds") <= 2000);

ALTER TABLE "HistoricalMatchingRun"
  DROP CONSTRAINT "HistoricalMatchingRun_counts_check",
  ADD CONSTRAINT "HistoricalMatchingRun_counts_check"
    CHECK (0 <= "inserted" AND "inserted" <= "matched" AND "matched" <= "evaluated"
           AND "evaluated" <= CASE WHEN "jobId" IS NULL THEN 100 ELSE 2000 END);
