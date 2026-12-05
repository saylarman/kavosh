ALTER TABLE "SocialConnection"
  ADD COLUMN "credentialIssuedAt" TIMESTAMPTZ(3),
  ADD COLUMN "credentialRefreshLeaseUntil" TIMESTAMPTZ(3);
