CREATE TABLE "AnalysisSnapshot" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "observationId" UUID NOT NULL,
  "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "algorithm" INTEGER NOT NULL,
  "result" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId", "observationId") REFERENCES "ContentObservation"("organizationId", "id") ON DELETE CASCADE,
  CONSTRAINT "AnalysisSnapshot_identity_key" UNIQUE ("organizationId", "observationId", "actorId", "algorithm")
);
