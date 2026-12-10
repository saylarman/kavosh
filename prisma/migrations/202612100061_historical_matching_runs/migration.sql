CREATE TABLE "HistoricalMatchingRun" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "ruleId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "from" DATE NOT NULL,
  "through" DATE NOT NULL,
  "evaluated" INTEGER NOT NULL,
  "matched" INTEGER NOT NULL,
  "inserted" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HistoricalMatchingRun_rule_version_fkey"
    FOREIGN KEY ("organizationId", "ruleId", "version")
    REFERENCES "MatchingRuleVersion"("organizationId", "ruleId", "version")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ("through" - "from" BETWEEN 0 AND 30),
  CHECK (0 <= "inserted" AND "inserted" <= "matched"
         AND "matched" <= "evaluated" AND "evaluated" <= 100)
);
CREATE INDEX "HistoricalMatchingRun_history_idx"
  ON "HistoricalMatchingRun" ("organizationId", "ruleId", "createdAt", "id");
