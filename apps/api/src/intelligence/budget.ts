import { Prisma } from "@prisma/client";
import type { Database } from "../identity/database";

export async function lockBudget(
  tx: Prisma.TransactionClient,
  organizationId: string,
) {
  const [policy] = await tx.$queryRaw<
    { dailyTokens: bigint; monthlyTokens: bigint }[]
  >`
    SELECT "dailyTokens", "monthlyTokens" FROM "AiBudgetPolicy"
    WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE
  `;
  return policy;
}

export async function reserveTokens(
  db: Database,
  organizationId: string,
  executionKey: string,
  maximum: bigint,
) {
  if (maximum <= 0n) throw new RangeError("Invalid token reservation");
  return db.$transaction(
    async (tx) => {
      const policy = await lockBudget(tx, organizationId);
      if (!policy) return { state: "UNCONFIGURED" } as const;
      const where = {
        organizationId_executionKey: { organizationId, executionKey },
      };
      const prior = await tx.aiUsageReservation.findUnique({ where });
      if (prior) return { state: "REPLAY", reservation: prior } as const;
      const [{ now }] = await tx.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      const day = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      const month = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
      );
      const [usage] = await tx.$queryRaw<{ daily: bigint; monthly: bigint }[]>`
      SELECT
        COALESCE(SUM(amount) FILTER (WHERE "createdAt" >= ${day}), 0)::bigint AS daily,
        COALESCE(SUM(amount), 0)::bigint AS monthly
      FROM (
        SELECT "createdAt", CASE WHEN state = 'SETTLED' THEN "inputTokens" + "outputTokens"
          ELSE "reservedTokens" END AS amount
        FROM "AiUsageReservation"
        WHERE "organizationId" = ${organizationId}::uuid AND "createdAt" >= ${month}
          AND (state IN ('STARTED', 'UNCERTAIN', 'SETTLED') OR (state = 'HELD' AND "expiresAt" > ${now}))
      ) AS counted
    `;
      if (
        usage.daily + maximum > policy.dailyTokens ||
        usage.monthly + maximum > policy.monthlyTokens
      )
        return { state: "INSUFFICIENT" } as const;
      const reservation = await tx.aiUsageReservation.create({
        data: {
          organizationId,
          executionKey,
          reservedTokens: maximum,
          createdAt: now,
          expiresAt: new Date(now.getTime() + 120_000),
        },
      });
      return { state: "RESERVED", reservation } as const;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}

export async function startReservation(
  db: Database,
  organizationId: string,
  executionKey: string,
) {
  return db.$transaction(async (tx) => {
    if (!(await lockBudget(tx, organizationId))) return false;
    const updated = await tx.$executeRaw`
      UPDATE "AiUsageReservation" SET state = 'STARTED'
      WHERE "organizationId" = ${organizationId}::uuid AND "executionKey" = ${executionKey}::uuid
      AND state = 'HELD' AND "expiresAt" > clock_timestamp()
    `;
    return updated === 1;
  });
}

export async function finishReservation(
  db: Database,
  organizationId: string,
  executionKey: string,
  outcome:
    | { state: "SETTLED"; inputTokens: bigint; outputTokens: bigint }
    | { state: "UNCERTAIN" | "RELEASED" },
) {
  if (
    outcome.state === "SETTLED" &&
    (outcome.inputTokens < 0n || outcome.outputTokens < 0n)
  )
    throw new RangeError("Invalid usage");
  const changed = await db.aiUsageReservation.updateMany({
    where: {
      organizationId,
      executionKey,
      state:
        outcome.state === "RELEASED"
          ? "HELD"
          : {
              in:
                outcome.state === "SETTLED"
                  ? ["STARTED", "UNCERTAIN"]
                  : ["STARTED"],
            },
    },
    data: {
      ...outcome,
      settledAt: outcome.state === "UNCERTAIN" ? null : new Date(),
    },
  });
  return changed.count === 1;
}
