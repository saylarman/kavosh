ALTER TABLE "ReviewTask" ADD COLUMN "assigneeId" UUID REFERENCES "User"("id") ON DELETE SET NULL;
ALTER TABLE "ReviewTask" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
CREATE INDEX "ReviewTask_organizationId_assigneeId_idx" ON "ReviewTask"("organizationId","assigneeId");
