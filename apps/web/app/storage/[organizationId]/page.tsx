import { StorageInspection } from "../inspection";
import { StorageRetention } from "../retention";
import { StorageReconciliationRuns } from "../reconciliation-runs";

export default async function StoragePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <main>
      <StorageInspection
        key={"inspection:" + organizationId}
        organizationId={organizationId}
      />
      <StorageRetention
        key={"retention:" + organizationId}
        organizationId={organizationId}
      />
      <StorageReconciliationRuns
        key={"reconciliation:" + organizationId}
        organizationId={organizationId}
      />
    </main>
  );
}
