import { ObservationAnalysis } from "../../../observation-analysis";

export default async function ObservationAnalysisPage({
  params,
}: {
  params: Promise<{ organizationId: string; observationId: string }>;
}) {
  const { organizationId, observationId } = await params;
  return (
    <ObservationAnalysis
      key={organizationId + ":" + observationId}
      organizationId={organizationId}
      observationId={observationId}
    />
  );
}
