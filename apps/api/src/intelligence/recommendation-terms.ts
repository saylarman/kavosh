import { topicTokens } from "../matching/topic-frequency";

export const recommendationTermObservationLimit = 100;
const suggestionLimit = 15;
const textLimit = 4096;

type Observation = { id: string; contentId: string; version: { text: string } };
type Term = {
  value: string;
  kind: "KEYWORD" | "HASHTAG";
  evidence: string[];
  contentIds: Set<string>;
};

export function recommendTerms(observations: readonly Observation[]) {
  const phrases = new Map<string, Term>();
  const visitedContent = new Set<string>();
  let excerptsLimited = false;
  for (const {
    id,
    contentId,
    version: { text },
  } of observations) {
    if (visitedContent.has(contentId)) continue;
    visitedContent.add(contentId);
    excerptsLimited ||= text.length > textLimit;
    const raw = text.slice(0, textLimit);
    const excerpt =
      text.length > textLimit
        ? raw.replace(/(?:[\p{L}\p{M}\p{N}_#]|\u200c|\u200d)+$/u, "")
        : raw;
    const tokens = topicTokens(excerpt);
    const terms = new Set([...tokens.keywords, ...tokens.hashtags]);
    for (const value of terms) {
      if (value.length > 64) continue;
      const kind = value.startsWith("#") ? "HASHTAG" : "KEYWORD";
      const term = phrases.get(value) ?? {
        value,
        kind,
        evidence: [],
        contentIds: new Set<string>(),
      };
      term.contentIds.add(contentId);
      term.evidence.push(id);
      phrases.set(value, term);
    }
  }
  const suggestions = [...phrases.values()]
    .filter(({ contentIds }) => contentIds.size >= 2)
    .sort(
      (left, right) =>
        right.contentIds.size - left.contentIds.size ||
        left.value.localeCompare(right.value, "fa"),
    )
    .slice(0, suggestionLimit)
    .map(({ value, kind, evidence, contentIds }) => ({
      value,
      kind,
      evidenceObservationIds: evidence.slice(0, 3),
      contributingObservationIds: evidence,
      distinctPosts: contentIds.size,
      explanation: "RECURRING_IN_MATCHED_POSTS",
    }));
  return { suggestions, excerptsLimited };
}
