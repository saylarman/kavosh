ALTER TABLE "ReviewCase" ADD COLUMN "assignedTeamId" UUID;
ALTER TABLE "ReviewCase" ADD CONSTRAINT "ReviewCase_assignedTeam_fkey" FOREIGN KEY ("organizationId","assignedTeamId") REFERENCES "Team"("organizationId","id");
CREATE INDEX "ReviewCase_organizationId_assignedTeamId_idx" ON "ReviewCase"("organizationId","assignedTeamId");
CREATE TABLE "ReviewTeamAssignment" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "caseId" UUID NOT NULL,
 "teamId" UUID, "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
 "version" INTEGER NOT NULL, "reason" VARCHAR(1000) NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("organizationId","caseId") REFERENCES "ReviewCase"("organizationId","id") ON DELETE CASCADE,
 UNIQUE ("organizationId","caseId","version")
);
CREATE TABLE "ReviewObservationEvidence" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "caseId" UUID NOT NULL,
 "observationId" UUID NOT NULL, "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("organizationId","caseId") REFERENCES "ReviewCase"("organizationId","id") ON DELETE CASCADE,
 FOREIGN KEY ("organizationId","observationId") REFERENCES "ContentObservation"("organizationId","id") ON DELETE CASCADE,
 UNIQUE ("organizationId","caseId","observationId")
);
