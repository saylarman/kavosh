import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import {
  grantDigest,
  grantLifetimeMs,
  grantSecret,
  validGrant,
} from "./grants";
import {
  FilesystemStorage,
  isStoredMediaType,
} from "../../../../packages/storage/filesystem";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import {
  evidenceResourceScope,
  fileProvenance,
  sourceProfileFileScope,
} from "./policy";
import { caseScope } from "../review/cases";
import { lockEvidence } from "./coordination";

const metadata = {
  id: true,
  filename: true,
  bytes: true,
  mime: true,
  createdAt: true,
} as const;
const maximum = 5 * 1024 * 1024;
type Operation = "preview" | "download";
function operation(value: string): Operation {
  if (value !== "preview" && value !== "download")
    throw new NotFoundException();
  return value;
}

function fileScope(organizationId: string, caseId: string, userId: string) {
  return {
    ...evidenceResourceScope(organizationId, userId),
    caseId,
    detachedAt: null,
    quarantinedAt: null,
  };
}

function readScope(
  organizationId: string,
  userId: string,
  caseId?: string,
  observationId?: string,
  sourceId?: string,
) {
  if (caseId) return fileScope(organizationId, caseId, userId);
  if (sourceId) return sourceProfileFileScope(organizationId, userId, sourceId);
  if (!observationId) throw new NotFoundException();
  return {
    organizationId,
    caseId: null,
    observationId,
    observation: fileProvenance(organizationId, userId),
    detachedAt: null,
    quarantinedAt: null,
  };
}

