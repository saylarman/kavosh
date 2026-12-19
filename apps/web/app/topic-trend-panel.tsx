"use client";

import { useEffect, useState } from "react";
import { archiveLink } from "./archive-link";
import { SourceRanking } from "./intelligence/source-ranking";
import { TopicClusters } from "./intelligence/topic-clusters";

type Bucket = {
  evidenceFrom: string;
  evidenceThrough: string;
  from: string;
  observations: number;
  sources: number;
  engagement: string | null;
  engagementObservations: number;
  views: string | null;
  viewObservations: number;
};
type Trend = {
  from: string;
  through: string;
  buckets: Bucket[];
  previous: { from: string; through: string; buckets: Bucket[] };
  comparison: {
    change: Record<
      "observations" | "sources" | "views" | "engagement",
      { absolute: string | null; percentage: number | null }
    > | null;
  };
};
type Evidence = {
  next: string | null;
  entries: { id: string; excerpt: string; source: { identifier: string } }[];
};
const copy = {
  fa: {
    title: "روند موضوع",
    days: "بازهٔ روند (روز)",
    interval: "دورهٔ تجمیع",
    network: "شبکهٔ روند",
    source: "منبع روند",
    rule: "قاعدهٔ روند",
    all: "همه",
    day: "روزانه",
    week: "هفتگی از دوشنبه",
    month: "ماهانه میلادی",
    date: "آغاز دوره",
    observations: "مشاهده‌ها",
    sources: "منابع متمایز",
    engagement: "تعامل",
    views: "بازدید",
    coverage: "تعداد مشاهده‌های دارای سنجه",
    unavailable: "ناموجود",
    loading: "در حال دریافت روند…",
    empty: "مشاهده‌ای در این بازه ثبت نشده است.",
    denied: "دسترسی به روند موضوع ندارید.",
    error: "دریافت روند ممکن نشد.",
  },
  en: {
    title: "Topic trend",
    days: "Trend period (days)",
    interval: "Aggregation interval",
    network: "Trend network",
    source: "Trend source",
    rule: "Trend rule",
    all: "All",
    day: "Daily",
    week: "Weekly from Monday",
    month: "Monthly (Gregorian)",
    date: "Period start",
    observations: "Observations",
    sources: "Distinct sources",
    engagement: "Engagement",
    views: "Views",
    coverage: "Observations with a recorded metric",
    unavailable: "Unavailable",
    loading: "Loading trend…",
    empty: "No observations in this period.",
    denied: "You cannot access this topic’s trend.",
    error: "Could not load topic trend.",
  },
};

export function TopicTrendPanel(props: {
  endpoint: string;
  organizationId: string;
  topicId: string;
  sources: { id: string; identifier: string }[];
  rules: { id: string; name: string }[];
  language: "fa" | "en";
}) {
  return <TrendPanel key={props.endpoint} {...props} />;
}

