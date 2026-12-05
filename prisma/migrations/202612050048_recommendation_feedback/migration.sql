CREATE TABLE "SourceRecommendationFeedback" (
  "organizationId" UUID NOT NULL,
  "actorId" UUID NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  "anchorSourceId" UUID NOT NULL,
  "suggestedSourceId" UUID NOT NULL,
  "decision" TEXT NOT NULL CHECK ("decision" IN ('ACCEPTED', 'DISMISSED')),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CHECK ("anchorSourceId" <> "suggestedSourceId"),
  CONSTRAINT "RecommendationFeedback_pkey" PRIMARY KEY ("organizationId", "actorId", "anchorSourceId", "suggestedSourceId"),
  CONSTRAINT "RecommendationFeedback_anchor_fkey" FOREIGN KEY ("organizationId", "anchorSourceId")
    REFERENCES "MonitoringSource" ("organizationId", "id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "RecommendationFeedback_candidate_fkey" FOREIGN KEY ("organizationId", "suggestedSourceId")
    REFERENCES "MonitoringSource" ("organizationId", "id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "RecommendationFeedback_candidate_idx"
  ON "SourceRecommendationFeedback" ("organizationId", "suggestedSourceId");
