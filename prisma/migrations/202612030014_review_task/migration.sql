ALTER TABLE "ReviewCase" ADD CONSTRAINT "ReviewCase_organizationId_id_key" UNIQUE ("organizationId","id");
CREATE TABLE "ReviewTask" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "caseId" UUID NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueAt" TIMESTAMPTZ(3),
  "completedAt" TIMESTAMPTZ(3),
  FOREIGN KEY ("organizationId","caseId") REFERENCES "ReviewCase"("organizationId","id") ON DELETE CASCADE
);
CREATE INDEX "ReviewTask_organizationId_caseId_createdAt_idx" ON "ReviewTask"("organizationId","caseId","createdAt");
