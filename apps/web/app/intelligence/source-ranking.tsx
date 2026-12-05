"use client";
import { useEffect, useState } from "react";

type Factors = { posts: number; rules: number; recency: number };
type Policy = Factors & { version: number; effectiveAt: string };
type PolicyPage = { versions: Policy[]; nextCursor: number | null };
type Ranking = {
  source: { id: string; identifier: string };
  score: number;
  factors: Factors;
  contributions: Factors;
};

type RankingResult = {
  rankings: Ranking[];
  policyVersion: number | null;
  weights: Factors;
  truncated: boolean;
  calculatedAt: string;
  periodStart: string;
};
type Evaluation = { id: string; result: RankingResult };
type EvaluationPage = {
  evaluations: { id: string; calculatedAt: string }[];
  nextCursor: string | null;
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
    policy: "سیاست رتبه‌بندی سازمان",
    publish: "انتشار نسخهٔ جدید",
    more: "نسخه‌های قدیمی‌تر",
    policyVersion: "نسخهٔ سیاست",
    policyError: "دریافت یا انتشار سیاست ممکن نشد.",
    forbidden: "به رتبه‌بندی این سازمان دسترسی ندارید.",
    history: "تاریخچهٔ رتبه‌بندی من",
    saveEvaluation: "محاسبه و ذخیرهٔ رتبه‌بندی",
    olderEvaluations: "محاسبه‌های قدیمی‌تر",
    evaluationError: "دریافت یا ذخیرهٔ سابقه ممکن نشد.",
    evaluationEmpty: "سابقهٔ قابل مشاهده‌ای وجود ندارد.",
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
    policy: "Organization ranking policy",
    publish: "Publish a new version",
    more: "Older versions",
    policyVersion: "Policy version",
    policyError: "Could not load or publish the policy.",
    forbidden: "You cannot access rankings in this organization.",
    history: "My ranking history",
    saveEvaluation: "Calculate and save ranking",
    olderEvaluations: "Older calculations",
    evaluationError: "Could not load or save ranking history.",
    evaluationEmpty: "No ranking evaluations are available.",
  },
};

const factors = ["posts", "rules", "recency"] as const;
const defaults = { posts: 4, rules: 2, recency: 1 };

