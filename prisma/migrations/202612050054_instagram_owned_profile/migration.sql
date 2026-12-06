ALTER TABLE "TelegramMediaCollection"
  ADD COLUMN "profileFingerprint" TEXT,
  ADD COLUMN "capturedAt" TIMESTAMPTZ(3),
  DROP CONSTRAINT "TelegramMediaCollection_provenance_check";
ALTER TABLE "TelegramMediaCollection"
  ADD CONSTRAINT "TelegramMediaCollection_provenance_check" CHECK (
    ("provider" = 'TELEGRAM' AND "kind" = 'FILE' AND "mime" IS NOT NULL AND "parentReference" IS NULL AND "position" IS NULL
      AND "profileFingerprint" IS NULL AND "capturedAt" IS NULL
      AND (("observationId" IS NOT NULL AND "sourceId" IS NULL AND "webhookSecretDigest" IS NOT NULL)
        OR ("sourceId" IS NOT NULL AND "observationId" IS NULL AND "webhookSecretDigest" IS NULL)))
    OR ("provider" = 'INSTAGRAM' AND "webhookSecretDigest" IS NULL AND "reference" ~ '^[0-9]{1,32}$' AND (
      ("kind" = 'PROFILE' AND "sourceId" IS NOT NULL AND "observationId" IS NULL AND "mime" IS NOT NULL AND "mime" = 'image/jpeg'
        AND "parentReference" IS NULL AND "position" IS NULL
        AND "providerUniqueId" ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        AND "profileFingerprint" IS NOT NULL AND "profileFingerprint" ~ '^[0-9a-f]{64}$')
      OR ("observationId" IS NOT NULL AND "sourceId" IS NULL AND "reference" = "providerUniqueId"
        AND "profileFingerprint" IS NULL AND "capturedAt" IS NULL AND (
          ("kind" = 'CAROUSEL' AND "mime" IS NULL AND "fileId" IS NULL AND "parentReference" IS NULL AND "position" IS NULL)
          OR ("kind" = 'FILE' AND "mime" IS NOT NULL AND "mime" IN ('image/jpeg', 'video/mp4') AND
            (("parentReference" IS NULL AND "position" IS NULL)
             OR ("parentReference" IS NOT NULL AND "parentReference" ~ '^[0-9]{1,32}$'
              AND "parentReference" <> "reference" AND "position" IS NOT NULL AND "position" BETWEEN 1 AND 20)))))))
  );
