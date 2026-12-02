CREATE TABLE "AiBudgetPolicy" (
 "organizationId" UUID PRIMARY KEY REFERENCES "Organization"("id") ON DELETE CASCADE,
 "dailyTokens" BIGINT NOT NULL CHECK ("dailyTokens" > 0),
 "monthlyTokens" BIGINT NOT NULL CHECK ("monthlyTokens" >= "dailyTokens")
);
CREATE TABLE "AiUsageReservation" (
 "id" UUID PRIMARY KEY,
 "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
 "executionKey" UUID NOT NULL,
 "state" TEXT NOT NULL DEFAULT 'HELD' CHECK ("state" IN ('HELD','STARTED','UNCERTAIN','SETTLED','RELEASED')),
 "reservedTokens" BIGINT NOT NULL CHECK ("reservedTokens" > 0),
 "inputTokens" BIGINT CHECK ("inputTokens" >= 0),
 "outputTokens" BIGINT CHECK ("outputTokens" >= 0),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL,
 "settledAt" TIMESTAMPTZ(3),
 UNIQUE ("organizationId","executionKey")
);
CREATE INDEX "AiUsageReservation_organizationId_createdAt_idx" ON "AiUsageReservation"("organizationId","createdAt");
