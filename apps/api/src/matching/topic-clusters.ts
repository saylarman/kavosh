import { topicTokens } from "./topic-frequency";

export const clusterAlgorithm = "normalized-jaccard-v1";
type Post = { id: string; sourceId: string; text: string };
function tokens(text: string) {
  const { keywords, hashtags } = topicTokens(text.slice(0, 4096));
  return new Set(
    [...hashtags, ...keywords].filter((t) => t.length <= 64).slice(0, 256),
  );
}
function top(list: Set<string>[], min: number) {
  const counts = new Map<string, number>();
  for (const set of list)
    for (const term of set) counts.set(term, (counts.get(term) ?? 0) + 1);
  return [...counts]
    .filter(([, n]) => n >= min)
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .slice(0, 8)
    .map(([term]) => term);
}
// Newest-first representatives prevent chaining through a weak intermediate post.
export function clusterPosts(posts: Post[]) {
  const sets = posts.map((p) => tokens(p.text));
  const taken = new Set<number>();
  const groups = [];
  for (const [i, p] of posts.entries()) {
    if (taken.has(i) || !p.text.trim()) continue;
    const indices = [i];
    let exact = true;
    for (let j = i + 1; j < posts.length; j++) {
      if (taken.has(j)) continue;
      if (p.text !== posts[j].text) {
        let shared = 0;
        for (const t of sets[i]) if (sets[j].has(t)) shared++;
        if (
          shared < 3 ||
          shared / (sets[i].size + sets[j].size - shared) < 0.75
        )
          continue;
        exact = false;
      }
      taken.add(j);
      indices.push(j);
    }
    if (indices.length > 1)
      groups.push({
        representativeId: p.id,
        observationIds: indices.map((k) => posts[k].id),
        terms: top(
          indices.map((k) => sets[k]),
          2,
        ),
        kind: exact ? "DUPLICATE" : "SIMILAR",
      });
  }
  const terms = top(sets, 1);
  const highlights = terms.slice(0, 3).map((term) => {
    const supporting = posts.filter((_, index) => sets[index].has(term));
    return {
      term,
      posts: supporting.length,
      sources: new Set(supporting.map((p) => p.sourceId)).size,
      example: supporting[0].id,
    };
  });
  return {
    postCount: posts.length,
    sourceCount: new Set(posts.map((p) => p.sourceId)).size,
    terms,
    highlights,
    groups,
  };
}
