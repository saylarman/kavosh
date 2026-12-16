"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "./monitoring-jobs.module.css";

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

export function MonitoringJobs({
  organizationId,
  standalone = false,
}: {
  organizationId: string;
  standalone?: boolean;
}) {
  const [results, setResults] = useState<{
    items: Job[];
    next: string | null;
  }>();
  const [error, setError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [pending, setPending] = useState(false);
  const [filters, setFilters] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const after = history.at(-1);
  const [language, setLanguage] = useState(0);
  const [busy, setBusy] = useState(false);
  const retryKeys = useRef(new Map<string, string>());
  const [revision, setRevision] = useState(0);
  const base = "/api/v1/organizations/" + organizationId;
  const Container = standalone ? "main" : "section";
  const Heading = standalone ? "h1" : "h2";
  const t = (fa: string, en: string) => (language ? en : fa);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setPending(true);
      try {
        const params = new URLSearchParams(filters);
        params.set("limit", "10");
        if (after) params.set("after", after);
        const response = await fetch(base + "/monitoring-jobs?" + params, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const results = await response.json();
        if (!controller.signal.aborted) {
          setResults(results);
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
  }, [base, revision, filters, after]);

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
      setActionError(true);
    } finally {
      setResults(undefined);
      setRevision((value) => value + 1);
      setBusy(false);
    }
  }

  const formatter = new Intl.DateTimeFormat(t("fa-IR", "en-GB"), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const items = !pending ? results?.items : undefined;

  return (
    <Container
      className={styles.workspace}
      aria-labelledby="job-center"
      lang={t("fa", "en")}
      dir={t("rtl", "ltr")}
    >
      <Heading id="job-center">{t("مرکز کارهای پایش", "Job Center")}</Heading>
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
        onClick={() => {
          setResults(undefined);
          setRevision((value) => value + 1);
        }}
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
      <form
        className={styles.filters}
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const selection = new URLSearchParams();
          for (const [name, value] of values) {
            if (typeof value === "string" && value.trim())
              selection.set(name, value.trim());
          }
          setResults(undefined);
          setHistory([]);
          setFilters(selection.toString());
          setRevision((value) => value + 1);
        }}
      >
        <label>
          {t("نوع", "Type")}
          <select name="kind">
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
          <select name="status">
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
          <input type="date" name="date" />
        </label>
        <label>
          {t("مسئول کار", "Job owner")}
          <select name="owner">
            <option value="">
              {t("همهٔ کارهای مجاز", "All authorized jobs")}
            </option>
            <option value="mine">{t("کارهای من", "My jobs")}</option>
            <option value="others">
              {t("کارهای مجاز دیگران", "Authorized jobs by others")}
            </option>
          </select>
        </label>
        <label>
          {t("نام منبع یا شناسهٔ کامل", "Source name or full ID")}
          <input type="search" name="q" maxLength={120} />
        </label>
        <button type="submit" disabled={pending || busy}>
          {t("اعمال فیلترها", "Apply filters")}
        </button>
      </form>
      {items?.length === 0 && <p>{t("کاری یافت نشد.", "No jobs found.")}</p>}
      {items && items.length > 0 && (
        <ul className={styles.jobs}>
          {items.map((job) => {
            const related = relatedPath(organizationId, job);
            const operation = operationFor(job);
            return (
              <li className={styles.job} key={job.kind + job.id}>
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
                {job.processed !== undefined && job.selectedCount != null && (
                  <p>
                    {t("پردازش‌شده", "Processed")} {job.processed} /{" "}
                    {job.selectedCount}
                    {job.selectedCount > 0 && (
                      <progress
                        aria-label={t("پیشرفت پردازش", "Processing progress")}
                        max={job.selectedCount}
                        value={job.processed}
                      />
                    )}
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
      )}
      <nav
        className={styles.pagination}
        aria-label={t("صفحه‌بندی کارها", "Job pagination")}
      >
        <button
          type="button"
          disabled={pending || busy || history.length === 0}
          onClick={() => {
            setResults(undefined);
            setHistory((values) => values.slice(0, -1));
          }}
        >
          {t("قبلی", "Previous")}
        </button>
        <span aria-live="polite">
          {t("صفحه", "Page")}{" "}
          {(history.length + 1).toLocaleString(t("fa-IR", "en-GB"))}
        </span>
        <button
          type="button"
          disabled={pending || busy || !results?.next}
          onClick={() => {
            const next = results?.next;
            if (next) {
              setResults(undefined);
              setHistory((values) => [...values, next]);
            }
          }}
        >
          {t("بعدی", "Next")}
        </button>
      </nav>
    </Container>
  );
}
