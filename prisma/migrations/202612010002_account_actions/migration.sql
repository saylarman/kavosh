ALTER TABLE "Invitation"
  ADD COLUMN "issuedById" UUID REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "teamId" UUID,
  ADD CONSTRAINT "Invitation_organizationId_teamId_fkey"
    FOREIGN KEY ("organizationId", "teamId") REFERENCES "Team"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "AccountAction" (
  "id" UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('RESET', 'VERIFY', 'CHANGE_EMAIL')),
  "email" TEXT NOT NULL,
  "tokenDigest" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "consumedAt" TIMESTAMPTZ(3)
);
CREATE INDEX "AccountAction_userId_kind_idx" ON "AccountAction"("userId", "kind");
