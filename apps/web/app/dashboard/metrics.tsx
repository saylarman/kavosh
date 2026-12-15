"use client";

import { useEffect, useState } from "react";
import styles from "./metrics.module.css";

type Summary = {
  connections: Record<string, number>;
  activeSources: number;
  observations: number;
  matchedObservations: number;
  collectionRuns: Record<string, number>;
  caseStatuses: Record<string, number>;
  workload: { active: number; completed: number; overdue: number };
  reports: number | null;
  analysis: number;
  registeredEvidenceBytes: number;
  aiCost: number | null;
};
type Operations = {
  api: string;
  database: string;
  redis: string | null;
  workers: string | null;
};
type Result =
  | { status: "loading" | "denied" | "error" }
  | { status: "ready"; data: Summary | Operations };

const translations = {
  fa: {
    workspace: "داشبورد پایش و بازبینی",
    platform: "داشبورد عملیات سامانه",
    scope: "دامنه",
    period: "بازهٔ گزارش",
    days: "روز",
    scopes: { mine: "شخصی", team: "تیم‌های من", all: "همهٔ منابع مجاز سازمان" },
    loading: "در حال دریافت داده‌ها…",
    denied: "برای مشاهدهٔ این داشبورد دسترسی ندارید.",
    error: "دریافت داده‌ها ممکن نشد.",
    unavailable: "در دسترس نیست",
    retry: "تلاش دوباره",
    healthy: "سالم",
    api: "API",
    database: "پایگاه داده",
    redis: "Redis",
    workers: "پردازشگرها",
    distribution: "ترکیب وظایف باز و تکمیل‌شده",
    overview: "نمای کلی پایش",
    review: "رفتن به پرونده‌ها",
    noWorkload: "در این بازه وظیفه‌ای برای نمایش وجود ندارد.",
    names: [
      "منابع فعال",
      "اتصال‌ها",
      "اتصال‌های برقرار",
      "مشاهدات",
      "مشاهدات منطبق با قوانین من",
      "اجراهای جمع‌آوری منابع من",
      "اجراهای ناموفق جمع‌آوری",
      "پرونده‌های مجاز",
      "وظایف باز من",
      "وظایف تکمیل‌شدهٔ من",
      "وظایف سررسیدگذشتهٔ من",
      "اجراهای گزارش من",
      "اجراهای تحلیل من",
      "بایت شواهد ثبت‌شده",
      "هزینهٔ هوش مصنوعی",
    ],
  },
  en: {
    workspace: "Monitoring and review dashboard",
    platform: "Platform operations dashboard",
    scope: "Scope",
    period: "Reporting period",
    days: "days",
    scopes: {
      mine: "Personal",
      team: "My teams",
      all: "All authorized organization resources",
    },
    loading: "Loading metrics…",
    denied: "You do not have access to this dashboard.",
    error: "Metrics could not be loaded.",
    unavailable: "Unavailable",
    retry: "Retry",
    healthy: "Healthy",
    api: "API",
    database: "Database",
    redis: "Redis",
    workers: "Workers",
    distribution: "Open and completed tasks",
    overview: "Monitoring overview",
    review: "Open cases workspace",
    noWorkload: "No tasks are available in this period.",
    names: [
      "Active sources",
      "Connections",
      "Connected accounts",
      "Observations",
      "Observations matched by my rules",
      "Collection runs for my sources",
      "Failed collection runs",
      "Authorized cases",
      "My open tasks",
      "My completed tasks",
      "My overdue tasks",
      "My report runs",
      "My analysis runs",
      "Registered evidence bytes",
      "AI cost",
    ],
  },
};

function sum(groups: Record<string, number>) {
  return Object.values(groups).reduce((total, count) => total + count, 0);
}

