import {
  Body,
  Controller,
  Get,
  GoneException,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { IsIn } from "class-validator";
import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import {
  grantDigest,
  grantLifetimeMs,
  grantSecret,
  validGrant,
} from "../files/grants";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { queryWorkload } from "../review/cases";
import { renderWorkloadXlsx } from "./workload-xlsx";

class ExportInput {
  @IsIn(["mine", "team", "all"])
  scope!: "mine" | "team" | "all";

  @IsIn([7, 30, 90])
  days!: number;

  @IsIn(["fa", "en"])
  locale!: "fa" | "en";
}

const metadata = {
  id: true,
  scope: true,
  days: true,
  createdAt: true,
  format: true,
} as const;
const expiry = 24 * 60 * 60_000;
function historyEntry<T extends { createdAt: Date }>(row: T, now: Date) {
  const expiresAt = new Date(row.createdAt.getTime() + expiry);
  return { ...row, expiresAt, expired: expiresAt <= now };
}
const digest = (artifact: Uint8Array) =>
  createHash("sha256").update(artifact).digest();

@Controller("organizations/:organizationId/review-cases/reports/exports")
export class WorkloadExportController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Req() req: Request,
  ) {
    const { userId } = await this.access.authenticate(req);
    const now = new Date();
    const rows = await this.db.workloadExport.findMany({
      where: {
        organizationId: org,
        ownerId: userId,
        organization: { memberships: { some: { userId } } },
      },
      select: metadata,
      take: 30,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return rows.map((row) => historyEntry(row, now));
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Req() req: Request,
    @Body() input: ExportInput,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    const createdAt = new Date();
    const totals = await queryWorkload(
      this.db,
      org,
      userId,
      input.scope,
      String(input.days),
      { now: createdAt, includeProvenance: true },
    );
    const organization = await this.db.organization.findFirst({
      where: { id: org, memberships: { some: { userId } } },
      select: { name: true },
    });
    if (!organization) throw new NotFoundException();
    const artifact = renderWorkloadXlsx({
      ...totals,
      organization: organization.name,
      createdAt,
      scope: input.scope,
      locale: input.locale,
    });
    return this.db.$transaction(async (tx) => {
      const row = await tx.workloadExport.create({
        data: {
          organizationId: org,
          ownerId: userId,
          scope: input.scope,
          days: input.days,
          snapshot: totals,
          artifact: Uint8Array.from(artifact),
          checksum: digest(artifact).toString("hex"),
          createdAt,
        },
        select: metadata,
      });
      await tx.auditEvent.create({
        data: {
          organizationId: org,
          actorId: userId,
          action: "reports.workload_xlsx_created",
          objectType: "workloadExport",
          objectId: row.id,
          correlationId: String(req.res?.getHeader("x-correlation-id")),
        },
      });
      return historyEntry(row, createdAt);
    });
  }

  private async permitted(org: string, id: string, userId: string) {
    const row = await this.db.workloadExport.findFirst({
      where: {
        id,
        organizationId: org,
        ownerId: userId,
        organization: { memberships: { some: { userId } } },
      },
      select: {
        id: true,
        scope: true,
        days: true,
        snapshot: true,
        createdAt: true,
        format: true,
      },
    });
    if (!row) throw new NotFoundException();
    if (historyEntry(row, new Date()).expired) throw new GoneException();
    const current = await queryWorkload(
      this.db,
      org,
      userId,
      row.scope,
      String(row.days),
      { now: row.createdAt, includeProvenance: true },
    );
    const snapshot = row.snapshot;
    if (
      !snapshot ||
      typeof snapshot !== "object" ||
      Array.isArray(snapshot) ||
      typeof snapshot.provenance !== "string" ||
      current.provenance !== snapshot.provenance ||
      current.active !== snapshot.active ||
      current.completed !== snapshot.completed ||
      current.overdue !== snapshot.overdue
    )
      throw new NotFoundException();
    return historyEntry(row, new Date());
  }

  @Post(":id/grant")
  @Header("Cache-Control", "no-store")
  async grant(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    const report = await this.permitted(org, id, userId);
    const secret = grantSecret();
    await this.db.$transaction(async (tx) => {
      const now = Date.now();
      if (report.expiresAt.getTime() <= now) throw new GoneException();
      await tx.workloadExportGrant.create({
        data: {
          digest: grantDigest(secret),
          exportId: id,
          expiresAt: new Date(
            Math.min(now + grantLifetimeMs, report.expiresAt.getTime()),
          ),
        },
      });
      await tx.auditEvent.create({
        data: {
          organizationId: org,
          actorId: userId,
          action: "reports.workload_" + report.format + "_grant_issued",
          objectType: "workloadExport",
          objectId: id,
          correlationId: String(req.res?.getHeader("x-correlation-id")),
        },
      });
    });
    return { secret };
  }

  @Post(":id/download")
  @Header("Cache-Control", "private, no-store")
  async download(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    const secret = req.headers["x-file-grant"];
    if (!validGrant(secret)) throw new NotFoundException();
    await this.permitted(org, id, userId);
    const item = await this.db.workloadExport.findFirstOrThrow({
      where: { id, organizationId: org, ownerId: userId },
      select: { artifact: true, checksum: true, format: true },
    });
    const recorded = Buffer.from(item.checksum, "hex");
    if (
      recorded.length !== 32 ||
      !timingSafeEqual(recorded, digest(item.artifact))
    )
      throw new NotFoundException();
    await this.permitted(org, id, userId);
    await this.db.$transaction(async (tx) => {
      const now = new Date();
      const changed = await tx.workloadExportGrant.updateMany({
        where: {
          digest: grantDigest(secret),
          exportId: id,
          usedAt: null,
          expiresAt: { gt: now },
          export: {
            organizationId: org,
            ownerId: userId,
            createdAt: { gt: new Date(now.getTime() - expiry) },
            organization: { memberships: { some: { userId } } },
          },
        },
        data: { usedAt: new Date() },
      });
      if (changed.count !== 1) throw new NotFoundException();
      await tx.auditEvent.create({
        data: {
          organizationId: org,
          actorId: userId,
          action: "reports.workload_" + item.format + "_downloaded",
          objectType: "workloadExport",
          objectId: id,
          correlationId: String(req.res?.getHeader("x-correlation-id")),
        },
      });
    });
    const pdf = item.format === "pdf";
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Type": pdf
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": pdf
        ? 'attachment; filename="workload.pdf"'
        : 'attachment; filename="workload.xlsx"',
    });
    res.status(200).send(Buffer.from(item.artifact));
  }
}