export function SourceRanking({ organizationId }: { organizationId: string }) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [request, setRequest] = useState({ query: "" });
  const [results, setResults] = useState<RankingResult>();
  const [error, setError] = useState<false | "error" | "forbidden">(false);
  const words = copy[language];
  const number = new Intl.NumberFormat(language === "fa" ? "fa-IR" : "en");
  const endpoint =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/intelligence";
  const [policies, setPolicies] = useState<PolicyPage>();
  const [policyError, setPolicyError] = useState(false);
  const [policyPending, setPolicyPending] = useState(false);
  const [history, setHistory] = useState<EvaluationPage>();
  const [selected, setSelected] = useState<Evaluation>();
  const [historyPending, setHistoryPending] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const evaluationEndpoint = endpoint + "/ranking-evaluations";
  const displayed = selected?.result ?? results;
  const evaluationDate = new Intl.DateTimeFormat(
    language === "fa" ? "fa-IR" : "en",
    { dateStyle: "medium", timeStyle: "short" },
  );

  async function loadEvaluations(older = false) {
    if (historyPending) return;
    if (older && !history?.nextCursor) return;
    setHistoryError(false);
    setHistoryPending(true);
    try {
      const cursor = older
        ? "?before=" + encodeURIComponent(history?.nextCursor ?? "")
        : "";
      const response = await fetch(evaluationEndpoint + cursor, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const page: EvaluationPage = await response.json();
      setHistory(
        older && history
          ? {
              ...page,
              evaluations: [...history.evaluations, ...page.evaluations],
            }
          : page,
      );
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryPending(false);
    }
  }

  async function selectEvaluation(id: string) {
    setHistoryError(false);
    setHistoryPending(true);
    setSelected(undefined);
    try {
      const response = await fetch(
        evaluationEndpoint + "/" + encodeURIComponent(id),
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error();
      setSelected(await response.json());
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryPending(false);
    }
  }

  async function saveEvaluation() {
    setHistoryError(false);
    setHistoryPending(true);
    try {
      const response = await fetch(evaluationEndpoint + "?" + request.query, {
        method: "POST",
      });
      if (!response.ok) throw new Error();
      const evaluation: Evaluation = await response.json();
      setSelected(evaluation);
      setHistory(
        (previous) =>
          previous && {
            ...previous,
            evaluations: [
              {
                id: evaluation.id,
                calculatedAt: evaluation.result.calculatedAt,
              },
              ...previous.evaluations,
            ],
          },
      );
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryPending(false);
    }
  }
  const policyEndpoint = endpoint + "/ranking-policies";

  useEffect(() => {
    const controller = new AbortController();
    void fetch(policyEndpoint, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403) return;
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setPolicies(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPolicyError(true);
      });
    return () => controller.abort();
  }, [policyEndpoint]);

  async function publish(data: FormData) {
    setPolicyError(false);
    setPolicyPending(true);
    try {
      const weights = Object.fromEntries(
        factors.map((key) => [key, Number(data.get(key))]),
      );
      const response = await fetch(policyEndpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(weights),
      });
      if (!response.ok) throw new Error();
      const page = await fetch(policyEndpoint, { cache: "no-store" });
      if (!page.ok) throw new Error();
      setPolicies(await page.json());
      setResults(undefined);
      setError(false);
      setRequest({ query: request.query });
    } catch {
      setPolicyError(true);
    } finally {
      setPolicyPending(false);
    }
  }

  async function loadOlder() {
    if (!policies?.nextCursor) return;
    setPolicyPending(true);
    setPolicyError(false);
    try {
      const response = await fetch(
        policyEndpoint + "?before=" + policies.nextCursor,
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error();
      const page: PolicyPage = await response.json();
      setPolicies({
        ...page,
        versions: [...policies.versions, ...page.versions],
      });
    } catch {
      setPolicyError(true);
    } finally {
      setPolicyPending(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint + "/rankings?" + request.query, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setError("forbidden");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setResults(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("error");
      });
    return () => controller.abort();
  }, [endpoint, request]);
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
          setSelected(undefined);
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
              placeholder={String(results?.weights[factor] ?? defaults[factor])}
            />
          </label>
        ))}
        <button>{words.apply}</button>
      </form>
      {error && <p role="alert">{words[error]}</p>}
      {!error && !results && <p role="status">{words.loading}</p>}
      <details
        onToggle={(event) => {
          if (event.currentTarget.open) void loadEvaluations();
        }}
      >
        <summary>{words.history}</summary>
        {historyPending && <p role="status">{words.loading}</p>}
        {history?.evaluations.length === 0 && <p>{words.evaluationEmpty}</p>}
        <ol>
          {history?.evaluations.map((evaluation) => (
            <li key={evaluation.id}>
              <button
                onClick={() => void selectEvaluation(evaluation.id)}
                disabled={historyPending}
              >
                {evaluationDate.format(new Date(evaluation.calculatedAt))}
              </button>
            </li>
          ))}
        </ol>
        {history?.nextCursor && (
          <button
            onClick={() => void loadEvaluations(true)}
            disabled={historyPending}
          >
            {words.olderEvaluations}
          </button>
        )}
      </details>
      {!error && results && (
        <button onClick={() => void saveEvaluation()} disabled={historyPending}>
          {words.saveEvaluation}
        </button>
      )}
      {historyError && <p role="alert">{words.evaluationError}</p>}
      {selected && (
        <p>
          <time dateTime={selected.result.periodStart}>
            {evaluationDate.format(new Date(selected.result.periodStart))}
          </time>
          {" – "}
          <time dateTime={selected.result.calculatedAt}>
            {evaluationDate.format(new Date(selected.result.calculatedAt))}
          </time>
        </p>
      )}
      {displayed?.policyVersion && (
        <p>
          {words.policyVersion} {number.format(displayed.policyVersion)}
        </p>
      )}
      {policies && (
        <details>
          <summary>{words.policy}</summary>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void publish(new FormData(event.currentTarget));
            }}
          >
            {factors.map((factor) => (
              <label key={factor}>
                {words.weight} · {words[factor]}
                <input
                  name={factor}
                  type="number"
                  min={0}
                  max={20}
                  required
                  defaultValue={
                    policies.versions[0]?.[factor] ?? defaults[factor]
                  }
                />
              </label>
            ))}
            <button disabled={policyPending}>{words.publish}</button>
          </form>
          <ol>
            {policies.versions.map((policy) => (
              <li key={policy.version}>
                {words.policyVersion} {number.format(policy.version)} ·{" "}
                <time dateTime={policy.effectiveAt}>
                  {new Date(policy.effectiveAt).toLocaleString(
                    language === "fa" ? "fa-IR" : "en",
                  )}
                </time>
                <ul>
                  {factors.map((factor) => (
                    <li key={factor}>
                      {words[factor]} {number.format(policy[factor])}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
          {policies.nextCursor && (
            <button onClick={() => void loadOlder()} disabled={policyPending}>
              {words.more}
            </button>
          )}
        </details>
      )}
      {policyError && <p role="alert">{words.policyError}</p>}
      {displayed?.truncated && <p>{words.truncated}</p>}
      {displayed?.rankings.length === 0 && <p>{words.empty}</p>}
      {displayed && (
        <ol>
          {displayed.rankings.map(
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
                      {number.format(displayed.weights[factor])} ={" "}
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
