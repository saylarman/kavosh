import { ReportCatalog } from "../catalog";

export default async function ReportPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{
    scope?: string | string[];
    days?: string | string[];
  }>;
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const { scope, days } = await searchParams;
  const initialScope =
    typeof scope === "string" && ["mine", "team", "all"].includes(scope)
      ? scope
      : undefined;
  const initialDays =
    typeof days === "string" && ["7", "30", "90"].includes(days)
      ? days
      : undefined;
  return (
    <ReportCatalog
      initialScope={initialScope}
      initialDays={initialDays}
      key={JSON.stringify([organizationId, initialScope, initialDays])}
      organizationId={organizationId}
    />
  );
}
