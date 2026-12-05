CREATE INDEX "CollectionRun_profile_history_idx"
  ON "CollectionRun" ("organizationId", "sourceId", "status", "finishedAt" DESC, "id" DESC);
