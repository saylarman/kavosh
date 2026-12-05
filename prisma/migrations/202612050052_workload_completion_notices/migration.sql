CREATE UNIQUE INDEX "WorkloadExecution_organizationId_id_key"
  ON "WorkloadExecution" ("organizationId", "id");

ALTER TABLE "Notification"
  DROP CONSTRAINT "Notification_target_check",
  ADD COLUMN "workloadExecutionId" UUID,
  ADD CONSTRAINT "Notification_workload_execution_fk"
    FOREIGN KEY ("organizationId", "workloadExecutionId")
    REFERENCES "WorkloadExecution" ("organizationId", "id") ON DELETE CASCADE ON UPDATE NO ACTION,
  ADD CONSTRAINT "Notification_target_check" CHECK (
    ("caseId" IS NOT NULL AND "connectionId" IS NULL AND "workloadExecutionId" IS NULL
      AND "kind" IN ('CASE_ASSIGNED', 'REVIEW_DECISION'))
    OR
    ("caseId" IS NULL AND "connectionId" IS NOT NULL AND "workloadExecutionId" IS NULL
      AND "kind" = 'INSTAGRAM_CREDENTIAL_EXPIRY')
    OR
    ("caseId" IS NULL AND "connectionId" IS NULL AND "workloadExecutionId" IS NOT NULL
      AND "kind" = 'WORKLOAD_REPORT_COMPLETED')
  );
