CREATE TABLE "NotificationPreferenceRevision" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "caseAssigned" BOOLEAN NOT NULL DEFAULT TRUE,
  "reviewDecision" BOOLEAN NOT NULL DEFAULT TRUE,
  "workloadReportCompleted" BOOLEAN NOT NULL DEFAULT TRUE,
  "instagramCredentialExpiry" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationPreferenceRevision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationPreferenceRevision_version_check" CHECK ("version" > 0),
  CONSTRAINT "NotificationPreferenceRevision_membership_fk" FOREIGN KEY ("organizationId", "userId")
    REFERENCES "Membership" ("organizationId", "userId") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "NotificationPreferenceRevision_member_version_key"
  ON "NotificationPreferenceRevision" ("organizationId", "userId", "version");
