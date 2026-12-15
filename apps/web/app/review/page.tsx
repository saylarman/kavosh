import { Workspace } from "../workspace";

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{
    organization?: string | string[];
    query?: string | string[];
  }>;
}) {
  const { organization, query } = await searchParams;
  const organizationId = typeof organization === "string" ? organization : "";
  const archiveQuery =
    typeof query === "string" ? query.trim().slice(0, 200) : "";
  return (
    <Workspace
      key={organizationId + ":" + archiveQuery}
      management={false}
      initialOrganizationId={organizationId}
      initialArchiveQuery={archiveQuery}
    />
  );
}
