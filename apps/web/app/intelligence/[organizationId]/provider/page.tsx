import { ProviderSettings } from "../../provider-settings";

export default async function ProviderPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <ProviderSettings key={organizationId} organizationId={organizationId} />
  );
}
