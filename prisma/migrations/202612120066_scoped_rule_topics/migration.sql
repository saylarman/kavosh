ALTER TABLE "MatchingRule" DROP CONSTRAINT "MatchingRule_topic_visibility_check";
ALTER TABLE "MatchingRuleVersion" ADD COLUMN "topicId" UUID;
UPDATE "MatchingRuleVersion" v SET "topicId" = r."topicId"
FROM "MatchingRule" r
WHERE v."organizationId" = r."organizationId" AND v."ruleId" = r.id;

CREATE FUNCTION enforce_matching_rule_topic_audience() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."topicId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "MatchingTopic" t
    WHERE t.id = NEW."topicId" AND t."organizationId" = NEW."organizationId"
      AND t.visibility = NEW.visibility
      AND (t.visibility <> 'PERSONAL' OR t."ownerId" = NEW."ownerId")
      AND (t.visibility <> 'TEAM' OR t."teamId" = NEW."teamId")
  ) THEN
    RAISE EXCEPTION 'Matching rule and topic audiences differ' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "MatchingRule_topic_audience_check"
BEFORE INSERT OR UPDATE OF "topicId", "organizationId", visibility, "ownerId", "teamId"
ON "MatchingRule" FOR EACH ROW EXECUTE FUNCTION enforce_matching_rule_topic_audience();
