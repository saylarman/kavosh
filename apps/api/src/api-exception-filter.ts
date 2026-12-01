import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import type { Response } from "express";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const id = response.getHeader("x-correlation-id");
    const correlationId = typeof id === "string" ? id : undefined;
    const status = error instanceof HttpException ? error.getStatus() : 500;
    if (status >= 500)
      this.logger.error("Request failed", { correlationId, status });
    const details =
      error instanceof HttpException && status < 500
        ? error.getResponse()
        : undefined;
    const message =
      typeof details === "string"
        ? details
        : details && "message" in details
          ? details.message
          : status >= 500
            ? "Internal server error"
            : "Request failed";
    response.status(status).json({ status, message, correlationId });
  }
}
