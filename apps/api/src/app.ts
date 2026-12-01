import "reflect-metadata";
import { ApiExceptionFilter } from "./api-exception-filter";
import { Database } from "./identity/database";
import { SessionsController } from "./identity/sessions";
import { SessionAccess } from "./identity/session-access";
import { OrganizationsController } from "./identity/organizations";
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
    SessionsController,
    TeamsController,
    OrganizationsController,
  ],
  providers: [Database, SessionAccess],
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
