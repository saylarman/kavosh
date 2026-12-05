ALTER TABLE "SocialConnection"
  ADD COLUMN "credentialRefreshNextAt" TIMESTAMPTZ(3),
  ADD COLUMN "credentialRefreshFailure" TEXT;
