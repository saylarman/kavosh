ALTER TABLE "HistoricalMatchingJob"
  DROP CONSTRAINT "HistoricalMatchingJob_status_check",
  DROP CONSTRAINT "HistoricalMatchingJob_check2",
  ADD COLUMN "retryOfId" UUID,
  ADD CONSTRAINT "HistoricalMatchingJob_retryOfId_fkey" FOREIGN KEY ("retryOfId")
    REFERENCES "HistoricalMatchingJob"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "HistoricalMatchingJob_status_check"
    CHECK ("status" IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
  ADD CONSTRAINT "HistoricalMatchingJob_terminal_check"
    CHECK (("status" IN ('SUCCEEDED', 'FAILED', 'CANCELLED')) = ("finishedAt" IS NOT NULL));
