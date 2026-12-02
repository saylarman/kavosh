import { BudgetSettings } from "../../budget-settings";

export default async function BudgetPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <BudgetSettings key={organizationId} organizationId={organizationId} />
  );
}
