CREATE TABLE "Notification" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "caseId" UUID NOT NULL,
 "recipientId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "kind" TEXT NOT NULL CHECK ("kind" IN ('CASE_ASSIGNED','REVIEW_DECISION')),
 "eventKey" TEXT NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "readAt" TIMESTAMPTZ(3), "archivedAt" TIMESTAMPTZ(3),
 FOREIGN KEY ("organizationId","caseId") REFERENCES "ReviewCase"("organizationId","id") ON DELETE CASCADE,
 UNIQUE ("organizationId","recipientId","eventKey")
);
CREATE INDEX "Notification_inbox_idx" ON "Notification"("organizationId","recipientId","archivedAt","createdAt");
