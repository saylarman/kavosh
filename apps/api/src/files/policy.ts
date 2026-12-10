import { authorizedSource } from "../intelligence/ranking";
import { caseScope } from "../review/cases";

export function fileProvenance(organizationId: string, userId: string) {
  return {
    organizationId,
    version: { content: { source: authorizedSource(organizationId, userId) } },
  };
}

export function evidenceResourceScope(organizationId: string, userId: string) {
  return {
    organizationId,
    reviewCase: caseScope(organizationId, userId, true),
    observation: fileProvenance(organizationId, userId),
  };
}

export function protectedResourceInspectionScope(
  organizationId: string,
  userId: string,
) {
  const evidence = evidenceResourceScope(organizationId, userId);
  return {
    organizationId,
    OR: [
      { reviewCase: evidence.reviewCase, observation: evidence.observation },
      {
        caseId: null,
        telegramMedia: { is: { state: "READY" } },
        OR: [
          { observation: evidence.observation },
          { source: authorizedSource(organizationId, userId) },
        ],
      },
    ],
  };
}

export function sourceProfileFileScope(
  organizationId: string,
  userId: string,
  sourceId: string,
) {
  return {
    organizationId,
    sourceId,
    caseId: null,
    observationId: null,
    source: authorizedSource(organizationId, userId),
    telegramMedia: { is: { state: "READY" } },
    detachedAt: null,
    quarantinedAt: null,
  } as const;
}
