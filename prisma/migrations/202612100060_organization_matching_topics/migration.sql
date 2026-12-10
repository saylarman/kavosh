CREATE TABLE "MatchingTopic" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "name" VARCHAR(100) NOT NULL CHECK (char_length(btrim("name")) > 0),
  UNIQUE ("organizationId", "id"),
  UNIQUE ("organizationId", "name")
);

ALTER TABLE "MatchingRule"
  ADD COLUMN "topicId" UUID,
  ADD CONSTRAINT "MatchingRule_topic_visibility_check"
    CHECK ("topicId" IS NULL OR "visibility" = 'ORGANIZATION'),
  ADD CONSTRAINT "MatchingRule_topic_fkey" FOREIGN KEY ("organizationId", "topicId")
    REFERENCES "MatchingTopic"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

CREATE INDEX "MatchingRule_topic_idx" ON "MatchingRule" ("organizationId", "topicId");
