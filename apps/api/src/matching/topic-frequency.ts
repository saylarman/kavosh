import { normalizeContent } from "./rules";

type TopicObservation = { id: string; sourceId: string; text: string };
type Frequency = {
  occurrences: number;
  observations: number;
  sources: Set<string>;
};

export const topicFrequencyObservationLimit = 250;
const resultLimit = 20;
const textLimit = 100_000;

function frequencies(
  totals: Map<string, Frequency>,
  tokens: Iterable<string>,
  sourceId: string,
) {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  for (const [term, count] of counts) {
    let entry = totals.get(term);
    if (!entry) {
      entry = { occurrences: 0, observations: 0, sources: new Set<string>() };
      totals.set(term, entry);
    }
    entry.occurrences += count;
    entry.observations += 1;
    entry.sources.add(sourceId);
  }
}

function highest(
  totals: Map<string, Frequency>,
  prior?: Map<string, Frequency>,
) {
  return [...totals]
    .sort(
      ([a, first], [b, second]) =>
        second.occurrences - first.occurrences || (a < b ? -1 : a > b ? 1 : 0),
    )
    .slice(0, resultLimit)
    .map(([term, { occurrences, observations, sources }]) => ({
      term,
      occurrences,
      observations,
      sources: sources.size,
      ...(prior && { previousOccurrences: prior.get(term)?.occurrences ?? 0 }),
    }));
}

export function topicTokens(text: string): {
  keywords: string[];
  hashtags: string[];
} {
  const normalized = normalizeContent(text);
  const tags = /(?<![\p{L}\p{M}\p{N}_])#[\p{L}\p{M}\p{N}_]+/gu;
  return {
    hashtags: normalized.match(tags) ?? [],
    keywords: normalized.replace(tags, " ").match(/[\p{L}\p{M}]{3,}/gu) ?? [],
  };
}

function collect(observations: ReadonlyArray<TopicObservation>) {
  if (observations.length > topicFrequencyObservationLimit)
    throw new RangeError("Topic frequency exceeded the observation limit");
  const seen = new Set<string>();
  const sources = new Set<string>();
  const keywords = new Map<string, Frequency>();
  const hashtags = new Map<string, Frequency>();
  for (const { id, sourceId, text } of observations) {
    if (seen.has(id)) continue;
    if (text.length > textLimit)
      throw new RangeError("Topic frequency exceeded the text limit");
    seen.add(id);
    sources.add(sourceId);
    const tokens = topicTokens(text);
    frequencies(hashtags, tokens.hashtags, sourceId);
    frequencies(keywords, tokens.keywords, sourceId);
  }
  return { observations: seen.size, sources: sources.size, keywords, hashtags };
}

export function topicFrequency(
  observations: ReadonlyArray<TopicObservation>,
  previous?: ReadonlyArray<TopicObservation>,
) {
  const { keywords, hashtags, ...counts } = collect(observations);
  const prior = previous && collect(previous);
  return {
    ...counts,
    keywords: highest(keywords, prior?.keywords),
    hashtags: highest(hashtags, prior?.hashtags),
    ...(prior && {
      previous: {
        observations: prior.observations,
        sources: prior.sources,
        keywords: highest(prior.keywords, keywords),
        hashtags: highest(prior.hashtags, hashtags),
      },
    }),
  };
}
