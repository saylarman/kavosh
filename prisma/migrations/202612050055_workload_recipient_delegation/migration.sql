CREATE TABLE "WorkloadRecipientGrant" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "scheduleId" UUID NOT NULL,
  "ownerId" UUID NOT NULL,
  "recipientId" UUID NOT NULL,
  "scheduleVersion" INTEGER NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "state" TEXT NOT NULL DEFAULT 'OFFERED',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "acceptedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  CONSTRAINT "WorkloadRecipientGrant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkloadRecipientGrant_no_self_check" CHECK ("ownerId" <> "recipientId"),
  CONSTRAINT "WorkloadRecipientGrant_state_check" CHECK (
    ("state" = 'OFFERED' AND "acceptedAt" IS NULL AND "revokedAt" IS NULL) OR
    ("state" = 'ACCEPTED' AND "acceptedAt" IS NOT NULL AND "revokedAt" IS NULL) OR
    ("state" = 'REVOKED' AND "revokedAt" IS NOT NULL)
  ),
  CONSTRAINT "WorkloadRecipientGrant_schedule_fk" FOREIGN KEY ("organizationId", "ownerId", "scheduleId")
    REFERENCES "WorkloadSchedule" ("organizationId", "ownerId", "id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "WorkloadRecipientGrant_owner_fk" FOREIGN KEY ("ownerId")
    REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "WorkloadRecipientGrant_recipient_fk" FOREIGN KEY ("recipientId")
    REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "WorkloadRecipientGrant_execution_target_key"
  ON "WorkloadRecipientGrant" ("organizationId", "recipientId", "id");
CREATE UNIQUE INDEX "WorkloadRecipientGrant_active_offer_key"
  ON "WorkloadRecipientGrant" ("scheduleId", "scheduleVersion", "recipientId")
  WHERE "state" IN ('OFFERED', 'ACCEPTED');
CREATE INDEX "WorkloadRecipientGrant_recipient_idx"
  ON "WorkloadRecipientGrant" ("organizationId", "recipientId", "createdAt");
CREATE INDEX "WorkloadRecipientGrant_schedule_idx"
  ON "WorkloadRecipientGrant" ("organizationId", "ownerId", "scheduleId", "state");

ALTER TABLE "WorkloadExecution"
  ADD COLUMN "recipientGrantId" UUID,
  ADD COLUMN "recipientGrantVersion" INTEGER,
  ADD CONSTRAINT "WorkloadExecution_recipient_grant_fk"
    FOREIGN KEY ("organizationId", "ownerId", "recipientGrantId")
    REFERENCES "WorkloadRecipientGrant" ("organizationId", "recipientId", "id")
    ON DELETE RESTRICT ON UPDATE NO ACTION,
  DROP CONSTRAINT "WorkloadExecution_check1",
  ADD CONSTRAINT "WorkloadExecution_recipient_grant_check" CHECK (
    ("recipientGrantId" IS NULL AND "recipientGrantVersion" IS NULL
      AND ("scheduleId" IS NULL) = ("scheduledFor" IS NULL)) OR
    ("recipientGrantId" IS NOT NULL AND "recipientGrantVersion" IS NOT NULL
      AND "recipientGrantVersion" > 0
      AND "scheduleId" IS NULL AND "scheduledFor" IS NOT NULL)
  );
CREATE UNIQUE INDEX "WorkloadExecution_recipient_slot_key"
  ON "WorkloadExecution" ("recipientGrantId", "scheduledFor");
