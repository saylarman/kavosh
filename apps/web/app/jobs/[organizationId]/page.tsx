import { MonitoringJobs } from "../../monitoring-jobs";

export default async function JobsPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <MonitoringJobs
      key={organizationId}
      organizationId={organizationId}
      standalone
    />
  );
}
