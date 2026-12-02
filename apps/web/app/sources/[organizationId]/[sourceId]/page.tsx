import { SourceDetails } from "../../../source-details";
export default async function SourcePage({
  params,
}: {
  params: Promise<{ organizationId: string; sourceId: string }>;
}) {
  const { organizationId, sourceId } = await params;
  return <SourceDetails organizationId={organizationId} sourceId={sourceId} />;
}
