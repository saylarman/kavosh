// Derive only from the selected, server-authorized snapshot. Never cache across requests.
export function topicNarrative(
  snapshot: {
    days: number;
    postCount: number;
    sourceCount: number;
    highlights?: { term: string; posts: number; sources: number }[];
    groups: { observationIds: string[] }[];
  },
  language: "fa" | "en",
) {
  const { days, postCount, sourceCount, groups } = snapshot;
  const lead = snapshot.highlights?.[0];
  if (!lead || !postCount) return null;
  const grouped = new Set(groups.flatMap((group) => group.observationIds)).size;
  const n = (value: number) => value.toLocaleString(language);
  const percent = new Intl.NumberFormat(language, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(lead.posts / postCount);
  const term = "\u2068" + lead.term + "\u2069";
  if (language === "fa")
    return `در بازهٔ ${n(days)} روزه، ${n(postCount)} پست از ${n(sourceCount)} منبع بررسی شد. عبارت «${term}» در ${percent} از پست‌ها و در ${n(lead.sources)} منبع دیده شد. ${n(grouped)} پست در گروه‌های مشابه یا تکراری قرار گرفتند.`;
  const count = (value: number, unit: string) =>
    n(value) + " " + unit + (value === 1 ? "" : "s");
  return `The ${n(days)}-day analysis covered ${count(postCount, "post")} from ${count(sourceCount, "source")}. “${term}” appeared in ${percent} of posts across ${count(lead.sources, "source")}. ${count(grouped, "post")} belonged to similar or duplicate groups.`;
}
