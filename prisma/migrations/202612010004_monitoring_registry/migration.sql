CREATE TABLE "SocialConnection" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "teamId" UUID,
  "provider" TEXT NOT NULL CHECK ("provider" IN ('TELEGRAM', 'INSTAGRAM')),
  "externalId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "visibility" TEXT NOT NULL CHECK ("visibility" IN ('PERSONAL', 'TEAM', 'ORGANIZATION')),
  "state" TEXT NOT NULL DEFAULT 'CONNECTED' CHECK ("state" IN ('CONNECTED', 'DISCONNECTED')),
  "encryptedCredential" TEXT,
  "checkedAt" TIMESTAMPTZ(3),
  CONSTRAINT "SocialConnection_organizationId_teamId_fkey" FOREIGN KEY ("organizationId", "teamId") REFERENCES "Team"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK (("visibility" = 'TEAM') = ("teamId" IS NOT NULL)),
  CHECK (("state" = 'CONNECTED') = ("encryptedCredential" IS NOT NULL)),
  UNIQUE ("organizationId", "id"),
  UNIQUE ("organizationId", "provider", "externalId")
);
CREATE INDEX "SocialConnection_organizationId_ownerId_idx" ON "SocialConnection"("organizationId", "ownerId");
CREATE TABLE "MonitoringSource" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "connectionId" UUID NOT NULL,
  "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "provider" TEXT NOT NULL CHECK ("provider" IN ('TELEGRAM', 'INSTAGRAM')),
  "identifier" TEXT NOT NULL,
  "canonicalUrl" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'ACTIVE' CHECK ("state" IN ('ACTIVE','SUSPENDED','ARCHIVED')),
  "accessState" TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK ("accessState" IN ('UNVERIFIED','AUTHORIZED','ACCESS_DENIED')),
  "externalSourceId" TEXT,
  "accessCheckedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MonitoringSource_organizationId_connectionId_fkey" FOREIGN KEY ("organizationId", "connectionId") REFERENCES "SocialConnection"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("organizationId", "id"),
  UNIQUE ("organizationId", "provider", "identifier")
);
CREATE INDEX "MonitoringSource_organizationId_connectionId_idx" ON "MonitoringSource"("organizationId", "connectionId");
