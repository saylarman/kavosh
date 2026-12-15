import { Workspace } from "../workspace";
import { readArchiveLink } from "../archive-link";

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const fields = await searchParams;
  const { organization, query, language } = fields;
  const organizationId = typeof organization === "string" ? organization : "";
  const archiveQuery =
    typeof query === "string" ? query.trim().slice(0, 200) : "";
  const archiveFilters = readArchiveLink(fields);
  const archiveLanguage = language === "en" ? "en" : "fa";
  return (
    <Workspace
      key={JSON.stringify([
        organizationId,
        archiveQuery,
        archiveFilters,
        archiveLanguage,
      ])}
      management={false}
      initialOrganizationId={organizationId}
      initialArchiveQuery={archiveQuery}
      initialArchiveFilters={archiveFilters}
      initialArchiveLanguage={archiveLanguage}
    />
  );
}
