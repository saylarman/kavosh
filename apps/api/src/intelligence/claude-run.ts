import { createHash } from "node:crypto";
import type { AnalysisRun, Prisma } from "@prisma/client";
import type { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { openSecret } from "../security/secrets";
import { finishReservation, reserveTokens, startReservation } from "./budget";
import { ClaudeIntelligenceProvider, claudeSummaryPrompt } from "./provider";
import { analyzeObservation, authorizedSource } from "./ranking";

export const claudeModel = "claude-haiku-4-5-20251001";
export const promptVersion = createHash("sha256")
  .update(claudeSummaryPrompt)
  .digest("hex");
// Reserve the documented 200k context ceiling plus the 300 output tokens requested.
const maximumTokens = 200_300n;

export function canRunClaude(
  db: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
) {
  if (process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS !== "1") return null;
  return db.aiProviderSettings.findFirst({
    where: {
      organizationId,
      enabled: true,
      model: claudeModel,
      provider: "CLAUDE",
      organization: {
        memberships: {
          some: organizationMembership(userId, "workspace.manage"),
        },
      },
    },
    select: { encryptedCredential: true },
  });
}

export function claudeObservationScope(run: AnalysisRun) {
  const { organizationId, actorId, automaticPolicyVersion } = run;
  return {
    organizationId,
    version: {
      content: {
        source: {
          ...authorizedSource(organizationId, actorId),
          ...(automaticPolicyVersion === null
            ? {}
            : {
                ownerId: actorId,
                provider: "INSTAGRAM",
                state: "ACTIVE" as const,
                organization: {
                  automaticAnalysisPolicy: {
                    enabled: true,
                    version: automaticPolicyVersion,
                    claudeSourceId: { not: null },
                  },
                  memberships: {
                    some: organizationMembership(actorId, "workspace.manage"),
                  },
                },
              }),
        },
      },
    },
  };
}

export async function executeClaude(
  db: Database,
  run: AnalysisRun,
  leaseToken: string,
  provider: Pick<
    ClaudeIntelligenceProvider,
    "analyze"
  > = new ClaudeIntelligenceProvider(),
) {
  const { id, organizationId, actorId, observationId } = run;
  if (run.model !== claudeModel || run.promptVersion !== promptVersion)
    return null;
  const previous = await db.aiUsageReservation.findUnique({
    where: {
      organizationId_executionKey: { organizationId, executionKey: id },
    },
    select: { state: true },
  });
  if (previous) {
    if (previous.state === "STARTED")
      await finishReservation(db, organizationId, id, { state: "UNCERTAIN" });
    return null;
  }
  const settings = await canRunClaude(db, organizationId, actorId);
  if (!settings) return null;
  const observation = await analyzeObservation(
    db,
    organizationId,
    observationId,
    actorId,
  ).catch(() => null);
  if (!observation?.excerpt) return null;
  const credential = (() => {
    try {
      return openSecret(
        settings.encryptedCredential,
        "kavosh:ai:" + organizationId + ":CLAUDE",
      ).toString();
    } catch {
      return null;
    }
  })();
  if (!credential) return null;
  const reservation = await reserveTokens(
    db,
    organizationId,
    id,
    maximumTokens,
  );
  if (reservation.state !== "RESERVED") return null;
  const authorizeRun = () =>
    db.analysisRun.findFirst({
      where: {
        id,
        leaseToken,
        status: "RUNNING",
        leaseUntil: { gt: new Date() },
        observation: claudeObservationScope(run),
      },
      select: { id: true },
    });
  const authorized = await authorizeRun();
  const current = await canRunClaude(db, organizationId, actorId);
  if (
    !authorized ||
    current?.encryptedCredential !== settings.encryptedCredential
  ) {
    await finishReservation(db, organizationId, id, { state: "RELEASED" });
    return null;
  }
  if (!(await startReservation(db, organizationId, id))) return null;

  const latest = await canRunClaude(db, organizationId, actorId);
  if (
    latest?.encryptedCredential !== settings.encryptedCredential ||
    !(await authorizeRun())
  ) {
    await finishReservation(db, organizationId, id, { state: "UNCERTAIN" });
    return null;
  }
  let response;
  try {
    response = await provider.analyze(
      credential,
      claudeModel,
      observation.excerpt,
    );
  } catch {
    // The provider may have accepted the request before the response failed.
    await finishReservation(db, organizationId, id, { state: "UNCERTAIN" });
    return null;
  }
  const settled = await finishReservation(db, organizationId, id, {
    state: "SETTLED",
    inputTokens: BigInt(response.inputTokens),
    outputTokens: BigInt(response.outputTokens),
  });
  if (!settled || response.model !== claudeModel) return null;
  return {
    method: "AI_GENERATED",
    summary: response.summary,
    model: response.model,
    promptVersion,
    versionId: observation.versionId,
  };
}
