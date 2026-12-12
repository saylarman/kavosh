export type TopicTrendInterval = "day" | "week" | "month";

type TopicTrendObservation = {
  observedAt: Date;
  sourceId: string;
  engagement: bigint | null;
  views: bigint | null;
};

type Bucket = {
  observations: number;
  sources: Set<string>;
  engagement: bigint | null;
  engagementObservations: number;
  views: bigint | null;
  viewObservations: number;
};

function bucketStart(observedAt: Date, interval: TopicTrendInterval): string {
  const date = new Date(observedAt.getTime());
  if (!Number.isFinite(date.getTime()))
    throw new RangeError("Invalid observation date");
  date.setUTCHours(0, 0, 0, 0);
  if (interval === "week")
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  if (interval === "month") date.setUTCDate(1);
  return date.toISOString();
}

export function topicBucketEnd(from: string, interval: TopicTrendInterval) {
  const end = new Date(from);
  if (interval === "month") end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCDate(end.getUTCDate() + (interval === "week" ? 7 : 1));
  return end.toISOString();
}

export function topicMetricChange(
  current: bigint | null,
  previous: bigint | null,
) {
  if (current === null || previous === null)
    return { absolute: null, percentage: null };
  const difference = current - previous;
  return {
    absolute: difference.toString(),
    percentage:
      previous === 0n ? null : Number((difference * 10000n) / previous) / 100,
  };
}

export function topicTrend(
  rows: readonly TopicTrendObservation[],
  interval: TopicTrendInterval,
) {
  const buckets = new Map<string, Bucket>();
  for (const { observedAt, sourceId, engagement, views } of rows) {
    const from = bucketStart(observedAt, interval);
    let bucket = buckets.get(from);
    if (!bucket) {
      bucket = {
        observations: 0,
        sources: new Set<string>(),
        engagement: null,
        engagementObservations: 0,
        views: null,
        viewObservations: 0,
      };
      buckets.set(from, bucket);
    }
    bucket.observations += 1;
    bucket.sources.add(sourceId);
    if (engagement !== null) {
      bucket.engagement = (bucket.engagement ?? 0n) + engagement;
      bucket.engagementObservations += 1;
    }
    if (views !== null) {
      bucket.views = (bucket.views ?? 0n) + views;
      bucket.viewObservations += 1;
    }
  }
  return [...buckets.entries()]
    .sort(([first], [second]) => (first < second ? -1 : first > second ? 1 : 0))
    .map(([from, bucket]) => ({
      from,
      observations: bucket.observations,
      sources: bucket.sources.size,
      engagement: bucket.engagement?.toString() ?? null,
      engagementObservations: bucket.engagementObservations,
      views: bucket.views?.toString() ?? null,
      viewObservations: bucket.viewObservations,
    }));
}
