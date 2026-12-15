"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const kinds = {
  MATCH_OBSERVATION: ["تطبیق مشاهده", "Observation matching"],
  COLLECT_METADATA: ["گردآوری", "Collection"],
  HISTORICAL_MATCHING: ["تطبیق تاریخی", "Historical matching"],
  ANALYZE_OBSERVATION: ["تحلیل مشاهده", "Observation analysis"],
  GENERATE_WORKLOAD: ["گزارش حجم کار", "Workload report"],
  RECONCILE_STORAGE: ["تطبیق ذخیره‌سازی", "Storage reconciliation"],
} as const;

const statuses: Record<string, readonly [string, string]> = {
  QUEUED: ["در صف", "Queued"],
  RUNNING: ["در حال اجرا", "Running"],
  CANCELLED: ["لغوشده", "Cancelled"],
  PENDING: ["در انتظار پردازش", "Pending"],
  COMPLETED: ["پردازش شده", "Completed"],
  SUCCEEDED: ["موفق", "Succeeded"],
  FAILED: ["ناموفق", "Failed"],
};

type Job = {
  id: string;
  source?: string;
  sourceId?: string;
  ruleId?: string;
  status: string;
  kind: keyof typeof kinds;
  attempts?: number;
  createdAt: string;
  finishedAt?: string | null;
  failureCode?: string | null;
  processed?: number;
  selectedCount?: number | null;
  correlationId?: string;
  observationId?: string;
  mode?: "DETERMINISTIC" | "CLAUDE";
  generation?: number;
  canCancel?: boolean;
};

function operationFor(job: Job) {
  const active = job.status === "QUEUED" || job.status === "RUNNING";
  const failed = job.status === "FAILED";
  const cancelled = job.status === "CANCELLED";
  const action = active ? "cancel" : "retry";
  switch (job.kind) {
    case "HISTORICAL_MATCHING":
      if (
        job.ruleId &&
        (active ||
          cancelled ||
          (failed &&
            ["PROCESSING_ERROR", "LEASE_EXHAUSTED"].includes(
              job.failureCode ?? "",
            )))
      )
        return {
          action,
          path:
            "/saved-rules/" +
            job.ruleId +
            "/historical-jobs/" +
            job.id +
            "/" +
            action,
        };
      return;
    case "COLLECT_METADATA":
      if (job.sourceId && ((active && job.canCancel) || failed))
        return {
          action,
          path:
            "/sources/" +
            job.sourceId +
            "/collection/runs/" +
            job.id +
            "/" +
            action,
        };
      return;
    case "GENERATE_WORKLOAD":
      if (active || failed)
        return {
          action,
          path: "/review-cases/reports/executions/" + job.id + "/" + action,
        };
      return;
    case "RECONCILE_STORAGE":
      if (job.generation !== undefined && (active || failed || cancelled))
        return {
          action,
          path: "/storage/reconciliation/runs/" + job.id + "/" + action,
          generation: job.generation,
        };
      return;
    case "ANALYZE_OBSERVATION":
      if (active && job.observationId && job.mode)
        return {
          action,
          path:
            "/intelligence/observations/" +
            job.observationId +
            "/run/cancel?mode=" +
            job.mode,
        };
      return;
  }
}

function relatedPath(organizationId: string, job: Job) {
  if (job.sourceId) return "/sources/" + organizationId + "/" + job.sourceId;
  if (job.kind === "GENERATE_WORKLOAD") return "/reports/" + organizationId;
  if (job.kind === "RECONCILE_STORAGE") return "/storage/" + organizationId;
  if (job.kind === "ANALYZE_OBSERVATION")
    return "/intelligence/" + organizationId;
}

