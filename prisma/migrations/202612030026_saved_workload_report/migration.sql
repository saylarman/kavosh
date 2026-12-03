CREATE TABLE "SavedWorkloadReport" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
 "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "name" VARCHAR(120) NOT NULL,
 "scope" TEXT NOT NULL CHECK ("scope" IN ('mine','team','all')),
 "days" INTEGER NOT NULL CHECK ("days" IN (7,30,90)),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SavedWorkloadReport_organizationId_ownerId_createdAt_idx" ON "SavedWorkloadReport"("organizationId","ownerId","createdAt");
