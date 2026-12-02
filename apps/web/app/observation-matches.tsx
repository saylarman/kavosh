"use client";
import { useEffect, useState } from "react";

type Match = {
  observationId: string;
  ruleId: string;
  version: number;
  spans: { start: number; end: number }[];
  ruleVersion: { rule: { name: string } };
  observation: { version: { text: string } };
};

export function ObservationMatches({
  organizationId,
}: {
  organizationId: string;
}) {
  const [results, setResults] = useState<Match[]>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          "/api/v1/organizations/" + organizationId + "/matches",
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        setResults(await response.json());
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, revision]);
  return (
    <section aria-labelledby="observation-matches">
      <h2 id="observation-matches">نتایج تطبیق خودکار</h2>
      <button
        type="button"
        onClick={() => {
          setError(false);
          setResults(undefined);
          setRevision((value) => value + 1);
        }}
      >
        به‌روزرسانی نتایج تطبیق
      </button>
      {error ? (
        <p role="alert">دریافت نتایج تطبیق ممکن نشد.</p>
      ) : !results ? (
        <p role="status">در حال دریافت نتایج…</p>
      ) : results.length === 0 ? (
        <p>نتیجهٔ قابل نمایش وجود ندارد.</p>
      ) : (
        <ul>
          {results.map((result) => (
            <li key={result.observationId + result.ruleId + result.version}>
              <strong>{result.ruleVersion.rule.name}</strong> · نسخه{" "}
              {result.version}
              <p dir="auto">{result.observation.version.text}</p>
              <ul aria-label="عبارت‌های منطبق در مشاهده">
                {result.spans.map(({ start, end }) => (
                  <li key={start + ":" + end}>
                    <mark>
                      {result.observation.version.text.slice(start, end)}
                    </mark>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
