ALTER TABLE "MonitoringSource"
  ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'PERSONAL',
  ADD COLUMN "teamId" UUID;
UPDATE "MonitoringSource" s
SET "visibility" = c."visibility", "teamId" = c."teamId"
FROM "SocialConnection" c
WHERE c."organizationId" = s."organizationId" AND c."id" = s."connectionId";
ALTER TABLE "MonitoringSource"
  ADD CHECK ("visibility" IN ('PERSONAL', 'TEAM', 'ORGANIZATION')),
  ADD CHECK (("visibility" = 'TEAM') = ("teamId" IS NOT NULL)),
  ADD CONSTRAINT "MonitoringSource_organizationId_teamId_fkey"
    FOREIGN KEY ("organizationId","teamId") REFERENCES "Team"("organizationId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
