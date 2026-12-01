CREATE TABLE "Organization" (
  "id" UUID PRIMARY KEY,
  "slug" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "User" (
  "id" UUID PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE CHECK ("email" = lower(btrim("email"))),
  "passwordHash" TEXT,
  "verifiedAt" TIMESTAMPTZ(3),
  "disabledAt" TIMESTAMPTZ(3),
  "platformAdmin" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Team" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  UNIQUE ("organizationId", "id"),
  UNIQUE ("organizationId", "name")
);

CREATE TABLE "Role" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  UNIQUE ("organizationId", "id"),
  UNIQUE ("organizationId", "name")
);

CREATE TABLE "Membership" (
  "organizationId" UUID NOT NULL REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "roleId" UUID NOT NULL,
  PRIMARY KEY ("organizationId", "userId"),
  FOREIGN KEY ("organizationId", "roleId") REFERENCES "Role" ("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "Membership_userId_idx" ON "Membership" ("userId");

CREATE TABLE "TeamMembership" (
  "organizationId" UUID NOT NULL,
  "teamId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "roleId" UUID NOT NULL,
  PRIMARY KEY ("organizationId", "teamId", "userId"),
  FOREIGN KEY ("organizationId", "teamId") REFERENCES "Team" ("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("organizationId", "userId") REFERENCES "Membership" ("organizationId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("organizationId", "roleId") REFERENCES "Role" ("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "TeamMembership_organizationId_userId_idx" ON "TeamMembership" ("organizationId", "userId");

CREATE TABLE "Permission" ("key" TEXT PRIMARY KEY);

CREATE TABLE "RolePermission" (
  "organizationId" UUID NOT NULL,
  "roleId" UUID NOT NULL,
  "permissionKey" TEXT NOT NULL REFERENCES "Permission" ("key") ON DELETE RESTRICT ON UPDATE CASCADE,
  PRIMARY KEY ("organizationId", "roleId", "permissionKey"),
  FOREIGN KEY ("organizationId", "roleId") REFERENCES "Role" ("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "Invitation" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "roleId" UUID NOT NULL,
  "email" TEXT NOT NULL CHECK ("email" = lower(btrim("email"))),
  "tokenDigest" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "acceptedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  FOREIGN KEY ("organizationId", "roleId") REFERENCES "Role" ("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "Invitation_organizationId_email_idx" ON "Invitation" ("organizationId", "email");

CREATE TABLE "Session" (
  "id" UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "tokenDigest" TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  CHECK ("expiresAt" > "createdAt")
);
CREATE INDEX "Session_userId_revokedAt_idx" ON "Session" ("userId", "revokedAt");

CREATE TABLE "AuditEvent" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID REFERENCES "Organization" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "actorId" UUID REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "objectType" TEXT NOT NULL,
  "objectId" TEXT,
  "correlationId" UUID NOT NULL,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AuditEvent_organizationId_occurredAt_idx" ON "AuditEvent" ("organizationId", "occurredAt");

CREATE TABLE "LoginRateBucket" (
  "key" TEXT PRIMARY KEY,
  "windowEnd" TIMESTAMPTZ(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 1 CHECK ("attempts" > 0)
);
CREATE INDEX "LoginRateBucket_windowEnd_idx" ON "LoginRateBucket" ("windowEnd");
