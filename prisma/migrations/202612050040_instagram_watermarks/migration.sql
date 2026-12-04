ALTER TABLE "MonitoringSource"
    ADD COLUMN "collectionHighWatermark" TIMESTAMP(3),
    ADD COLUMN "collectionPendingWatermark" TIMESTAMP(3);