@Controller("organizations/:organizationId")
export class EvidenceFilesController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  private storage() {
    const root = process.env.KAVOSH_STORAGE_ROOT;
    const configured = Number(process.env.KAVOSH_STORAGE_MAX_BYTES ?? maximum);
    if (!root || !Number.isSafeInteger(configured) || configured < 1)
      throw new ServiceUnavailableException();
    return { root, limit: Math.min(configured, maximum) };
  }

  @Get(["review-cases/:caseId/files", "observations/:observationId/files"])
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("caseId", new ParseUUIDPipe({ optional: true }))
    caseId: string | undefined,
    @Req() req: Request,
    @Param("observationId", new ParseUUIDPipe({ optional: true }))
    observationId?: string,
  ) {
    const { userId } = await this.access.authenticate(req);
    return this.db.protectedFile.findMany({
      where: readScope(org, userId, caseId, observationId),
      select: metadata,
      orderBy: observationId
        ? [
            { telegramMedia: { position: "asc" } },
            { createdAt: "desc" },
            { id: "desc" },
          ]
        : [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
  }

  @Get("observations/:observationId/media-status")
  @Header("Cache-Control", "no-store")
  async mediaStatus(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Req() req: Request,
  ) {
    const { userId } = await this.access.authenticate(req);
    const observation = await this.db.contentObservation.findFirst({
      where: { id: observationId, ...fileProvenance(org, userId) },
      select: {
        telegramMedia: {
          select: {
            id: true,
            mime: true,
            kind: true,
            state: true,
            failure: true,
            attempts: true,
            file: { select: { quarantinedAt: true } },
          },
          orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        },
      },
    });
    if (!observation) throw new NotFoundException();
    return observation.telegramMedia.map(({ file, ...media }) =>
      file?.quarantinedAt
        ? { ...media, state: "FAILED", failure: "FILE_UNAVAILABLE" }
        : media,
    );
  }

  @Post("review-cases/:caseId/files")
  @Header("Cache-Control", "no-store")
  async upload(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("caseId", ParseUUIDPipe) caseId: string,
    @Query("observationId", ParseUUIDPipe) observationId: string,
    @Query("filename") filename: unknown,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    if (
      typeof filename !== "string" ||
      !/^[^\p{Cc}/:\\]{1,175}\.(png|jpe?g)$/iu.test(filename)
    )
      throw new BadRequestException("Unsupported evidence filename");
    const mime = /\.png$/iu.test(filename) ? "image/png" : "image/jpeg";
    if (req.headers["content-type"] !== "application/octet-stream")
      throw new BadRequestException("Use an octet-stream upload");
    const { root, limit } = this.storage();
    const resource = {
      id: caseId,
      ...caseScope(org, userId),
      status: { notIn: ["CLOSED", "ARCHIVED"] },
    };
    const source = { id: observationId, ...fileProvenance(org, userId) };
    if (
      !(await this.db.reviewCase.findFirst({
        where: resource,
        select: { id: true },
      })) ||
      !(await this.db.contentObservation.findFirst({
        where: source,
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    if (Number(req.headers["content-length"]) > limit)
      throw new PayloadTooLargeException();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > limit) {
        req.resume();
        throw new PayloadTooLargeException();
      }
      chunks.push(bytes);
    }
    const input = Buffer.concat(chunks, size);
    const signature = Buffer.from(
      mime === "image/png" ? "89504e470d0a1a0a" : "ffd8ff",
      "hex",
    );
    if (!input.subarray(0, signature.length).equals(signature))
      throw new BadRequestException("Evidence signature does not match");
    const storage = await FilesystemStorage.create(root, limit);
    const stored = await storage.put(org, mime, input);
    try {
      return await this.db.$transaction(async (tx) => {
        if (
          !(await tx.reviewCase.findFirst({
            where: resource,
            select: { id: true },
          })) ||
          !(await tx.contentObservation.findFirst({
            where: source,
            select: { id: true },
          }))
        )
          throw new NotFoundException();
        const file = await tx.protectedFile.create({
          data: {
            organizationId: org,
            caseId,
            observationId,
            creatorId: userId,
            filename,
            storageKey: stored.key,
            mime,
            bytes: stored.bytes,
            checksum: stored.checksum,
          },
          select: metadata,
        });
        await tx.auditEvent.create({
          data: {
            organizationId: org,
            actorId: userId,
            action: "files.evidence_uploaded",
            objectType: "protectedFile",
            objectId: file.id,
            correlationId: String(req.res?.getHeader("x-correlation-id")),
          },
        });
        return file;
      });
    } catch (error) {
      // A transport failure can obscure whether the database committed.
      const linked = await this.db.protectedFile
        .findUnique({ where: { storageKey: stored.key }, select: { id: true } })
        .catch(() => undefined);
      if (linked === null)
        await storage.delete(org, stored.key).catch(() => undefined);
      throw error;
    }
  }

  @Post("review-cases/:caseId/files/:fileId/detach")
  async detach(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("caseId", ParseUUIDPipe) caseId: string,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    return this.db.$transaction(async (tx) => {
      await lockEvidence(tx, org, fileId);
      const changed = await tx.protectedFile.updateMany({
        where: {
          id: fileId,
          ...fileScope(org, caseId, userId),
          creatorId: userId,
          reviewCase: {
            ...caseScope(org, userId),
            status: { notIn: ["CLOSED", "ARCHIVED"] },
          },
        },
        data: { detachedAt: new Date() },
      });
      if (changed.count !== 1) throw new NotFoundException();
      await tx.auditEvent.create({
        data: {
          organizationId: org,
          actorId: userId,
          action: "files.evidence_detached",
          objectType: "protectedFile",
          objectId: fileId,
          correlationId: String(req.res?.getHeader("x-correlation-id")),
        },
      });
      return { detached: true };
    });
  }

  @Post([
    "review-cases/:caseId/files/:fileId/grants/:operation",
    "observations/:observationId/files/:fileId/grants/:operation",
    "sources/:sourceId/profile/files/:fileId/grants/:operation",
  ])
  @Header("Cache-Control", "no-store")
  async issue(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("caseId", new ParseUUIDPipe({ optional: true }))
    caseId: string | undefined,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Param("operation") action: string,
    @Req() req: Request,
    @Param("observationId", new ParseUUIDPipe({ optional: true }))
    observationId?: string,
    @Param("sourceId", new ParseUUIDPipe({ optional: true })) sourceId?: string,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    const kind = operation(action);
    const secret = grantSecret();
    const expiresAt = new Date(Date.now() + grantLifetimeMs);
    await this.db.$transaction(async (tx) => {
      await lockEvidence(tx, org, fileId);
      if (
        !(await tx.protectedFile.findFirst({
          where: {
            id: fileId,
            ...readScope(org, userId, caseId, observationId, sourceId),
            ...(kind === "preview"
              ? { mime: { in: ["image/png", "image/jpeg", "video/mp4"] } }
              : {}),
          },
          select: { id: true },
        }))
      )
        throw new NotFoundException();
      await tx.protectedFileGrant.create({
        data: {
          digest: grantDigest(secret),
          organizationId: org,
          fileId,
          actorId: userId,
          operation: kind,
          expiresAt,
        },
      });
      await tx.auditEvent.create({
        data: {
          organizationId: org,
          actorId: userId,
          action: "files.grant_issued",
          objectType: "protectedFile",
          objectId: fileId,
          correlationId: String(req.res?.getHeader("x-correlation-id")),
        },
      });
    });
    return { secret, expiresAt };
  }

  @Post([
    "review-cases/:caseId/files/:fileId/content/:operation",
    "observations/:observationId/files/:fileId/content/:operation",
    "sources/:sourceId/profile/files/:fileId/content/:operation",
  ])
  async redeem(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("caseId", new ParseUUIDPipe({ optional: true }))
    caseId: string | undefined,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Param("operation") action: string,
    @Req() req: Request,
    @Res() res: Response,
    @Param("observationId", new ParseUUIDPipe({ optional: true }))
    observationId?: string,
    @Param("sourceId", new ParseUUIDPipe({ optional: true })) sourceId?: string,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    const kind = operation(action);
    const secret = req.headers["x-file-grant"];
    if (!validGrant(secret)) throw new NotFoundException();
    const scope = readScope(org, userId, caseId, observationId, sourceId);
    const file = await this.db.$transaction(async (tx) => {
      await lockEvidence(tx, org, fileId);
      const changed = await tx.protectedFileGrant.updateMany({
        where: {
          digest: grantDigest(secret),
          organizationId: org,
          fileId,
          actorId: userId,
          operation: kind,
          usedAt: null,
          expiresAt: { gt: new Date() },
          file: scope,
        },
        data: { usedAt: new Date() },
      });
      if (changed.count !== 1) throw new NotFoundException();
      const item = await tx.protectedFile.findFirst({
        where: { id: fileId, ...scope },
      });
      if (!item) throw new NotFoundException();
      await tx.auditEvent.create({
        data: {
          organizationId: org,
          actorId: userId,
          action: "files.grant_redeemed",
          objectType: "protectedFile",
          objectId: fileId,
          correlationId: String(req.res?.getHeader("x-correlation-id")),
        },
      });
      return item;
    });
    if (
      !isStoredMediaType(file.mime) ||
      (kind === "preview" && file.mime === "application/pdf")
    )
      throw new NotFoundException();
    const { root, limit } = this.storage();
    const storage = await FilesystemStorage.create(root, limit);
    const data = await storage.read(org, {
      key: file.storageKey,
      mime: file.mime,
      checksum: file.checksum,
      bytes: file.bytes,
    });
    if (
      !(await this.db.protectedFile.findFirst({
        where: { id: fileId, ...scope },
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Content-Type": file.mime,
      "Content-Disposition":
        (kind === "preview" ? "inline" : "attachment") +
        "; filename*=UTF-8''" +
        encodeURIComponent(file.filename),
    });
    res.status(200).send(data);
  }
}
