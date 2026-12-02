CREATE TABLE "ReviewDecision" (
 "id" UUID PRIMARY KEY, "organizationId" UUID NOT NULL, "caseId" UUID NOT NULL,
 "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
 "caseVersion" INTEGER NOT NULL,
 "fromStatus" TEXT NOT NULL, "toStatus" TEXT NOT NULL,
 "reason" VARCHAR(1000) NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("organizationId","caseId") REFERENCES "ReviewCase"("organizationId","id") ON DELETE CASCADE,
 UNIQUE ("organizationId","caseId","caseVersion")
);
