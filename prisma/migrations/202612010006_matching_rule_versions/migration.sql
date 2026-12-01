CREATE TABLE "MatchingRule" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "currentVersion" INTEGER NOT NULL DEFAULT 1 CHECK ("currentVersion" >= 1),
  UNIQUE ("organizationId", "id"),
  UNIQUE ("organizationId", "ownerId", "name")
);
CREATE TABLE "MatchingRuleVersion" (
  "organizationId" UUID NOT NULL,
  "ruleId" UUID NOT NULL,
  "version" INTEGER NOT NULL CHECK ("version" >= 1),
  "definition" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("organizationId", "ruleId", "version"),
  FOREIGN KEY ("organizationId", "ruleId") REFERENCES "MatchingRule"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
