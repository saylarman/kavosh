"use client";

import { useEffect, useRef, useState } from "react";

type Job = {
  id: string;
  from: string;
  through: string;
  version: number;
  processed: number;
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  evaluated: number | null;
  matched: number | null;
  inserted: number | null;
  failureCode: string | null;
};

const copy = {
  fa: {
    cancel: "لغو اجرا",
    retry: "تلاش دوباره",
    title: "بازپردازش تاریخچه",
    from: "از (UTC)",
    through: "تا (UTC)",
    submit: "درخواست بازپردازش",
    refresh: "به‌روزرسانی",
    empty: "درخواستی ثبت نشده است.",
    limits: "حداکثر ۹۰ روز و ۱۰۰۰ مشاهده",
    error: "انجام درخواست ممکن نشد.",
    denied: "دسترسی به بازپردازش وجود ندارد.",
    range: "بازهٔ معتبر تا ۹۰ روز انتخاب کنید.",
    evaluated: "بررسی‌شده",
    progress: "پیشرفت ذخیره‌شده",
    matched: "منطبق",
    inserted: "ثبت‌شده",
    version: "نسخه",
    statuses: {
      CANCELLED: "لغوشده",
      QUEUED: "در صف",
      RUNNING: "در حال اجرا",
      SUCCEEDED: "موفق",
      FAILED: "ناموفق",
    },
  },
  en: {
    cancel: "Cancel run",
    retry: "Retry run",
    title: "Historical matching",
    from: "From (UTC)",
    through: "Through (UTC)",
    submit: "Request reprocessing",
    refresh: "Refresh",
    empty: "No requests yet.",
    limits: "Up to 90 days and 1,000 observations",
    error: "The request could not be completed.",
    denied: "You do not have access to reprocessing.",
    range: "Choose a valid range of up to 90 days.",
    evaluated: "Evaluated",
    progress: "Saved progress",
    matched: "Matched",
    inserted: "Inserted",
    version: "Version",
    statuses: {
      CANCELLED: "Cancelled",
      QUEUED: "Queued",
      RUNNING: "Running",
      SUCCEEDED: "Succeeded",
      FAILED: "Failed",
    },
  },
};

export function HistoricalMatchingJobs(props: {
  organizationId: string;
  ruleId: string;
  expectedVersion: number;
  language?: "fa" | "en";
  onFinished?: () => void;
}) {
  return (
    <JobPanel
      key={
        props.organizationId + "/" + props.ruleId + "/" + props.expectedVersion
      }
      {...props}
    />
  );
}

