"use client";
import { useEffect, useState } from "react";

type Ranking = {
  source: { id: string; identifier: string };
  score: number;
  factors: { posts: number; rules: number; recency: number };
};
const number = new Intl.NumberFormat("fa-IR");

export function SourceRanking({ organizationId }: { organizationId: string }) {
  const [results, setResults] = useState<{
    rankings: Ranking[];
    truncated: boolean;
  }>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(
      "/api/v1/organizations/" + organizationId + "/intelligence/rankings",
      { signal: controller.signal, cache: "no-store" },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error();
        setResults(await response.json());
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [organizationId]);
  return (
    <main>
      <h1>رتبه‌بندی ارتباط منابع</h1>
      <p>بر پایهٔ تطبیق‌های ۳۰ روز گذشته با قواعد شما</p>
      {error && <p role="alert">دریافت رتبه‌بندی ممکن نشد.</p>}
      {!error && !results && <p role="status">در حال دریافت…</p>}
      {results?.truncated && (
        <p>محاسبه بر اساس ۱۰۰۰ مشاهدهٔ اخیر انجام شده است.</p>
      )}
      {results?.rankings.length === 0 && (
        <p>تطبیق مجازی برای رتبه‌بندی وجود ندارد.</p>
      )}
      {results && (
        <ol>
          {results.rankings.map(({ source, score, factors }) => (
            <li key={source.id}>
              <bdi>{source.identifier}</bdi> · امتیاز {number.format(score)}
              <p>
                {number.format(factors.posts)} مطلب یکتا × ۴ +{" "}
                {number.format(factors.rules)} قاعدهٔ متمایز × ۲ + تازگی{" "}
                {number.format(factors.recency)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
