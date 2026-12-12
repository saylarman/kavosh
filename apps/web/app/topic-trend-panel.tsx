"use client";

import { useEffect, useState } from "react";

type Bucket = {
  from: string;
  observations: number;
  sources: number;
  engagement: string | null;
  engagementObservations: number;
  views: string | null;
  viewObservations: number;
};
type Trend = { from: string; through: string; buckets: Bucket[] };

const copy = {
  fa: {
    title: "روند موضوع",
    days: "بازهٔ روند (روز)",
    interval: "دورهٔ تجمیع",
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
  language: "fa" | "en";
}) {
  return <TrendPanel key={props.endpoint} {...props} />;
}

function TrendPanel({
  endpoint,
  language,
}: Parameters<typeof TopicTrendPanel>[0]) {
  const t = copy[language];
  const [days, setDays] = useState("30");
  const [interval, setInterval] = useState("day");
  const [data, setData] = useState<Trend>();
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
        const query = new URLSearchParams({ days, interval });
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
  }, [endpoint, days, interval]);

  function clear() {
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
      {issue && <p role="alert">{t[issue]}</p>}
      {!data && !issue && <p role="status">{t.loading}</p>}
      {data && (
        <>
          <p>
            <time dateTime={data.from}>{date.format(new Date(data.from))}</time>
            {" – "}
            <time dateTime={data.through}>
              {date.format(new Date(data.through))}
            </time>
            {" UTC"}
          </p>
          {data.buckets.length === 0 ? (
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
                {data.buckets.map((bucket) => (
                  <tr key={bucket.from}>
                    <th scope="row">
                      <time dateTime={bucket.from}>
                        {date.format(new Date(bucket.from))}
                      </time>
                    </th>
                    <td>{number.format(bucket.observations)}</td>
                    <td>{number.format(bucket.sources)}</td>
                    <td>
                      {metric(bucket.engagement, bucket.engagementObservations)}
                    </td>
                    <td>{metric(bucket.views, bucket.viewObservations)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
