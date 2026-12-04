CREATE TABLE "AutomaticAnalysisPolicy" (
  "organizationId" UUID PRIMARY KEY REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "matchedOnly" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0)
);
ALTER TABLE "AnalysisRun" ADD COLUMN "automaticPolicyVersion" INTEGER CHECK ("automaticPolicyVersion" > 0);
