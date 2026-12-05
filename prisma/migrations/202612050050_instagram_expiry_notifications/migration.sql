ALTER TABLE "SocialConnection"
  ADD COLUMN "credentialExpiryNotifiedAt" TIMESTAMPTZ(3);

CREATE INDEX "SocialConnection_pending_instagram_expiry_idx"
  ON "SocialConnection" ("credentialExpiresAt", "id")
  WHERE "provider" = 'INSTAGRAM' AND "state" = 'CONNECTED'
    AND "credentialExpiryNotifiedAt" IS NULL;

ALTER TABLE "Notification"
  ALTER COLUMN "caseId" DROP NOT NULL,
  DROP CONSTRAINT "Notification_kind_check",
  ADD COLUMN "connectionId" UUID,
  ADD CONSTRAINT "Notification_connection_target_fk"
    FOREIGN KEY ("organizationId", "connectionId")
    REFERENCES "SocialConnection" ("organizationId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  ADD CONSTRAINT "Notification_target_check"
    CHECK (
      ("caseId" IS NOT NULL AND "connectionId" IS NULL AND "kind" IN ('CASE_ASSIGNED', 'REVIEW_DECISION'))
      OR
      ("caseId" IS NULL AND "connectionId" IS NOT NULL AND "kind" = 'INSTAGRAM_CREDENTIAL_EXPIRY')
    );
