ALTER TABLE "ReviewCase" ADD COLUMN "assigneeId" UUID;
ALTER TABLE "ReviewCase" ADD CONSTRAINT "ReviewCase_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL;
CREATE INDEX "ReviewCase_organizationId_assigneeId_idx" ON "ReviewCase"("organizationId","assigneeId");
