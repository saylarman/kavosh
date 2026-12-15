ALTER TABLE "HistoricalMatchingAdmission"
  ADD COLUMN "selectedPerJobLimit" INTEGER,
  ADD COLUMN "selectedActiveLimit" INTEGER,
  ADD CONSTRAINT "historical_selected_job_limit" CHECK ("selectedPerJobLimit" BETWEEN 1 AND 5000),
  ADD CONSTRAINT "historical_selected_active_limit" CHECK ("selectedActiveLimit" BETWEEN 1 AND 5000000),
  ADD CONSTRAINT "historical_selected_limit_order" CHECK (
    "selectedActiveLimit" IS NULL OR COALESCE("selectedPerJobLimit", 5000) <= "selectedActiveLimit"
  );

CREATE INDEX "HistoricalMatchingJob_tenant_admitted_at_idx"
  ON "HistoricalMatchingJob" ("organizationId", "createdAt");
