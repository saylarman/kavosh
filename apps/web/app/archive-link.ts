const archiveParameters = [
  "observation",
  "source",
  "topicId",
  "ruleId",
  "provider",
  "observedStart",
  "observedEnd",
  "publishedFrom",
  "publishedThrough",
  "rankedTerm",
  "rankedKind",
  "expression",
  "expressionKind",
] as const;

type ArchiveParameter = (typeof archiveParameters)[number];
export type ArchiveLinkFilters = Partial<Record<ArchiveParameter, string>>;

export function archiveLink(
  organization: string,
  language: "fa" | "en",
  filters: ArchiveLinkFilters,
) {
  const query = new URLSearchParams({ organization, language });
  for (const field of archiveParameters) {
    const value = filters[field];
    if (value) query.set(field, value);
  }
  return "/review?" + query + "#workspace-archive";
}

export function readArchiveLink(
  fields: Record<string, string | string[] | undefined>,
) {
  const query = new URLSearchParams();
  for (const field of archiveParameters) {
    const value = fields[field];
    if (value !== undefined) {
      // Repeated or overlong filters must fail validation rather than widen the search.
      query.set(
        field,
        typeof value === "string" && value.length <= 200 ? value : "\u0000",
      );
    }
  }
  return query.toString();
}
