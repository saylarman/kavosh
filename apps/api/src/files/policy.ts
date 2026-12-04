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
    observation: evidence.observation,
    OR: [
      { reviewCase: evidence.reviewCase },
      { caseId: null, telegramMedia: { is: { state: "READY" } } },
    ],
  };
}
