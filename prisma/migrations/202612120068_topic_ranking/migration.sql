ALTER TABLE "RankingPolicyVersion"
  ADD COLUMN "topicId" UUID,
  ADD CONSTRAINT "RankingPolicyVersion_topic_fkey" FOREIGN KEY ("organizationId", "topicId")
    REFERENCES "MatchingTopic"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "RankingPolicyVersion_topic_idx"
  ON "RankingPolicyVersion"("organizationId","topicId","effectiveAt","version");

ALTER TABLE "RankingEvaluation"
  ADD COLUMN "topicId" UUID,
  ADD COLUMN "observationIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  ADD COLUMN "evidenceHash" VARCHAR(64),
  ADD CONSTRAINT "RankingEvaluation_topic_fkey" FOREIGN KEY ("organizationId", "topicId")
    REFERENCES "MatchingTopic"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "RankingEvaluation_topic_evidence_check" CHECK (
    ("topicId" IS NULL AND "evidenceHash" IS NULL AND cardinality("observationIds") = 0)
    OR ("topicId" IS NOT NULL AND "evidenceHash" IS NOT NULL AND cardinality("observationIds") <= 1000)
  );
CREATE INDEX "RankingEvaluation_topic_idx"
  ON "RankingEvaluation"("organizationId","actorId","topicId","calculatedAt","id");
