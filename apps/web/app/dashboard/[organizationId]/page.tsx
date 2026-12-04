import { DashboardMetrics } from "../metrics";

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <DashboardMetrics key={organizationId} organizationId={organizationId} />
  );
}
