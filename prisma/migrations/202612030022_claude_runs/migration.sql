ALTER TABLE "AnalysisRun" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'DETERMINISTIC' CHECK ("mode" IN ('DETERMINISTIC','CLAUDE'));
ALTER TABLE "AnalysisRun" ADD COLUMN "model" TEXT;
ALTER TABLE "AnalysisRun" ADD COLUMN "promptVersion" TEXT;
ALTER TABLE "AnalysisRun" DROP CONSTRAINT "AnalysisRun_actor_observation_key";
ALTER TABLE "AnalysisRun" ADD CONSTRAINT "AnalysisRun_actor_observation_mode_key" UNIQUE ("organizationId","observationId","actorId","mode");
