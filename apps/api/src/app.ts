import "reflect-metadata";
import { ApiExceptionFilter } from "./api-exception-filter";
import { Database } from "./identity/database";
import { SessionsController } from "./identity/sessions";
import { Controller, Get, Module, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

@Controller("health")
class HealthController {
  @Get()
  health() {
    return { status: "ok" };
  }
}

@Module({
  controllers: [HealthController, SessionsController],
  providers: [Database],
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
