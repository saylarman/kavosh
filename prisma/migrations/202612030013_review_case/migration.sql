CREATE TABLE "ReviewCase" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "observationId" UUID,
  "title" VARCHAR(180) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'NEW' CHECK ("status" IN ('NEW','TRIAGED','IN_REVIEW','NEEDS_INFORMATION','COMPLETED','CLOSED','ARCHIVED')),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId","observationId") REFERENCES "ContentObservation"("organizationId","id") ON DELETE CASCADE,
  CONSTRAINT "ReviewCase_observation_owner_key" UNIQUE ("organizationId","ownerId","observationId")
);
CREATE INDEX "ReviewCase_organizationId_ownerId_createdAt_idx" ON "ReviewCase"("organizationId","ownerId","createdAt");
