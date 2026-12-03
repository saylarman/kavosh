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
