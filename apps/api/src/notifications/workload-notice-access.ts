import {
  ForbiddenException,
  GoneException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { visibleWorkloadExecution } from "../reports/workload-delegation";
import {
  assertWorkloadArtifactScope,
  workloadArtifactAccessFields,
  workloadArtifactLifetime,
} from "../reports/workload-artifact-access";

export async function visibleWorkloadNoticeIds(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  filter: Prisma.NotificationWhereInput = {},
) {
  const now = new Date();
  const pageSize = 25;
  const ids = [];
  let after: string | undefined;
  for (;;) {
    const page: {
      id: string;
      workloadExecution: {
        artifact: Prisma.WorkloadExportGetPayload<{
          select: typeof workloadArtifactAccessFields;
        }> | null;
      } | null;
    }[] = await tx.notification.findMany({
      where: {
        ...filter,
        organizationId,
        recipientId: userId,
        archivedAt: null,
        kind: "WORKLOAD_REPORT_COMPLETED",
        ...(after ? { AND: [{ id: { gt: after } }] } : {}),
        workloadExecution: {
          organizationId,
          ownerId: userId,
          status: "COMPLETED",
          ...visibleWorkloadExecution(organizationId),
          organization: {
            memberships: {
              some: {
                userId,
                user: { disabledAt: null, verifiedAt: { not: null } },
              },
            },
          },
          artifact: {
            organizationId,
            ownerId: userId,
            createdAt: { gt: new Date(+now - workloadArtifactLifetime) },
          },
        },
      },
      orderBy: { id: "asc" },
      take: pageSize,
      select: {
        id: true,
        workloadExecution: {
          select: { artifact: { select: workloadArtifactAccessFields } },
        },
      },
    });
    for (const candidate of page) {
      const artifact = candidate.workloadExecution?.artifact;
      if (!artifact) continue;
      try {
        await assertWorkloadArtifactScope(
          tx,
          organizationId,
          userId,
          artifact,
          now,
        );
        ids.push(candidate.id);
      } catch (error) {
        if (!(
          error instanceof ForbiddenException ||
          error instanceof GoneException ||
          error instanceof NotFoundException
        ))
          throw error;
      }
    }
    if (page.length < pageSize) return ids;
    after = page.at(-1)?.id;
  }
}
