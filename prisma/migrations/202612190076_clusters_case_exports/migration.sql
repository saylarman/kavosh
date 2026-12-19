ALTER TABLE "WorkloadExecution" ADD COLUMN "caseId" UUID, ADD COLUMN "caseDigest" TEXT,
 ADD CHECK (("caseId" IS NULL) = ("caseDigest" IS NULL)),
 ADD CHECK ("caseId" IS NULL OR ("scheduleId" IS NULL AND "recipientGrantId" IS NULL AND "scope"='mine'));
CREATE TABLE "TopicClusterSnapshot" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "topicId" UUID NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "days" INTEGER NOT NULL CHECK ("days" IN (7,30,90)), "algorithm" TEXT NOT NULL,
 "evidence" UUID[] NOT NULL, "digest" TEXT NOT NULL, "result" JSONB NOT NULL,
 "review" TEXT CHECK ("review" IN ('CONFIRMED','DISMISSED')), "revision" INTEGER NOT NULL DEFAULT 0,
 FOREIGN KEY ("organizationId","topicId") REFERENCES "MatchingTopic"("organizationId","id") ON DELETE CASCADE
);
CREATE INDEX "Cluster_history" ON "TopicClusterSnapshot"("organizationId","actorId","topicId","createdAt");
