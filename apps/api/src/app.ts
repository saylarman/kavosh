import "reflect-metadata";
import { WorkloadExportController } from "./reports/workload-export";
import { WorkloadExecutionController } from "./reports/workload-execution";
import { WorkloadScheduleController } from "./reports/workload-schedule";
import { WorkloadRecipientController } from "./reports/workload-recipient";
import { StorageReconciliationController } from "./files/reconciliation";
import { StorageReconciliationRunsController } from "./files/reconciliation-runs";
import { EvidenceFilesController } from "./files/evidence";
import { ProviderFileQuarantineController } from "./files/quarantine";
import { EvidenceRetentionController } from "./files/retention";
import { EvidenceHoldsController } from "./files/holds";
import { EvidenceDeletionController } from "./files/deletion";
import { NotificationController } from "./notifications/controller";
import { AiBudgetController } from "./intelligence/budget-controller";
import { AutomaticAnalysisController } from "./intelligence/automatic";
import { AnalysisRunsController } from "./intelligence/runs";
import { AiProviderController } from "./intelligence/provider-controller";
import { ClaudeIntelligenceProvider } from "./intelligence/provider";
import { ReviewCasesController } from "./review/cases";
import { IntelligenceController } from "./intelligence/ranking";
import { SourceRecommendationsController } from "./intelligence/recommendations";
import { ApiExceptionFilter } from "./api-exception-filter";
import { Database } from "./identity/database";
import { SessionsController } from "./identity/sessions";
import { SessionAccess } from "./identity/session-access";
import { AccountActionsController } from "./identity/account-actions";
import { AccountMail } from "./identity/account-mail";
import { MfaController } from "./identity/mfa-controller";
import { InvitationsController } from "./identity/invitations";
import { OrganizationsController } from "./identity/organizations";
import { ObservationWriter } from "./monitoring/observation-writer";
import { ContentArchiveController } from "./monitoring/content-archive";
import { ObservationMatchesController } from "./matching/pipeline";
import { SavedRulesController } from "./matching/saved-rules";
import { TopicStatisticsController } from "./matching/topic-statistics";
import { RulePreviewController } from "./matching/preview";
import { TelegramDeliveryController } from "./monitoring/telegram-delivery";
import { CollectionController } from "./monitoring/collection";
import { MonitoringJobsController } from "./monitoring/jobs";
import { SourceProfileController } from "./monitoring/source-profile";
import {
  InstagramOAuthController,
  InstagramOAuthTransport,
} from "./monitoring/instagram-oauth";
import { DashboardController } from "./monitoring/dashboard";
import { MonitoringRegistryController } from "./monitoring/registry";
import { ProviderRegistry, TelegramBotAdapter } from "./monitoring/providers";
import { TeamsController } from "./identity/teams";
import {
  Controller,
  Get,
  Inject,
  Module,
  ServiceUnavailableException,
  ValidationPipe,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

@Controller("health")
class HealthController {
  constructor(@Inject(Database) private readonly database: Database) {}
  @Get("ready")
  async readiness() {
    try {
      await this.database.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException();
    }
    return { status: "ready" };
  }
  @Get()
  health() {
    return { status: "ok" };
  }
}

@Module({
  controllers: [
    HealthController,
    IntelligenceController,
    SourceRecommendationsController,
    AnalysisRunsController,
    AiProviderController,
    AiBudgetController,
    AutomaticAnalysisController,
    NotificationController,
    ReviewCasesController,
    EvidenceFilesController,
    ProviderFileQuarantineController,
    EvidenceRetentionController,
    EvidenceHoldsController,
    EvidenceDeletionController,
    StorageReconciliationController,
    StorageReconciliationRunsController,
    WorkloadExportController,
    WorkloadExecutionController,
    WorkloadScheduleController,
    WorkloadRecipientController,
    SessionsController,
    TeamsController,
    OrganizationsController,
    InvitationsController,
    AccountActionsController,
    MfaController,
    MonitoringRegistryController,
    TelegramDeliveryController,
    MonitoringJobsController,
    SourceProfileController,
    InstagramOAuthController,
    DashboardController,
    CollectionController,
    RulePreviewController,
    SavedRulesController,
    TopicStatisticsController,
    ObservationMatchesController,
    ContentArchiveController,
  ],
  providers: [
    {
      provide: ClaudeIntelligenceProvider,
      useFactory: () => new ClaudeIntelligenceProvider(),
    },
    Database,
    SessionAccess,
    AccountMail,
    ProviderRegistry,
    TelegramBotAdapter,
    InstagramOAuthTransport,
    ObservationWriter,
  ],
})
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader("x-correlation-id", randomUUID());
    next();
  });
  app.setGlobalPrefix("api/v1");
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const definition = new DocumentBuilder()
    .setTitle("Kavosh")
    .setVersion("1")
    .build();
  SwaggerModule.setup(
    "api/docs",
    app,
    SwaggerModule.createDocument(app, definition),
  );
  return app;
}