export function MonitoringJobs({ organizationId }: { organizationId: string }) {
  const [results, setResults] = useState<Job[]>();
  const [error, setError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [pending, setPending] = useState(false);
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [date, setDate] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [language, setLanguage] = useState(0);
  const [busy, setBusy] = useState(false);
  const retryKeys = useRef(new Map<string, string>());
  const [revision, setRevision] = useState(0);
  const base = "/api/v1/organizations/" + organizationId;
  const t = (fa: string, en: string) => (language ? en : fa);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setPending(true);
      try {
        const response = await fetch(base + "/monitoring-jobs", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const results: Job[] = await response.json();
        if (!controller.signal.aborted) {
          setResults(results);
          setPage(0);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setResults(undefined);
          setError(true);
        }
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [base, revision]);

  async function operate(
    job: Job,
    operation: NonNullable<ReturnType<typeof operationFor>>,
  ) {
    let key = retryKeys.current.get(job.id);
    const historicalRetry =
      job.kind === "HISTORICAL_MATCHING" && operation.action === "retry";
    if (historicalRetry && !key) {
      key = crypto.randomUUID();
      retryKeys.current.set(job.id, key);
    }
    setBusy(true);
    setActionError(false);
    try {
      const response = await fetch(base + operation.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          historicalRetry ? { key } : { generation: operation.generation },
        ),
      });
      if (!response.ok) throw new Error();
      retryKeys.current.delete(job.id);
    } catch {
      setResults(undefined);
      setActionError(true);
    } finally {
      setRevision((value) => value + 1);
      setBusy(false);
    }
  }

  const filtered = results?.filter(
    (job) =>
      (!kind || job.kind === kind) &&
      (!status || job.status === status) &&
      (!date || job.createdAt.slice(0, 10) === date) &&
      [job.id, job.source, job.correlationId].some((value) =>
        value?.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
      ),
  );
  const formatter = new Intl.DateTimeFormat(t("fa-IR", "en-GB"), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const pageSize = 10;

  return (
    <section
      aria-labelledby="job-center"
      lang={t("fa", "en")}
      dir={t("rtl", "ltr")}
    >
      <h2 id="job-center">{t("مرکز کارهای پایش", "Job Center")}</h2>
      <label>
        {t("زبان", "Language")}
        <select
          value={language}
          onChange={(event) => setLanguage(Number(event.target.value))}
        >
          <option value="0">فارسی</option>
          <option value="1">English</option>
        </select>
      </label>
      <button
        type="button"
        disabled={pending || busy}
        onClick={() => setRevision((value) => value + 1)}
      >
        {t("دریافت وضعیت پردازش", "Refresh job status")}
      </button>
      {pending && <p role="status">{t("در حال دریافت…", "Loading jobs…")}</p>}
      {(error || actionError) && (
        <p role="alert">
          {error
            ? t("دریافت وضعیت ممکن نشد.", "Could not load jobs.")
            : t("انجام عملیات ممکن نشد.", "Could not complete the action.")}
        </p>
      )}
      {results && (
        <>
          <p>
            {t("حداکثر ۵۰ کار اخیر مجاز", "Up to 50 recent authorized jobs")}
          </p>
          <label>
            {t("نوع", "Type")}
            <select
              value={kind}
              onChange={(event) => {
                setKind(event.target.value);
                setPage(0);
              }}
            >
              <option value="">{t("همه", "All")}</option>
              {Object.entries(kinds).map(([key, words]) => (
                <option key={key} value={key}>
                  {words[language]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("وضعیت", "Status")}
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(0);
              }}
            >
              <option value="">{t("همه", "All")}</option>
              {Object.entries(statuses).map(([key, words]) => (
                <option key={key} value={key}>
                  {words[language]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("تاریخ ایجاد (UTC)", "Creation date (UTC)")}
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setPage(0);
              }}
            />
          </label>
          <label>
            {t("جست‌وجوی منبع یا شناسه", "Search source or ID")}
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
            />
          </label>
        </>
      )}
      {filtered?.length === 0 && <p>{t("کاری یافت نشد.", "No jobs found.")}</p>}
      {filtered && filtered.length > 0 && (
        <>
          <p role="status">
            {filtered.length} {t("کار", "jobs")}
          </p>
          <ul>
            {filtered
              .slice(page * pageSize, (page + 1) * pageSize)
              .map((job) => {
                const related = relatedPath(organizationId, job);
                const operation = operationFor(job);
                return (
                  <li key={job.kind + job.id}>
                    <strong>{kinds[job.kind][language]}</strong>
                    {" · "}
                    {statuses[job.status]?.[language] ?? job.status}
                    {" · "}
                    <time dateTime={job.createdAt}>
                      {formatter.format(new Date(job.createdAt))} UTC
                    </time>
                    {related && (
                      <p>
                        <Link href={related}>
                          {job.source ?? t("منبع مرتبط", "Related resource")}
                        </Link>
                      </p>
                    )}
                    {job.processed !== undefined &&
                      job.selectedCount != null && (
                        <p>
                          {t("پردازش‌شده", "Processed")} {job.processed} /{" "}
                          {job.selectedCount}
                        </p>
                      )}
                    <details>
                      <summary>{t("جزئیات", "Details")}</summary>
                      <dl>
                        <dt>{t("شناسه", "ID")}</dt>
                        <dd>
                          <bdi>{job.id}</bdi>
                        </dd>
                        {job.attempts !== undefined && (
                          <>
                            <dt>{t("تلاش‌ها", "Attempts")}</dt>
                            <dd>{job.attempts}</dd>
                          </>
                        )}
                        {job.finishedAt && (
                          <>
                            <dt>{t("پایان", "Finished")}</dt>
                            <dd>
                              <time dateTime={job.finishedAt}>
                                {formatter.format(new Date(job.finishedAt))} UTC
                              </time>
                            </dd>
                          </>
                        )}
                        {job.failureCode && (
                          <>
                            <dt>{t("خطا", "Failure")}</dt>
                            <dd>
                              <bdi>{job.failureCode}</bdi>
                            </dd>
                          </>
                        )}
                        {job.correlationId && (
                          <>
                            <dt>{t("شناسه پیگیری", "Correlation ID")}</dt>
                            <dd>
                              <bdi>{job.correlationId}</bdi>
                            </dd>
                          </>
                        )}
                      </dl>
                    </details>
                    {operation && (
                      <button
                        type="button"
                        disabled={busy || pending}
                        onClick={() => void operate(job, operation)}
                      >
                        {operation.action === "cancel"
                          ? t("لغو کار", "Cancel job")
                          : t("تلاش مجدد", "Retry job")}
                      </button>
                    )}
                  </li>
                );
              })}
          </ul>
          <button
            type="button"
            disabled={page === 0}
            onClick={() => setPage((value) => value - 1)}
          >
            {t("قبلی", "Previous")}
          </button>
          <button
            type="button"
            disabled={(page + 1) * pageSize >= filtered.length}
            onClick={() => setPage((value) => value + 1)}
          >
            {t("بعدی", "Next")}
          </button>
        </>
      )}
    </section>
  );
}
