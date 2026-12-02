CREATE TABLE "AiProviderSettings" (
  "organizationId" UUID PRIMARY KEY REFERENCES "Organization"("id") ON DELETE CASCADE,
  "provider" TEXT NOT NULL CHECK ("provider" = 'CLAUDE'),
  "model" VARCHAR(128) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "encryptedCredential" TEXT NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
