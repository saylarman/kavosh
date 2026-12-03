import { StorageInspection } from "../inspection";

export default async function StoragePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <StorageInspection key={organizationId} organizationId={organizationId} />
  );
}
