CREATE TABLE "MfaCredential" (
  "userId" UUID PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "encryptedSecret" TEXT NOT NULL,
  "pendingUntil" TIMESTAMPTZ(3),
  "enabledAt" TIMESTAMPTZ(3),
  "lastCounter" BIGINT
);
CREATE TABLE "RecoveryCode" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "digest" TEXT NOT NULL,
  "usedAt" TIMESTAMPTZ(3),
  PRIMARY KEY ("userId", "digest")
);
