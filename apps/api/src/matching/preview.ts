import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from "@nestjs/common";
import { IsObject, IsString, MaxLength } from "class-validator";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { matchContent, parseRule } from "./rules";

class PreviewRequest {
  @IsString()
  @MaxLength(20000)
  text!: string;
  @IsObject()
  rule!: Record<string, unknown>;
}

@Controller("organizations/:organizationId/rules")
export class RulePreviewController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}
  @Post("preview")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async preview(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: PreviewRequest,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const member = await this.db.membership.findFirst({
      where: {
        userId,
        organizationId,
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { userId: true },
    });
    if (!member) throw new ForbiddenException();
    try {
      return matchContent(input.text, parseRule(input.rule));
    } catch (error) {
      if (error instanceof RangeError)
        throw new BadRequestException("Invalid matching rule or input");
      throw error;
    }
  }
}
