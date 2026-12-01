CREATE TABLE "CollectedContent" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "sourceId" UUID NOT NULL,
  "externalId" TEXT NOT NULL,
  "originalUrl" TEXT,
  "publishedAt" TIMESTAMPTZ(3),
  "firstObservedAt" TIMESTAMPTZ(3) NOT NULL,
  UNIQUE ("organizationId", "id"),
  UNIQUE ("organizationId", "sourceId", "externalId"),
  FOREIGN KEY ("organizationId", "sourceId") REFERENCES "MonitoringSource"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "ContentVersion" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "contentId" UUID NOT NULL,
  "digest" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "normalizedText" TEXT NOT NULL,
  FOREIGN KEY ("organizationId", "contentId") REFERENCES "CollectedContent"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE ("organizationId", "contentId", "digest"),
  UNIQUE ("organizationId", "contentId", "id")
);
CREATE TABLE "ContentObservation" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "contentId" UUID NOT NULL,
  "versionId" UUID NOT NULL,
  "observationKey" TEXT NOT NULL,
  "observedAt" TIMESTAMPTZ(3) NOT NULL,
  "views" BIGINT CHECK ("views" >= 0),
  "engagement" BIGINT CHECK ("engagement" >= 0),
  FOREIGN KEY ("organizationId", "contentId", "versionId") REFERENCES "ContentVersion"("organizationId", "contentId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE ("organizationId", "contentId", "observationKey")
);
CREATE INDEX "ContentObservation_organizationId_contentId_observedAt_idx" ON "ContentObservation"("organizationId", "contentId", "observedAt");
