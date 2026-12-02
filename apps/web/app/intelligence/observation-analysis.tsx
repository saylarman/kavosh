"use client";
import { useEffect, useState } from "react";

type Analysis = {
  excerpt: string;
  keywords: [string, number][];
  hashtags: string[];
  matches: { ruleId: string; version: number }[];
};

export function ObservationAnalysis({
  organizationId,
  observationId,
}: {
  organizationId: string;
  observationId: string;
}) {
  const [result, setResult] = useState<Analysis>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const path =
      "/api/v1/organizations/" +
      encodeURIComponent(organizationId) +
      "/intelligence/observations/" +
      encodeURIComponent(observationId);
    void fetch(path, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const analysis = await response.json();
        if (!controller.signal.aborted) setResult(analysis);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [organizationId, observationId]);
  return (
    <main>
      <h1>تحلیل قطعی مشاهده</h1>
      {failed && (
        <p role="alert">مشاهده در دسترس نیست یا دریافت تحلیل ممکن نشد.</p>
      )}
      {!failed && !result && <p role="status">در حال دریافت…</p>}
      {result && (
        <>
          <h2>گزیدهٔ متن</h2>
          <p dir="auto">{result.excerpt}</p>
          <h2>واژه‌های پرتکرار</h2>
          {result.keywords.length ? (
            <ul>
              {result.keywords.map(([word, count]) => (
                <li key={word}>
                  <bdi>{word}</bdi> · {count.toLocaleString("fa-IR")}
                </li>
              ))}
            </ul>
          ) : (
            <p>واژه‌ای یافت نشد.</p>
          )}
          <h2>هشتگ‌ها</h2>
          <p dir="auto">{result.hashtags.join(" · ") || "هشتگی یافت نشد."}</p>
          <p>
            تعداد قواعد مطابق: {result.matches.length.toLocaleString("fa-IR")}
          </p>
        </>
      )}
    </main>
  );
}
