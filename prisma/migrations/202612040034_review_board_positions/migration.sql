CREATE SEQUENCE "ReviewCase_boardPosition_seq" AS INTEGER;
ALTER TABLE "ReviewCase" ADD COLUMN "boardPosition" INTEGER;
WITH ordered AS (
  SELECT "id", row_number() OVER (ORDER BY "createdAt", "id") AS position
  FROM "ReviewCase"
)
UPDATE "ReviewCase" AS review
SET "boardPosition" = ordered.position
FROM ordered
WHERE review."id" = ordered."id";
SELECT setval('"ReviewCase_boardPosition_seq"', COALESCE(MAX("boardPosition"), 1), COUNT(*) > 0)
FROM "ReviewCase";
ALTER SEQUENCE "ReviewCase_boardPosition_seq" OWNED BY "ReviewCase"."boardPosition";
ALTER TABLE "ReviewCase"
  ALTER COLUMN "boardPosition" SET DEFAULT nextval('"ReviewCase_boardPosition_seq"'),
  ALTER COLUMN "boardPosition" SET NOT NULL;
CREATE UNIQUE INDEX "ReviewCase_boardPosition_key" ON "ReviewCase"("boardPosition");
