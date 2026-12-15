ALTER TABLE "TermRecommendation"
  ADD CONSTRAINT "TermRecommendation_tenant_key" UNIQUE ("organizationId", "id");

CREATE TABLE "TermRecommendationAcceptance" (
  "recommendationId" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "ruleId" UUID NOT NULL,
  "ruleVersion" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TermAcceptance_tenant_key" UNIQUE ("organizationId", "recommendationId"),
  CONSTRAINT "TermAcceptance_recommendation_fkey" FOREIGN KEY ("organizationId", "recommendationId")
    REFERENCES "TermRecommendation" ("organizationId", "id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "TermAcceptance_version_fkey" FOREIGN KEY ("organizationId", "ruleId", "ruleVersion")
    REFERENCES "MatchingRuleVersion" ("organizationId", "ruleId", "version") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "TermAcceptance_version_idx"
  ON "TermRecommendationAcceptance" ("organizationId", "ruleId", "ruleVersion");
