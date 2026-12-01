CREATE INDEX "ContentVersion_normalized_fts_idx"
  ON "ContentVersion" USING GIN (to_tsvector('simple', "normalizedText"));
