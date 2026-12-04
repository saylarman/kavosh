"use client";
import { useEffect, useState } from "react";

type Factors = { posts: number; rules: number; recency: number };
type Ranking = {
  source: { id: string; identifier: string };
  score: number;
  factors: Factors;
  contributions: Factors;
};

const copy = {
  fa: {
    title: "رتبه‌بندی ارتباط منابع",
    summary: "بر پایهٔ تطبیق‌های مجاز با قواعد شخصی شما",
    days: "بازهٔ مشاهده (روز)",
    network: "شبکه",
    allNetworks: "همهٔ شبکه‌ها",
    posts: "مطالب یکتا",
    rules: "قواعد متمایز",
    recency: "تازگی",
    weight: "وزن",
    apply: "محاسبهٔ رتبه‌بندی",
    error: "رتبه‌بندی دریافت نشد. دست‌کم یک وزن را بیشتر از صفر تعیین کنید.",
    loading: "در حال دریافت…",
    truncated: "محاسبه بر اساس ۱۰۰۰ مشاهدهٔ اخیر انجام شده است.",
    empty: "تطبیق مجازی برای رتبه‌بندی وجود ندارد.",
    score: "امتیاز",
  },
  en: {
    title: "Source relevance ranking",
    summary: "Based on authorized observations matched by your personal rules",
    days: "Observation window (days)",
    network: "Network",
    allNetworks: "All networks",
    posts: "Distinct posts",
    rules: "Distinct rules",
    recency: "Recency",
    weight: "Weight",
    apply: "Calculate ranking",
    error: "Ranking could not load. Set at least one weight above zero.",
    loading: "Loading…",
    truncated: "The calculation uses the most recent 1,000 observations.",
    empty: "No authorized matches are available to rank.",
    score: "Score",
  },
};

const factors = ["posts", "rules", "recency"] as const;
const defaults = { posts: 4, rules: 2, recency: 1 };

export function SourceRanking({ organizationId }: { organizationId: string }) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [request, setRequest] = useState({ query: "" });
  const [results, setResults] = useState<{
    rankings: Ranking[];
    weights: Factors;
    truncated: boolean;
  }>();
  const [error, setError] = useState(false);
  const words = copy[language];
  const number = new Intl.NumberFormat(language === "fa" ? "fa-IR" : "en");
  useEffect(() => {
    const controller = new AbortController();
    void fetch(
      "/api/v1/organizations/" +
        encodeURIComponent(organizationId) +
        "/intelligence/rankings?" +
        request.query,
      { signal: controller.signal, cache: "no-store" },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setResults(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [organizationId, request]);
  return (
    <main lang={language} dir={language === "fa" ? "rtl" : "ltr"}>
      <h1>{words.title}</h1>
      <p>{words.summary}</p>
      <label>
        زبان / Language
        <select
          value={language}
          onChange={(event) =>
            setLanguage(event.target.value === "en" ? "en" : "fa")
          }
        >
          <option value="fa">فارسی</option>
          <option value="en">English</option>
        </select>
      </label>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const query = new URLSearchParams();
          for (const [key, value] of new FormData(event.currentTarget)) {
            if (typeof value === "string" && value !== "")
              query.set(key, value);
          }
          setResults(undefined);
          setError(false);
          setRequest({ query: query.toString() });
        }}
      >
        <label>
          {words.days}
          <input
            name="days"
            type="number"
            min={1}
            max={90}
            defaultValue={30}
            required
          />
        </label>
        <label>
          {words.network}
          <select name="network">
            <option value="">{words.allNetworks}</option>
            <option value="TELEGRAM">Telegram</option>
            <option value="INSTAGRAM">Instagram</option>
          </select>
        </label>
        {factors.map((factor) => (
          <label key={factor}>
            {words.weight} · {words[factor]}
            <input
              name={factor + "Weight"}
              type="number"
              min={0}
              max={20}
              defaultValue={defaults[factor]}
              required
            />
          </label>
        ))}
        <button>{words.apply}</button>
      </form>
      {error && <p role="alert">{words.error}</p>}
      {!error && !results && <p role="status">{words.loading}</p>}
      {results?.truncated && <p>{words.truncated}</p>}
      {results?.rankings.length === 0 && <p>{words.empty}</p>}
      {results && (
        <ol>
          {results.rankings.map(
            ({ source, score, factors: counts, contributions }) => (
              <li key={source.id}>
                <a
                  href={
                    "/sources/" +
                    encodeURIComponent(organizationId) +
                    "/" +
                    encodeURIComponent(source.id)
                  }
                >
                  <bdi>{source.identifier}</bdi>
                </a>{" "}
                · {words.score} {number.format(score)}
                <ul>
                  {factors.map((factor) => (
                    <li key={factor}>
                      {words[factor]} · {number.format(counts[factor])} ×{" "}
                      {number.format(results.weights[factor])} ={" "}
                      {number.format(contributions[factor])}
                    </li>
                  ))}
                </ul>
              </li>
            ),
          )}
        </ol>
      )}
    </main>
  );
}