export function DashboardMetrics({
  organizationId,
}: {
  organizationId?: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [scope, setScope] = useState<"mine" | "team" | "all">("all");
  const [days, setDays] = useState("30");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result>({ status: "loading" });
  const labels = translations[language];
  const path = organizationId
    ? "/api/v1/organizations/" +
      encodeURIComponent(organizationId) +
      "/dashboard?" +
      new URLSearchParams({ scope, days })
    : "/api/v1/platform/dashboard";

  useEffect(() => {
    const request = new AbortController();
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(15_000),
    ]);
    void fetch(path, { cache: "no-store", signal })
      .then(async (reply) => {
        const next: Result = reply.ok
          ? { status: "ready", data: await reply.json() }
          : {
              status:
                reply.status === 401 || reply.status === 403
                  ? "denied"
                  : "error",
            };
        if (!request.signal.aborted) setResult(next);
      })
      .catch(() => {
        if (!request.signal.aborted) setResult({ status: "error" });
      });
    return () => request.abort();
  }, [path, revision]);

  const data = result.status === "ready" ? result.data : undefined;
  const values =
    data && "workload" in data
      ? [
          data.activeSources,
          sum(data.connections),
          data.connections.CONNECTED ?? 0,
          data.observations,
          data.matchedObservations,
          sum(data.collectionRuns),
          data.collectionRuns.FAILED ?? 0,
          sum(data.caseStatuses),
          data.workload.active,
          data.workload.completed,
          data.workload.overdue,
          data.reports,
          data.analysis,
          data.registeredEvidenceBytes,
          data.aiCost,
        ]
      : [];
  return (
    <main
      className={styles.dashboard}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <header className={styles.heading}>
        <h1>{organizationId ? labels.workspace : labels.platform}</h1>
        {organizationId && data && (
          <a href={"/review/" + encodeURIComponent(organizationId)}>
            {labels.review}
          </a>
        )}
      </header>
      <div className={styles.filters}>
        <label>
          زبان / Language{" "}
          <select
            aria-label="زبان / Language"
            value={language}
            onChange={(event) =>
              setLanguage(event.target.value === "en" ? "en" : "fa")
            }
          >
            <option value="fa">فارسی</option>
            <option value="en">English</option>
          </select>
        </label>
        {organizationId && (
          <>
            <label>
              {labels.scope}{" "}
              <select
                aria-label={labels.scope}
                value={scope}
                onChange={(event) => {
                  setResult({ status: "loading" });
                  setScope(event.target.value as typeof scope);
                }}
              >
                {Object.entries(labels.scopes).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {labels.period}{" "}
              <select
                aria-label={labels.period}
                value={days}
                onChange={(event) => {
                  setResult({ status: "loading" });
                  setDays(event.target.value);
                }}
              >
                {[7, 30, 90].map((value) => (
                  <option key={value} value={value}>
                    {value.toLocaleString(language)} {labels.days}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {result.status === "loading" && <p role="status">{labels.loading}</p>}
      {result.status === "denied" && <p role="alert">{labels.denied}</p>}
      {result.status === "error" && (
        <>
          <p role="alert">{labels.error}</p>
          <button
            onClick={() => {
              setResult({ status: "loading" });
              setRevision((value) => value + 1);
            }}
          >
            {labels.retry}
          </button>
        </>
      )}
      {data && "workload" in data && (
        <section aria-label={labels.overview} className={styles.overview}>
          <dl className={styles.metrics}>
            {labels.names.map((name, index) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  {values[index]?.toLocaleString(language) ??
                    labels.unavailable}
                </dd>
              </div>
            ))}
          </dl>
          <section aria-label={labels.distribution} className={styles.chart}>
            <h2>{labels.distribution}</h2>
            {data.workload.active + data.workload.completed === 0 ? (
              <p>{labels.noWorkload}</p>
            ) : (
              (["active", "completed"] as const).map((state, index) => (
                <div key={state} className={styles.barRow}>
                  <span>{labels.names[8 + index]}</span>
                  <meter
                    aria-label={labels.names[8 + index]}
                    min={0}
                    max={data.workload.active + data.workload.completed}
                    value={data.workload[state]}
                  />
                  <bdi>{data.workload[state].toLocaleString(language)}</bdi>
                </div>
              ))
            )}
          </section>
        </section>
      )}
      {data && "api" in data && (
        <dl className={styles.metrics}>
          {(["api", "database", "redis", "workers"] as const).map((key) => (
            <div key={key}>
              <dt>{labels[key]}</dt>
              <dd>
                {data[key] === "healthy" ? labels.healthy : labels.unavailable}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </main>
  );
}
