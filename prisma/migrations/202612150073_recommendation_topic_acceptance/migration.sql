ALTER TABLE "TermRecommendationAcceptance"
  ADD COLUMN "action" TEXT NOT NULL DEFAULT 'REQUIRE_IN_RULE',
  ADD CONSTRAINT "TermAcceptance_action_check"
    CHECK ("action" IN ('REQUIRE_IN_RULE', 'CREATE_TOPIC_RULE'));
