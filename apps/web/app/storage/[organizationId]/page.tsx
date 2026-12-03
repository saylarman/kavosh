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
      <StorageInspection
        key={"inspection:" + organizationId}
        organizationId={organizationId}
      />
      <StorageRetention
        key={"retention:" + organizationId}
        organizationId={organizationId}
      />
    </main>
  );
}
