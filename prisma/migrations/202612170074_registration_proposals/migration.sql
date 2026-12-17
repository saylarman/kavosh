CREATE TABLE "RegistrationProposal" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "sourceId" UUID NOT NULL,
  "observationId" UUID NOT NULL,
  "registeredId" UUID,
  "canonicalUrl" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" >= 0),
  "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','DISMISSED','ACCEPTED')),
  "history" JSONB NOT NULL CHECK (jsonb_typeof("history") = 'array'),
  CHECK (("status" = 'ACCEPTED') = ("registeredId" IS NOT NULL)),
  FOREIGN KEY ("organizationId","observationId") REFERENCES "ContentObservation"("organizationId","id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "RegistrationProposal_candidate" ON "RegistrationProposal"("organizationId","actorId","sourceId","canonicalUrl");
