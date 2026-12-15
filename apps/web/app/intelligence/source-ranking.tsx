"use client";
import { useEffect, useState } from "react";
import { archiveLink } from "../archive-link";
import { RankingTrends } from "./ranking-trends";

type Factors = { posts: number; rules: number; recency: number };
type Policy = Factors & { version: number; effectiveAt: string };
type PolicyPage = { versions: Policy[]; nextCursor: number | null };
type PopularityMetric = { total: string | null; postsWithMetric: number };
type Ranking = {
  source: { id: string; identifier: string };
  score: number;
  position: number;
  factors: Factors;
  contributions: Factors;
  evidenceObservationIds?: string[];
  popularity?: Record<"views" | "engagement", PopularityMetric>;
};

type RankingResult = {
  rankings: Ranking[];
  policyVersion: number | null;
  weights: Factors;
  truncated: boolean;
  calculatedAt: string;
  periodStart: string;
  sourceId: string | null;
  network: string | null;
  algorithmVersion: number;
  topicId?: string | null;
  policyScope?: "TOPIC" | "ORGANIZATION" | "DEFAULT";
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
    activation: "زمان فعال‌سازی (اختیاری، به وقت محلی)",
    more: "نسخه‌های قدیمی‌تر",
    policyVersion: "نسخهٔ سیاست",
    policyError: "دریافت یا انتشار سیاست ممکن نشد.",
    forbidden: "به رتبه‌بندی این سازمان دسترسی ندارید.",
    history: "تاریخچهٔ رتبه‌بندی من",
    saveEvaluation: "محاسبه و ذخیرهٔ رتبه‌بندی",
    olderEvaluations: "محاسبه‌های قدیمی‌تر",
    evaluationError: "دریافت یا ذخیرهٔ سابقه ممکن نشد.",
    evaluationEmpty: "سابقهٔ قابل مشاهده‌ای وجود ندارد.",
    compare: "مقایسهٔ رتبه‌بندی‌های ذخیره‌شده",
    baseline: "مبنای مقایسه",
    compared: "رتبه‌بندی دوم",
    evaluationPeriod: "بازهٔ ارزیابی",
    algorithm: "نسخهٔ محاسبه",
    noPolicy: "وزن‌های پیش‌فرض سامانه",
    topicWeights: "وزن‌های موضوع",
    organizationWeights: "وزن‌های سازمان",
    scope: "دامنهٔ منبع",
    oneSource: "یک منبع انتخاب‌شده",
    allSources: "همهٔ منابع مجاز",
    sharedSources: "منابع مشترک",
    noOverlap: "منبع مشترکی میان دو رتبه‌بندی وجود ندارد.",
    position: "رتبه",
    difference: "تغییر نسبت به مبنا",
    nextSources: "منابع مشترک بیشتر",
    compareError: "دسترسی به یک یا هر دو رتبه‌بندی ممکن نیست.",
    evidence: "شواهد رتبه‌بندی",
    popularity: "محبوبیت بر اساس آخرین مشاهدهٔ هر مطلب",
    views: "بازدید",
    engagement: "تعامل",
    metricPosts: "مطلب دارای سنجه",
    unavailable: "ناموجود",
    observation: "مشاهدهٔ",
    differentContext:
      "وزن‌ها یا دامنهٔ این دو ارزیابی متفاوت است. تغییر امتیاز را همراه با شرایط محاسبه بررسی کنید.",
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
    activation: "Activation time (optional, local time)",
    more: "Older versions",
    policyVersion: "Policy version",
    policyError: "Could not load or publish the policy.",
    forbidden: "You cannot access rankings in this organization.",
    history: "My ranking history",
    saveEvaluation: "Calculate and save ranking",
    olderEvaluations: "Older calculations",
    evaluationError: "Could not load or save ranking history.",
    evaluationEmpty: "No ranking evaluations are available.",
    compare: "Compare saved rankings",
    baseline: "Baseline ranking",
    compared: "Second ranking",
    evaluationPeriod: "Evaluation period",
    algorithm: "Calculation version",
    noPolicy: "System default weights",
    topicWeights: "Topic weights",
    organizationWeights: "Organization weights",
    scope: "Source scope",
    oneSource: "One selected source",
    allSources: "All authorized sources",
    sharedSources: "Sources in both rankings",
    noOverlap: "The two rankings have no sources in common.",
    position: "Position",
    difference: "Change from baseline",
    nextSources: "Show more shared sources",
    compareError: "One or both rankings could not be opened.",
    evidence: "Ranking evidence",
    popularity: "Popularity from the latest observation per post",
    views: "Views",
    engagement: "Engagement",
    metricPosts: "posts with this metric",
    unavailable: "Unavailable",
    observation: "Observation",
    differentContext:
      "These evaluations use different weights or scopes. Read score changes alongside the calculation settings.",
  },
};

