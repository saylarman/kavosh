ALTER TABLE "ContentObservation" ADD CONSTRAINT "ContentObservation_organizationId_id_key" UNIQUE ("organizationId","id");
CREATE TABLE "MonitoringOutbox" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "observationId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMPTZ(3),
  "failedAt" TIMESTAMPTZ(3),
  FOREIGN KEY ("organizationId","observationId") REFERENCES "ContentObservation"("organizationId","id") ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE ("organizationId","observationId")
);
CREATE INDEX "MonitoringOutbox_completedAt_failedAt_createdAt_idx" ON "MonitoringOutbox"("completedAt","failedAt","createdAt");
CREATE TABLE "ObservationMatch" (
  "organizationId" UUID NOT NULL,
  "observationId" UUID NOT NULL,
  "ruleId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "spans" JSONB NOT NULL,
  PRIMARY KEY ("organizationId","observationId","ruleId","version"),
  FOREIGN KEY ("organizationId","observationId") REFERENCES "ContentObservation"("organizationId","id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("organizationId","ruleId","version") REFERENCES "MatchingRuleVersion"("organizationId","ruleId","version") ON DELETE CASCADE ON UPDATE CASCADE
);
