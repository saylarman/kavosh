"use client";

import { useState } from "react";

type EvaluationSummary = { id: string; calculatedAt: string };
type Point = {
  source: { id: string; identifier: string };
  position: number;
  score: number;
};
type TrendEvaluation = {
  id: string;
  result: {
    algorithmVersion: number;
    policyVersion: number | null;
    policyScope?: string;
    topicId?: string | null;
    sourceId: string | null;
    network: string | null;
    days: number;
    calculatedAt: string;
    periodStart: string;
    truncated: boolean;
    weights: { posts: number; rules: number; recency: number };
    rankings: Point[];
  };
};

const copy = {
  fa: {
    title: "روند رتبه‌بندی ذخیره‌شده",
    reference: "ارزیابی مرجع روند",
    apply: "دریافت روند",
    select: "انتخاب ارزیابی",
    loading: "در حال دریافت ارزیابی‌های مجاز…",
    error: "دریافت یک یا چند ارزیابی ممکن نشد. تاریخچه را دوباره باز کنید.",
    empty: "در ارزیابی‌های قابل مقایسه منبعی با دست‌کم دو نتیجه وجود ندارد.",
    scope:
      "تا ده ارزیابی اخیر با سیاست، وزن‌ها، دامنه و طول بازهٔ یکسان بررسی می‌شوند.",
    source: "منبع روند",
    period: "بازهٔ ارزیابی",
    score: "امتیاز",
    position: "رتبه",
    missing: "در این ارزیابی رتبه‌ای ثبت نشده است",
    truncated: "ارزیابی محدود به ۱۰۰۰ مشاهدهٔ اخیر",
  },
  en: {
    title: "Saved ranking trend",
    reference: "Trend reference evaluation",
    apply: "Load trend",
    select: "Select an evaluation",
    loading: "Loading authorized evaluations…",
    error:
      "One or more evaluations could not be opened. Reopen the history and try again.",
    empty: "No source has at least two results in comparable evaluations.",
    scope:
      "Includes up to ten recent evaluations with the same policy, weights, scope, and window length.",
    source: "Source trend",
    period: "Evaluation period",
    score: "Score",
    position: "Position",
    missing: "No ranking was recorded in this evaluation",
    truncated: "Evaluation limited to the most recent 1,000 observations",
  },
};

function comparable(
  left: TrendEvaluation["result"],
  right: TrendEvaluation["result"],
) {
  return (
    left.algorithmVersion === right.algorithmVersion &&
    left.policyVersion === right.policyVersion &&
    left.policyScope === right.policyScope &&
    left.topicId === right.topicId &&
    left.sourceId === right.sourceId &&
    left.network === right.network &&
    left.days === right.days &&
    left.weights.posts === right.weights.posts &&
    left.weights.rules === right.weights.rules &&
    left.weights.recency === right.weights.recency
  );
}

export function RankingTrends({
  evaluations,
  endpoint,
  language,
}: {
  evaluations: EvaluationSummary[];
  endpoint: string;
  language: keyof typeof copy;
}) {
  const [referenceId, setReferenceId] = useState("");
  const [series, setSeries] = useState<TrendEvaluation[]>();
  const [sourceId, setSourceId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const t = copy[language];
  const locale = language === "fa" ? "fa-IR" : "en";
  const timestamp = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  const number = new Intl.NumberFormat(locale);
  const recent = evaluations.slice(0, 10);

  async function load() {
    setPending(true);
    setSeries(undefined);
    setSourceId("");
    setError(false);
    try {
      const signal = AbortSignal.timeout(15_000);
      const current = await Promise.all(
        recent.map(async ({ id }): Promise<TrendEvaluation> => {
          const response = await fetch(
            endpoint + "/" + encodeURIComponent(id),
            { cache: "no-store", signal },
          );
          if (!response.ok) throw new Error();
          return response.json();
        }),
      );
      const reference = current.find(({ id }) => id === referenceId);
      if (!reference) throw new Error();
      const sameContext = current.filter(({ result }) =>
        comparable(reference.result, result),
      );
      const ordered = sameContext.sort((left, right) =>
        left.result.calculatedAt.localeCompare(right.result.calculatedAt),
      );
      setSeries(ordered);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  const sources = new Map<string, { count: number; identifier: string }>();
  for (const { result } of series ?? []) {
    for (const { source } of result.rankings) {
      sources.set(source.id, {
        identifier: source.identifier,
        count: (sources.get(source.id)?.count ?? 0) + 1,
      });
    }
  }
  const eligible = [...sources]
    .filter(([, source]) => source.count >= 2)
    .sort((left, right) =>
      left[1].identifier.localeCompare(right[1].identifier, locale),
    );
  const selected = sourceId || eligible[0]?.[0];

  return (
    <section aria-label={t.title}>
      <h3>{t.title}</h3>
      <p>{t.scope}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
      >
        <label>
          {t.reference}
          <select
            value={referenceId}
            disabled={pending}
            onChange={(event) => {
              setReferenceId(event.target.value);
              setSeries(undefined);
              setError(false);
            }}
          >
            <option value="">{t.select}</option>
            {recent.map(({ id, calculatedAt }) => (
              <option key={id} value={id}>
                {timestamp.format(new Date(calculatedAt))}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={pending || !recent.some(({ id }) => id === referenceId)}
        >
          {t.apply}
        </button>
      </form>
      {pending && <p role="status">{t.loading}</p>}
      {error && <p role="alert">{t.error}</p>}
      {series && !selected && <p>{t.empty}</p>}
      {series && selected && (
        <>
          <label>
            {t.source}
            <select
              value={selected}
              onChange={(event) => setSourceId(event.target.value)}
            >
              {eligible.map(([id, source]) => (
                <option key={id} value={id}>
                  {source.identifier}
                </option>
              ))}
            </select>
          </label>
          <table>
            <caption>{t.title}</caption>
            <thead>
              <tr>
                <th scope="col">{t.period}</th>
                <th scope="col">{t.position}</th>
                <th scope="col">{t.score}</th>
              </tr>
            </thead>
            <tbody>
              {series.map(({ id, result }) => {
                const point = result.rankings.find(
                  ({ source }) => source.id === selected,
                );
                return (
                  <tr key={id}>
                    <th scope="row">
                      <time dateTime={result.periodStart}>
                        {timestamp.format(new Date(result.periodStart))}
                      </time>
                      {" – "}
                      <time dateTime={result.calculatedAt}>
                        {timestamp.format(new Date(result.calculatedAt))}
                      </time>
                      {result.truncated && <p>{t.truncated}</p>}
                    </th>
                    {point ? (
                      <>
                        <td>{number.format(point.position)}</td>
                        <td>{number.format(point.score)}</td>
                      </>
                    ) : (
                      <td colSpan={2}>{t.missing}</td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
