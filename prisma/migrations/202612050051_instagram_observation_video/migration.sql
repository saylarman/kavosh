ALTER TABLE "TelegramMediaCollection"
  DROP CONSTRAINT "TelegramMediaCollection_provenance_check",
  ADD CONSTRAINT "TelegramMediaCollection_provenance_check" CHECK (
    ("provider" = 'TELEGRAM' AND "observationId" IS NOT NULL AND "sourceId" IS NULL AND "webhookSecretDigest" IS NOT NULL)
    OR ("provider" = 'TELEGRAM' AND "sourceId" IS NOT NULL AND "observationId" IS NULL AND "webhookSecretDigest" IS NULL)
    OR ("provider" = 'INSTAGRAM' AND "observationId" IS NOT NULL AND "sourceId" IS NULL AND "webhookSecretDigest" IS NULL
      AND "mime" IN ('image/jpeg', 'video/mp4') AND "reference" ~ '^[0-9]{1,32}$' AND "reference" = "providerUniqueId")
  );
