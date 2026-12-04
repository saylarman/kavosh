ALTER TABLE "SocialConnection" ADD COLUMN "credentialExpiresAt" TIMESTAMPTZ(3);
CREATE TABLE "InstagramOAuthAttempt" (
  "digest" TEXT PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sessionId" UUID NOT NULL REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "InstagramOAuthAttempt_sessionId_expiresAt_idx" ON "InstagramOAuthAttempt"("sessionId", "expiresAt");
