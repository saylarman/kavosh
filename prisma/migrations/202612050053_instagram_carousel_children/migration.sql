ALTER TABLE "TelegramMediaCollection"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'FILE',
  ADD COLUMN "parentReference" TEXT,
  ADD COLUMN "position" INTEGER,
  ALTER COLUMN "mime" DROP NOT NULL,
  DROP CONSTRAINT "TelegramMediaCollection_provenance_check";
ALTER TABLE "TelegramMediaCollection"
  ADD CONSTRAINT "TelegramMediaCollection_provenance_check" CHECK (
    ("provider" = 'TELEGRAM' AND "kind" = 'FILE' AND "mime" IS NOT NULL AND "parentReference" IS NULL AND "position" IS NULL
      AND (("observationId" IS NOT NULL AND "sourceId" IS NULL AND "webhookSecretDigest" IS NOT NULL)
        OR ("sourceId" IS NOT NULL AND "observationId" IS NULL AND "webhookSecretDigest" IS NULL)))
    OR ("provider" = 'INSTAGRAM' AND "observationId" IS NOT NULL AND "sourceId" IS NULL AND "webhookSecretDigest" IS NULL
      AND "reference" ~ '^[0-9]{1,32}$' AND "reference" = "providerUniqueId"
      AND (("kind" = 'CAROUSEL' AND "mime" IS NULL AND "fileId" IS NULL AND "parentReference" IS NULL AND "position" IS NULL)
        OR ("kind" = 'FILE' AND "mime" IS NOT NULL AND "mime" IN ('image/jpeg', 'video/mp4') AND
          (("parentReference" IS NULL AND "position" IS NULL)
           OR ("parentReference" IS NOT NULL AND "parentReference" ~ '^[0-9]{1,32}$'
            AND "parentReference" <> "reference" AND "position" IS NOT NULL AND "position" BETWEEN 1 AND 20)))))
  );