const factors = ["posts", "rules", "recency"] as const;
const defaults = { posts: 4, rules: 2, recency: 1 };
const evaluationTimestamp = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  fractionalSecondDigits: 3,
} satisfies Intl.DateTimeFormatOptions;

function RankingComparison({
  evaluations,
  endpoint,
  language,
}: {
  evaluations: EvaluationPage["evaluations"];
  endpoint: string;
  language: keyof typeof copy;
}) {
  const [baseline, setBaseline] = useState("");
  const [compared, setCompared] = useState("");
  const [pair, setPair] = useState<[RankingResult, RankingResult]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [limit, setLimit] = useState(25);
  const words = copy[language];
  const locale = language === "fa" ? "fa-IR" : "en";
  const number = new Intl.NumberFormat(locale);
  const delta = new Intl.NumberFormat(locale, { signDisplay: "exceptZero" });
  const timestamp = new Intl.DateTimeFormat(locale, evaluationTimestamp);

  async function compare() {
    setPending(true);
    setPair(undefined);
    setError(false);
    setLimit(25);
    async function read(id: string): Promise<Evaluation> {
      const response = await fetch(endpoint + "/" + encodeURIComponent(id), {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error();
      return response.json();
    }
    try {
      const [left, right] = await Promise.all([read(baseline), read(compared)]);
      setPair([left.result, right.result]);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  const otherSources = new Map(
    pair?.[1].rankings.map((row) => [row.source.id, row]),
  );
  const shared =
    pair?.[0].rankings.filter((row) => otherSources.has(row.source.id)) ?? [];
  const contextDiffers =
    pair &&
    (pair[0].network !== pair[1].network ||
      pair[0].sourceId !== pair[1].sourceId ||
      pair[0].topicId !== pair[1].topicId ||
      pair[0].policyVersion !== pair[1].policyVersion ||
      pair[0].policyScope !== pair[1].policyScope ||
      pair[0].algorithmVersion !== pair[1].algorithmVersion ||
      factors.some(
        (factor) => pair[0].weights[factor] !== pair[1].weights[factor],
      ));
  return (
    <section aria-label={words.compare}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void compare();
        }}
      >
        {(
          [
            ["baseline", baseline, setBaseline, compared],
            ["compared", compared, setCompared, baseline],
          ] as const
        ).map(([label, value, setValue, other]) => (
          <label key={label}>
            {words[label]}
            <select
              value={value}
              required
              disabled={pending}
              onChange={(event) => {
                setValue(event.target.value);
                setPair(undefined);
                setError(false);
              }}
            >
              <option value=""></option>
              {evaluations.map(({ id, calculatedAt }) => (
                <option key={id} value={id} disabled={id === other}>
                  {timestamp.format(new Date(calculatedAt))}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button
          disabled={pending || !baseline || !compared || baseline === compared}
        >
          {words.compare}
        </button>
      </form>
      {pending && <p role="status">{words.loading}</p>}
      {error && <p role="alert">{words.compareError}</p>}
      {pair && (
        <>
          <table>
            <caption>{words.evaluationPeriod}</caption>
            <thead>
              <tr>
                <td></td>
                <th scope="col">{words.baseline}</th>
                <th scope="col">{words.compared}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{words.evaluationPeriod}</th>
                {pair.map((result, index) => (
                  <td key={index}>
                    <time dateTime={result.periodStart}>
                      {timestamp.format(new Date(result.periodStart))}
                    </time>
                    {" – "}
                    <time dateTime={result.calculatedAt}>
                      {timestamp.format(new Date(result.calculatedAt))}
                    </time>
                    {result.truncated && <p>{words.truncated}</p>}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">{words.policyVersion}</th>
                {pair.map((result, index) => (
                  <td key={index}>
                    {result.policyVersion === null
                      ? words.noPolicy
                      : number.format(result.policyVersion)}
                    {result.policyScope === "TOPIC" &&
                      " · " + words.topicWeights}
                    {result.policyScope === "ORGANIZATION" &&
                      " · " + words.organizationWeights}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">{words.algorithm}</th>
                {pair.map((result, index) => (
                  <td key={index}>{number.format(result.algorithmVersion)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">{words.network}</th>
                {pair.map((result, index) => (
                  <td key={index}>{result.network ?? words.allNetworks}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">{words.scope}</th>
                {pair.map((result, index) => (
                  <td key={index}>
                    {result.sourceId ? words.oneSource : words.allSources}
                  </td>
                ))}
              </tr>
              {factors.map((factor) => (
                <tr key={factor}>
                  <th scope="row">
                    {words.weight} · {words[factor]}
                  </th>
                  {pair.map((result, index) => (
                    <td key={index}>{number.format(result.weights[factor])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {contextDiffers && <p>{words.differentContext}</p>}
          {shared.length === 0 ? (
            <p>{words.noOverlap}</p>
          ) : (
            <table>
              <caption>{words.sharedSources}</caption>
              <thead>
                <tr>
                  <td></td>
                  <th scope="col">{words.baseline}</th>
                  <th scope="col">{words.compared}</th>
                  <th scope="col">{words.difference}</th>
                </tr>
              </thead>
              <tbody>
                {shared.slice(0, limit).map((left) => {
                  const right = otherSources.get(left.source.id);
                  if (!right) return null;
                  return (
                    <tr key={left.source.id}>
                      <th scope="row">
                        <bdi>{right.source.identifier}</bdi>
                      </th>
                      <td>
                        {words.position} {number.format(left.position)}
                        <br />
                        {words.score} {number.format(left.score)}
                      </td>
                      <td>
                        {words.position} {number.format(right.position)}
                        <br />
                        {words.score} {number.format(right.score)}
                      </td>
                      <td>
                        {words.position}{" "}
                        <bdi>
                          {delta.format(right.position - left.position)}
                        </bdi>
                        <br />
                        {words.score}{" "}
                        <bdi>{delta.format(right.score - left.score)}</bdi>
                        <ul>
                          {factors.map((factor) => (
                            <li key={factor}>
                              {words[factor]}{" "}
                              <bdi>
                                {delta.format(
                                  right.contributions[factor] -
                                    left.contributions[factor],
                                )}
                              </bdi>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {shared.length > limit && (
            <button onClick={() => setLimit((value) => value + 25)}>
              {words.nextSources}
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function SourceRanking({
  organizationId,
  topicId,
  language: topicLanguage,
  days,
}: {
  organizationId: string;
  topicId?: string;
  language?: "fa" | "en";
  days?: string;
}) {
  const [preferredLanguage, setLanguage] = useState<"fa" | "en">("fa");
  const language = topicLanguage ?? preferredLanguage;
  const topicTitle = language === "fa" ? "رتبه‌بندی موضوع" : "Topic ranking";
  const topicSummary =
    language === "fa"
      ? "بر پایهٔ مشاهده‌های مجاز منطبق با قواعد این موضوع"
      : "Based on authorized observations matched by this topic’s rules";
  const topicPolicy =
    language === "fa" ? "سیاست رتبه‌بندی موضوع" : "Topic ranking policy";
  const [request, setRequest] = useState({ query: "" });
  const [results, setResults] = useState<RankingResult>();
  const [error, setError] = useState<false | "error" | "forbidden">(false);
  const words = copy[language];
  const Container = topicId ? "section" : "main";
  const Heading = topicId ? "h4" : "h1";
  const number = new Intl.NumberFormat(language === "fa" ? "fa-IR" : "en");
  const endpoint =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/intelligence";
  const [policies, setPolicies] = useState<PolicyPage>();
  const [policyError, setPolicyError] = useState(false);
  const [policyPending, setPolicyPending] = useState(false);
  const [history, setHistory] = useState<EvaluationPage>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selected, setSelected] = useState<Evaluation>();
  const [historyPending, setHistoryPending] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const evaluationEndpoint = endpoint + "/ranking-evaluations";
  const rankingQuery = new URLSearchParams(request.query);
  if (topicId) rankingQuery.set("topicId", topicId);
  if (days && !rankingQuery.has("days")) rankingQuery.set("days", days);
  const queryString = rankingQuery.toString();
  const displayed = selected?.result ?? results;
  const evaluationDate = new Intl.DateTimeFormat(
    language === "fa" ? "fa-IR" : "en",
    evaluationTimestamp,
  );

  async function loadEvaluations(older = false) {
    if (historyPending) return;
    if (older && !history?.nextCursor) return;
    setHistoryError(false);
    setHistoryPending(true);
    if (!older) {
      setHistory(undefined);
      setSelected(undefined);
    }
    try {
      const query = new URLSearchParams();
      if (topicId) query.set("topicId", topicId);
      if (older && history?.nextCursor) query.set("before", history.nextCursor);
      const response = await fetch(evaluationEndpoint + "?" + query, {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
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
        { cache: "no-store", signal: AbortSignal.timeout(10_000) },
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
    setSelected(undefined);
    try {
      const response = await fetch(evaluationEndpoint + "?" + queryString, {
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
  const policyQuery = new URLSearchParams(topicId ? { topicId } : {});
  const policyURL = policyEndpoint + "?" + policyQuery;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(policyURL, { signal: controller.signal, cache: "no-store" })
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
  }, [policyURL]);

  async function publish(data: FormData) {
    setPolicyError(false);
    setPolicyPending(true);
    try {
      const weights = Object.fromEntries(
        factors.map((key) => [key, Number(data.get(key))]),
      );
      const activation = data.get("effectiveAt");
      const effectiveAt =
        typeof activation === "string" && activation
          ? new Date(activation).toISOString()
          : undefined;
      const response = await fetch(policyEndpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...weights, topicId, effectiveAt }),
      });
      if (!response.ok) throw new Error();
      const page = await fetch(policyURL, { cache: "no-store" });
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
      policyQuery.set("before", String(policies.nextCursor));
      const response = await fetch(policyEndpoint + "?" + policyQuery, {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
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
    void fetch(endpoint + "/rankings?" + queryString, {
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
  }, [endpoint, queryString, request]);
  return (
    <Container
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
      aria-label={topicId ? topicTitle : undefined}
    >
      <Heading>{topicId ? topicTitle : words.title}</Heading>
      <p>{topicId ? topicSummary : words.summary}</p>
      {!topicLanguage && (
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
      )}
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
            defaultValue={days ?? 30}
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
          const open = event.currentTarget.open;
          setHistoryOpen(open);
          if (open) void loadEvaluations();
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
        {historyOpen && history && history.evaluations.length >= 2 && (
          <RankingComparison
            evaluations={history.evaluations}
            endpoint={evaluationEndpoint}
            language={language}
          />
        )}
        {historyOpen && history && history.evaluations.length >= 2 && (
          <RankingTrends
            evaluations={history.evaluations}
            endpoint={evaluationEndpoint}
            language={language}
          />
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
          {displayed.policyScope === "TOPIC" && " · " + words.topicWeights}
          {displayed.policyScope === "ORGANIZATION" &&
            " · " + words.organizationWeights}
        </p>
      )}
      {policies && (
        <details>
          <summary>{topicId ? topicPolicy : words.policy}</summary>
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
            <label>
              {words.activation}
              <input name="effectiveAt" type="datetime-local" />
            </label>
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
            ({
              source,
              score,
              factors: counts,
              contributions,
              evidenceObservationIds,
              popularity,
            }) => (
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
                {popularity && (
                  <details>
                    <summary>{words.popularity}</summary>
                    <dl>
                      {(["views", "engagement"] as const).map((metric) => (
                        <div key={metric}>
                          <dt>{words[metric]}</dt>
                          <dd>
                            {popularity[metric].total === null
                              ? words.unavailable
                              : number.format(
                                  BigInt(popularity[metric].total),
                                ) +
                                " · " +
                                number.format(
                                  popularity[metric].postsWithMetric,
                                ) +
                                " " +
                                words.metricPosts}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                )}
                {!!evidenceObservationIds?.length && (
                  <details>
                    <summary>{words.evidence}</summary>
                    <ol>
                      {evidenceObservationIds.map((id, index) => (
                        <li key={id}>
                          <a
                            href={
                              "/intelligence/" +
                              encodeURIComponent(organizationId) +
                              "/observations/" +
                              encodeURIComponent(id)
                            }
                          >
                            {words.observation} {number.format(index + 1)}
                          </a>
                          {" · "}
                          <a
                            href={archiveLink(organizationId, language, {
                              observation: id,
                              topicId: displayed.topicId ?? topicId,
                              source: source.id,
                              provider: displayed.network ?? undefined,
                            })}
                          >
                            {language === "fa"
                              ? "نمایش مشاهده در بایگانی"
                              : "Open observation in archive"}
                          </a>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </li>
            ),
          )}
        </ol>
      )}
    </Container>
  );
}
