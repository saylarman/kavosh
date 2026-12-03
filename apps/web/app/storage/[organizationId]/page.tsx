import { StorageInspection } from "../inspection";
import { StorageRetention } from "../retention";

export default async function StoragePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <main>
      <StorageInspection key={organizationId} organizationId={organizationId} />
      <StorageRetention key={organizationId} organizationId={organizationId} />
    </main>
  );
}