function TrendPanel({
  endpoint,
  organizationId,
  topicId,
  sources,
  rules,
  language,
}: Parameters<typeof TopicTrendPanel>[0]) {
  const t = copy[language];
  const [days, setDays] = useState("30");
  const [interval, setInterval] = useState("day");
  const [filters, setFilters] = useState({ network: "", source: "", rule: "" });
  const filterQuery = new URLSearchParams(
    Object.entries(filters).filter(([, value]) => value),
  ).toString();
  const [data, setData] = useState<Trend>();
  const [bucket, setBucket] = useState<Bucket>();
  const [cursor, setCursor] = useState("");
  const [evidence, setEvidence] = useState<Evidence>();
  const [evidenceError, setEvidenceError] = useState(false);
  const [previous, setPrevious] = useState(false);
  const fa = language === "fa";
  function periodArchive(selected: Bucket, observation?: string) {
    return archiveLink(organizationId, language, {
      observation,
      topicId,
      source: filters.source,
      ruleId: filters.rule,
      provider: filters.network,
      observedStart: selected.evidenceFrom,
      observedEnd: selected.evidenceThrough,
    });
  }
  useEffect(() => {
    if (!bucket) return;
    const controller = new AbortController();
    const query = new URLSearchParams(filterQuery);
    query.set("from", bucket.evidenceFrom);
    query.set("through", bucket.evidenceThrough);
    if (cursor) query.set("after", cursor);
    void fetch(endpoint + "/evidence?" + query, {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
    })
      .then(async (reply) => {
        if (!reply.ok) throw new Error();
        const value: Evidence = await reply.json();
        if (!controller.signal.aborted) setEvidence(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setEvidence(undefined);
          setEvidenceError(true);
        }
      });
    return () => controller.abort();
  }, [bucket, endpoint, cursor, filterQuery]);
  const [issue, setIssue] = useState<"denied" | "error">();
  const locale = language === "fa" ? "fa-IR" : "en-GB";
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    calendar: "gregory",
    timeZone: "UTC",
  });
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      request.abort();
      setIssue("error");
    }, 10_000);
    async function load() {
      try {
        const query = new URLSearchParams(filterQuery);
        query.set("days", days);
        query.set("interval", interval);
        const response = await fetch(
          endpoint + (endpoint.includes("?") ? "&" : "?") + query,
          {
            cache: "no-store",
            signal: request.signal,
          },
        );
        if (request.signal.aborted) return;
        if ([401, 403, 404].includes(response.status)) setIssue("denied");
        else {
          if (!response.ok) throw new Error();
          const result = await response.json();
          if (!request.signal.aborted) setData(result);
        }
      } catch {
        if (!request.signal.aborted) setIssue("error");
      } finally {
        clearTimeout(timer);
      }
    }
    void load();
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [endpoint, days, interval, filterQuery]);

  function clear() {
    setBucket(undefined);
    setData(undefined);
    setIssue(undefined);
  }
  function metric(value: string | null, coverage: number) {
    if (value === null) return t.unavailable;
    return (
      <>
        {number.format(BigInt(value))}{" "}
        <small>
          ({t.coverage} {number.format(coverage)})
        </small>
      </>
    );
  }
  return (
    <section
      aria-label={t.title}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h3>{t.title}</h3>
      <label>
        {t.days}{" "}
        <select
          value={days}
          onChange={(event) => {
            clear();
            setDays(event.target.value);
          }}
        >
          {[7, 30, 90].map((value) => (
            <option key={value} value={value}>
              {number.format(value)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.interval}{" "}
        <select
          value={interval}
          onChange={(event) => {
            clear();
            setInterval(event.target.value);
          }}
        >
          {(["day", "week", "month"] as const).map((value) => (
            <option key={value} value={value}>
              {t[value]}
            </option>
          ))}
        </select>
      </label>
      {(
        [
          [
            "network",
            [
              ["TELEGRAM", "Telegram"],
              ["INSTAGRAM", "Instagram"],
            ],
          ],
          ["source", sources.map(({ id, identifier }) => [id, identifier])],
          ["rule", rules.map(({ id, name }) => [id, name])],
        ] as const
      ).map(([field, options]) => (
        <label key={field}>
          {t[field]}{" "}
          <select
            value={filters[field]}
            onChange={(event) => {
              clear();
              setFilters({ ...filters, [field]: event.target.value });
            }}
          >
            <option value="">{t.all}</option>
            {options.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {issue && <p role="alert">{t[issue]}</p>}
      {!data && !issue && <p role="status">{t.loading}</p>}
      {data && (
        <>
          <p>
            <time dateTime={previous ? data.previous.from : data.from}>
              {date.format(new Date(previous ? data.previous.from : data.from))}
            </time>
            {" – "}
            <time dateTime={previous ? data.previous.through : data.through}>
              {date.format(
                new Date(previous ? data.previous.through : data.through),
              )}
            </time>
            {" UTC"}
          </p>
          <label>
            <input
              type="checkbox"
              checked={previous}
              onChange={(event) => {
                setPrevious(event.target.checked);
                setBucket(undefined);
              }}
            />
            {fa ? "نمایش دورهٔ قبلی" : "Show previous period"}
          </label>
          {data.comparison.change ? (
            <dl>
              {(
                ["observations", "sources", "views", "engagement"] as const
              ).map((metricName) => {
                const change = data.comparison.change?.[metricName];
                return (
                  <div key={metricName}>
                    <dt>{t[metricName]}</dt>
                    <dd>
                      {change?.absolute == null
                        ? t.unavailable
                        : number.format(BigInt(change.absolute))}
                      {change?.percentage != null &&
                        " (" + number.format(change.percentage) + "%)"}
                    </dd>
                  </div>
                );
              })}
            </dl>
          ) : (
            <p>{fa ? "مقایسه در دسترس نیست." : "Comparison unavailable."}</p>
          )}
          {(previous ? data.previous.buckets : data.buckets).length === 0 ? (
            <p>{t.empty}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  {(
                    [
                      "date",
                      "observations",
                      "sources",
                      "engagement",
                      "views",
                    ] as const
                  ).map((column) => (
                    <th scope="col" key={column}>
                      {t[column]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(previous ? data.previous.buckets : data.buckets).map(
                  (row) => {
                    const bucket = row;
                    return (
                      <tr key={bucket.from}>
                        <th scope="row">
                          <time dateTime={bucket.from}>
                            {date.format(new Date(bucket.from))}
                          </time>
                          <button
                            type="button"
                            onClick={() => {
                              setEvidence(undefined);
                              setEvidenceError(false);
                              setCursor("");
                              setBucket({ ...bucket });
                            }}
                          >
                            {fa ? "شواهد بازه" : "Period evidence"}
                          </button>
                        </th>
                        <td>{number.format(bucket.observations)}</td>
                        <td>{number.format(bucket.sources)}</td>
                        <td>
                          {metric(
                            bucket.engagement,
                            bucket.engagementObservations,
                          )}
                        </td>
                        <td>{metric(bucket.views, bucket.viewObservations)}</td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          )}
        </>
      )}
      <TopicClusters
        key={endpoint}
        organizationId={organizationId}
        topicId={topicId}
        endpoint={endpoint.replace(/\/trend$/u, "/clusters")}
        language={language}
      />
      {data && (
        <SourceRanking
          key={topicId + days}
          organizationId={organizationId}
          topicId={topicId}
          days={days}
          language={language}
        />
      )}
      {data && bucket && (
        <section aria-label={fa ? "شواهد بازه" : "Period evidence"}>
          {evidence && !evidenceError && (
            <a href={periodArchive(bucket)}>
              {fa ? "نمایش بازه در بایگانی" : "Open period in archive"}
            </a>
          )}
          {evidenceError ? (
            <p role="alert">{t.unavailable}</p>
          ) : !evidence ? (
            <p role="status">{t.loading}</p>
          ) : evidence.entries.length === 0 ? (
            <p>{t.empty}</p>
          ) : (
            <ul>
              {evidence.entries.map(({ id, excerpt, source }) => (
                <li key={id}>
                  <bdi>{source.identifier}</bdi>
                  <p dir="auto">{excerpt}</p>
                  <a href={periodArchive(bucket, id)}>
                    {fa
                      ? "نمایش مشاهده در بایگانی"
                      : "Open observation in archive"}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {evidence?.next && (
            <button
              type="button"
              onClick={() => {
                setCursor(evidence.next ?? "");
                setEvidence(undefined);
              }}
            >
              {fa ? "شواهد بعدی" : "Next evidence"}
            </button>
          )}
        </section>
      )}
    </section>
  );
}
