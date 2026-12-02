import { SourceRanking } from "../source-ranking";

export default async function IntelligencePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return <SourceRanking organizationId={organizationId} />;
}
