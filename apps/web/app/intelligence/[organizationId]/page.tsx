import { SourceRanking } from "../source-ranking";
import { AutomaticSettings } from "../automatic-settings";

export default async function IntelligencePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <>
      <SourceRanking organizationId={organizationId} />
      <AutomaticSettings key={organizationId} organizationId={organizationId} />
    </>
  );
}
