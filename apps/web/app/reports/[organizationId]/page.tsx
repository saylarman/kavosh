import { ReportCatalog } from "../catalog";

export default async function ReportPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return <ReportCatalog key={organizationId} organizationId={organizationId} />;
}
