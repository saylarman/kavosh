type Span = { start: number; end: number };
type Result = { matched: boolean; spans: Span[] };
export type Rule =
  | { kind: "term"; value: string; exact?: boolean; hashtag?: boolean }
  | { kind: "and" | "or"; rules: Rule[] }
  | { kind: "not"; rule: Rule };

const persian = new Map([
  ["ي", "ی"],
  ["ى", "ی"],
  ["ك", "ک"],
]);
const segments = new Intl.Segmenter("fa", { granularity: "grapheme" });
const word = /[\p{L}\p{M}\p{N}_]/u;

function normalized(value: string) {
  let text = "";
  const positions: Span[] = [];
  for (const { segment, index } of segments.segment(value)) {
    const end = index + segment.length;
    for (const character of segment
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\p{M}|\u0640/gu, "")) {
      let canonical = persian.get(character) ?? character;
      const cp = character.codePointAt(0)!;
      if (cp >= 0x660 && cp <= 0x669) canonical = String(cp - 0x660);
      if (cp >= 0x6f0 && cp <= 0x6f9) canonical = String(cp - 0x6f0);
      if (/[\s\u200c\u200d]/u.test(canonical)) {
        if (text.endsWith(" ")) {
          positions[positions.length - 1].end = end;
          continue;
        }
        canonical = " ";
      }
      text += canonical;
      for (let unit = 0; unit < canonical.length; unit++)
        positions.push({ start: index, end });
    }
  }
  return { text, positions };
}
export function normalizeContent(value: string) {
  return normalized(value).text.trim();
}
function pointBefore(text: string, index: number) {
  const prior = text.charCodeAt(index - 1);
  return text.slice(
    index - (prior >= 0xdc00 && prior <= 0xdfff ? 2 : 1),
    index,
  );
}
function pointAt(text: string, index: number) {
  const code = text.codePointAt(index);
  return code === undefined ? "" : String.fromCodePoint(code);
}

export function matchContent(body: string, rule: Rule): Result {
  if (body.length > 100000)
    throw new RangeError("Content exceeds matching limits");
  const mapped = normalized(body);
  let visits = 0;
  function evaluate(current: Rule, depth: number): Result {
    if (++visits > 100 || depth > 12)
      throw new RangeError("Rule exceeds complexity limits");
    if (current.kind === "not")
      return { matched: !evaluate(current.rule, depth + 1).matched, spans: [] };
    if (current.kind === "and" || current.kind === "or") {
      if (!current.rules.length || current.rules.length > 25)
        throw new RangeError("Invalid rule group");
      const parts = current.rules.map((part) => evaluate(part, depth + 1));
      const matched =
        current.kind === "and"
          ? parts.every((part) => part.matched)
          : parts.some((part) => part.matched);
      return {
        matched,
        spans: matched
          ? parts
              .filter((part) => part.matched)
              .flatMap((part) => part.spans)
              .slice(0, 100)
          : [],
      };
    }
    if (
      current.kind !== "term" ||
      !current.value.trim() ||
      current.value.length > 256
    )
      throw new RangeError("Invalid rule term");
    const plain = current.exact
      ? current.value.trim()
      : normalizeContent(current.value);
    const bare = current.hashtag ? plain.replace(/^#/u, "") : plain;
    if (!bare || (current.hashtag && !/^[\p{L}\p{N}_]+$/u.test(bare)))
      throw new RangeError("Invalid term or hashtag");
    const term = current.hashtag ? "#" + bare : bare;
    const search = current.exact ? body : mapped.text;
    const spans: Span[] = [];
    let from = 0;
    while (from < search.length && spans.length < 100) {
      const start = search.indexOf(term, from);
      if (start < 0) break;
      const end = start + term.length;
      from = start + 1;
      if (
        (start && word.test(pointBefore(search, start))) ||
        word.test(pointAt(search, end))
      )
        continue;
      let originalEnd = current.exact ? end : mapped.positions[end - 1].end;
      const minEnd = current.exact ? start : mapped.positions[start].start;
      while (
        !current.exact &&
        originalEnd > minEnd &&
        /[\u200c\u200d]/u.test(body[originalEnd - 1])
      )
        originalEnd--;
      spans.push(
        current.exact
          ? { start, end }
          : {
              start: mapped.positions[start].start,
              end: originalEnd,
            },
      );
    }
    return { matched: spans.length > 0, spans };
  }
  const result = evaluate(rule, 0);
  const unique = new Map(
    result.spans.map((span) => [span.start + ":" + span.end, span]),
  );
  return {
    matched: result.matched,
    spans: [...unique.values()].sort(
      (a, b) => a.start - b.start || a.end - b.end,
    ),
  };
}

export function parseRule(input: unknown): Rule {
  let visits = 0;
  function read(value: unknown, depth: number): Rule {
    if (
      ++visits > 100 ||
      depth > 12 ||
      !value ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      throw new RangeError("Invalid rule or complexity limit exceeded");
    }
    const record = value as Record<string, unknown>;
    if (record.kind === "term") {
      if (
        typeof record.value !== "string" ||
        !record.value.trim() ||
        record.value.length > 256 ||
        (record.exact !== undefined && typeof record.exact !== "boolean") ||
        (record.hashtag !== undefined && typeof record.hashtag !== "boolean")
      )
        throw new RangeError("Invalid term");
      return {
        kind: "term",
        value: record.value,
        exact: record.exact,
        hashtag: record.hashtag,
      };
    }
    if (record.kind === "not")
      return { kind: "not", rule: read(record.rule, depth + 1) };
    if (
      (record.kind === "and" || record.kind === "or") &&
      Array.isArray(record.rules) &&
      record.rules.length > 0 &&
      record.rules.length <= 25
    ) {
      return {
        kind: record.kind,
        rules: record.rules.map((part) => read(part, depth + 1)),
      };
    }
    throw new RangeError("Invalid rule group");
  }
  return read(input, 0);
}
