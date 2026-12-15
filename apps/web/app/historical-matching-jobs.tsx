"use client";

import { useEffect, useRef, useState } from "react";

type Job = {
  id: string;
  from: string;
  through: string;
  version: number;
  processed: number;
  selectedCount?: number | null;
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  evaluated: number | null;
  matched: number | null;
  inserted: number | null;
  failureCode: string | null;
};

type Quota = {
  active: number;
  running: number;
  activeLimit: number;
  runningLimit: number;
  selectedPerJobLimit: number;
  selectedActiveLimit: number;
  selectedReserved: number;
  version: number;
  history: {
    date: string;
    jobs: number;
    selected: number;
    processed: number;
    reserved: number;
  }[];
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
    limits: "حداکثر ۹۰ روز و ۵۰۰۰ مشاهده",
    error: "انجام درخواست ممکن نشد.",
    denied: "دسترسی به بازپردازش وجود ندارد.",
    range: "بازهٔ معتبر تا ۹۰ روز انتخاب کنید.",
    volume: "تعداد مشاهده‌ها از سقف هر بازپردازش بیشتر است.",
    evaluated: "بررسی‌شده",
    progress: "پیشرفت ذخیره‌شده",
    quota: "سهمیهٔ بازپردازش سازمان",
    activeQuota: "کارهای فعال شامل در صف و در حال اجرا",
    runningQuota: "کارهای در حال اجرا",
    selectedPerJob: "حداکثر مشاهده در هر بازپردازش",
    selectedActive: "سقف مشاهده‌های رزروشدهٔ سازمان",
    reserved: "رزروشده",
    selected: "انتخاب‌شده",
    processed: "پردازش‌شده",
    jobs: "کارها",
    selectionHistory: "سابقهٔ روزانهٔ مصرف، ۳۰ روز (UTC)",
    noSelectionHistory: "در ۳۰ روز گذشته بازپردازشی ثبت نشده است.",
    saveQuota: "ذخیرهٔ سهمیه",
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
    limits: "Up to 90 days and 5,000 observations",
    error: "The request could not be completed.",
    denied: "You do not have access to reprocessing.",
    range: "Choose a valid range of up to 90 days.",
    volume: "The observation count exceeds the per-job limit.",
    evaluated: "Evaluated",
    progress: "Saved progress",
    quota: "Organization reprocessing quota",
    activeQuota: "Active jobs including queued and running",
    runningQuota: "Running jobs",
    selectedPerJob: "Maximum observations per reprocessing job",
    selectedActive: "Organization limit for reserved observations",
    reserved: "Reserved",
    selected: "Selected",
    processed: "Processed",
    jobs: "Jobs",
    selectionHistory: "Daily usage history, 30 days (UTC)",
    noSelectionHistory:
      "No reprocessing jobs were admitted in the last 30 days.",
    saveQuota: "Save quota",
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

function HistoricalQuota({
  organizationId,
  language,
  refresh,
}: {
  organizationId: string;
  language: keyof typeof copy;
  refresh: number;
}) {
  const t = copy[language];
  const format = new Intl.NumberFormat(language === "fa" ? "fa-IR" : "en");
  const dateFormat = new Intl.DateTimeFormat(
    language === "fa" ? "fa-IR" : "en-GB",
    {
      dateStyle: "medium",
      timeZone: "UTC",
    },
  );
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/saved-rules/historical-quota";
  const [quota, setQuota] = useState<Quota>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(path, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10_000),
          ]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setQuota(undefined);
          return;
        }
        if (!response.ok) throw new Error();
        const value: Quota = await response.json();
        if (!controller.signal.aborted) {
          setQuota((current) =>
            !current || value.version >= current.version ? value : current,
          );
          setFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void read();
    return () => controller.abort();
  }, [path, refresh]);

  if (!quota) return failed ? <p role="alert">{t.error}</p> : null;
  return (
    <details>
      <summary>{t.quota}</summary>
      <p>
        {t.activeQuota}{" "}
        <bdi>
          {format.format(quota.active)} / {format.format(quota.activeLimit)}
        </bdi>
      </p>
      <p>
        {t.runningQuota}{" "}
        <bdi>
          {format.format(quota.running)} / {format.format(quota.runningLimit)}
        </bdi>
      </p>
      <p>
        {t.reserved}{" "}
        <bdi>
          {format.format(quota.selectedReserved)} /{" "}
          {format.format(quota.selectedActiveLimit)}
        </bdi>
      </p>
      <form
        key={quota.version}
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setBusy(true);
          setFailed(false);
          try {
            const response = await fetch(path, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              signal: AbortSignal.timeout(10_000),
              body: JSON.stringify({
                expectedVersion: quota.version,
                activeLimit: Number(data.get("activeLimit")),
                runningLimit: Number(data.get("runningLimit")),
                selectedPerJobLimit: Number(data.get("selectedPerJobLimit")),
                selectedActiveLimit: Number(data.get("selectedActiveLimit")),
              }),
            });
            if (!response.ok) {
              if (response.status === 401 || response.status === 403)
                setQuota(undefined);
              throw new Error();
            }
            setQuota(await response.json());
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          {t.activeQuota}{" "}
          <input
            name="activeLimit"
            type="number"
            min={1}
            max={1000}
            defaultValue={quota.activeLimit}
            required
          />
        </label>
        <label>
          {t.runningQuota}{" "}
          <input
            name="runningLimit"
            type="number"
            min={1}
            max={100}
            defaultValue={quota.runningLimit}
            required
          />
        </label>
        <label>
          {t.selectedPerJob}
          <input
            name="selectedPerJobLimit"
            type="number"
            min={1}
            max={5000}
            defaultValue={quota.selectedPerJobLimit}
            required
          />
        </label>
        <label>
          {t.selectedActive}
          <input
            name="selectedActiveLimit"
            type="number"
            min={1}
            max={5000000}
            defaultValue={quota.selectedActiveLimit}
            required
          />
        </label>
        <button disabled={busy}>{t.saveQuota}</button>
      </form>
      {failed && <p role="alert">{t.error}</p>}
      <h4>{t.selectionHistory}</h4>
      {quota.history.length === 0 ? (
        <p>{t.noSelectionHistory}</p>
      ) : (
        <ul>
          {quota.history.map(
            ({ date, jobs, selected, processed, reserved }) => (
              <li key={date}>
                <time dateTime={date}>{dateFormat.format(new Date(date))}</time>
                <span>
                  {t.jobs} {format.format(jobs)} · {t.selected}{" "}
                  {format.format(selected)} · {t.processed}{" "}
                  {format.format(processed)} · {t.reserved}{" "}
                  {format.format(reserved)}
                </span>
              </li>
            ),
          )}
        </ul>
      )}
    </details>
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
  const [issue, setIssue] = useState<"denied" | "error" | "range" | "volume">();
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
      if (reply.status === 413) {
        setIssue("volume");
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
      <HistoricalQuota
        organizationId={organizationId}
        language={language}
        refresh={refresh}
      />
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
            if (reply.status === 413) {
              setIssue("volume");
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
              (job.processed > 0 || job.selectedCount != null) && (
                <>
                  {" · "}
                  {t.progress}{" "}
                  <bdi>
                    {job.processed.toLocaleString(language)}
                    {job.selectedCount != null &&
                      " / " + job.selectedCount.toLocaleString(language)}
                  </bdi>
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