function JobPanel({
  organizationId,
  ruleId,
  expectedVersion,
  language = "fa",
  onFinished,
}: Parameters<typeof HistoricalMatchingJobs>[0]) {
  const t = copy[language];
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/saved-rules/" +
    encodeURIComponent(ruleId) +
    "/historical-jobs";
  const [jobs, setJobs] = useState<Job[]>();
  const [issue, setIssue] = useState<"denied" | "error" | "range">();
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const retry = useRef<{ signature: string; key: string }>(null);
  const retryKeys = useRef(new Map<string, string>());
  const active = useRef(new Set<string>());
  const callback = useRef(onFinished);
  useEffect(() => {
    callback.current = onFinished;
  }, [onFinished]);
  const lifecycle = useRef<AbortController>(null);
  useEffect(() => {
    const request = new AbortController();
    lifecycle.current = request;
    return () => request.abort();
  }, []);

  useEffect(() => {
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let checks = 0;
    async function load() {
      try {
        const reply = await fetch(path, {
          cache: "no-store",
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        if ([401, 403, 404].includes(reply.status)) {
          setJobs(undefined);
          setIssue("denied");
          active.current.clear();
          return;
        }
        if (!reply.ok) throw new Error();
        const rows: Job[] = await reply.json();
        if (request.signal.aborted) return;
        const pending = new Set(
          rows
            .filter(({ status }) => status === "QUEUED" || status === "RUNNING")
            .map(({ id }) => id),
        );
        if (
          rows.some(
            ({ id, status }) =>
              active.current.has(id) &&
              (status === "SUCCEEDED" ||
                status === "FAILED" ||
                status === "CANCELLED"),
          )
        )
          callback.current?.();
        active.current = pending;
        setJobs(rows);
        setIssue(undefined);
        if (pending.size && ++checks < 60) timer = setTimeout(load, 3000);
      } catch {
        if (!request.signal.aborted) {
          setJobs(undefined);
          setIssue("error");
        }
      }
    }
    void load();
    return () => {
      request.abort();
      clearTimeout(timer);
    };
  }, [path, refresh]);

  async function change(job: Job, action: "cancel" | "retry") {
    const signal = lifecycle.current?.signal;
    let key = retryKeys.current.get(job.id);
    if (action === "retry" && !key) {
      key = crypto.randomUUID();
      retryKeys.current.set(job.id, key);
    }
    setBusy(true);
    setIssue(undefined);
    try {
      const reply = await fetch(
        path + "/" + encodeURIComponent(job.id) + "/" + action,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal,
          body: JSON.stringify(action === "retry" ? { key } : {}),
        },
      );
      if (signal?.aborted) return;
      if ([401, 403, 404].includes(reply.status)) {
        setJobs(undefined);
        active.current.clear();
        setIssue("denied");
        setRefresh((value) => value + 1);
        return;
      }
      if (!reply.ok) throw new Error();
      retryKeys.current.delete(job.id);
      setRefresh((value) => value + 1);
    } catch {
      if (!signal?.aborted) setIssue("error");
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  return (
    <section
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
      aria-label={t.title}
    >
      <h3>{t.title}</h3>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const from = String(values.get("from"));
          const through = String(values.get("through"));
          const span = Date.parse(through) - Date.parse(from);
          if (!Number.isFinite(span) || span < 0 || span >= 90 * 86_400_000) {
            setIssue("range");
            return;
          }
          const signature = JSON.stringify([expectedVersion, from, through]);
          if (retry.current?.signature !== signature)
            retry.current = { signature, key: crypto.randomUUID() };
          const signal = lifecycle.current?.signal;
          setBusy(true);
          setIssue(undefined);
          try {
            const reply = await fetch(path, {
              method: "POST",
              headers: { "content-type": "application/json" },
              signal: signal
                ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
                : AbortSignal.timeout(15_000),
              body: JSON.stringify({
                expectedVersion,
                from,
                through,
                key: retry.current.key,
              }),
            });
            if (signal?.aborted) return;
            if ([401, 403, 404].includes(reply.status)) {
              setJobs(undefined);
              setIssue("denied");
              setRefresh((value) => value + 1);
              return;
            }
            if (!reply.ok) throw new Error();
            retry.current = null;
            setRefresh((value) => value + 1);
          } catch {
            if (!signal?.aborted) setIssue("error");
          } finally {
            if (!signal?.aborted) setBusy(false);
          }
        }}
      >
        <p>{t.limits}</p>
        <label>
          {t.from} <input name="from" type="date" required />
        </label>
        <label>
          {t.through} <input name="through" type="date" required />
        </label>
        <button disabled={busy || issue === "denied"}>{t.submit}</button>
      </form>
      <button type="button" onClick={() => setRefresh((value) => value + 1)}>
        {t.refresh}
      </button>
      {issue && <p role="alert">{t[issue]}</p>}
      {jobs?.length === 0 && <p>{t.empty}</p>}
      <ul aria-live="polite">
        {jobs?.map((job) => (
          <li key={job.id}>
            <bdi>
              {job.from.slice(0, 10)} – {job.through.slice(0, 10)}
            </bdi>
            {" · "}
            {t.version} {job.version}
            {" · "}
            {t.statuses[job.status]}
            {(job.status === "QUEUED" || job.status === "RUNNING") &&
              job.processed > 0 && (
                <>
                  {" · "}
                  {t.progress} {job.processed.toLocaleString(language)}
                </>
              )}
            {job.evaluated !== null && (
              <>
                {" · "}
                {t.evaluated} {job.evaluated}
              </>
            )}
            {job.matched !== null && (
              <>
                {" · "}
                {t.matched} {job.matched}
              </>
            )}
            {job.inserted !== null && (
              <>
                {" · "}
                {t.inserted} {job.inserted}
              </>
            )}
            {job.failureCode && (
              <>
                {" · "}
                <bdi>{job.failureCode}</bdi>
              </>
            )}
            {(job.status === "QUEUED" || job.status === "RUNNING") && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void change(job, "cancel")}
              >
                {t.cancel}
              </button>
            )}
            {(job.status === "CANCELLED" ||
              (job.status === "FAILED" &&
                (job.failureCode === "PROCESSING_ERROR" ||
                  job.failureCode === "LEASE_EXHAUSTED"))) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void change(job, "retry")}
              >
                {t.retry}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
