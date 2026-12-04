"use client";
import Link from "next/link";
import { useState } from "react";

type Job = {
  id: string;
  source?: string;
  sourceId?: string;
  status: keyof typeof text;
  kind:
    | "MATCH_OBSERVATION"
    | "COLLECT_METADATA"
    | "GENERATE_WORKLOAD"
    | "RECONCILE_STORAGE";
  attempts?: number;
  createdAt: string;
};
const text = {
  QUEUED: "در صف",
  RUNNING: "در حال اجرا",
  CANCELLED: "لغوشده",
  PENDING: "در انتظار پردازش",
  COMPLETED: "پردازش شده",
  FAILED: "ناموفق",
};
const dateFormat = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function MonitoringJobs({ organizationId }: { organizationId: string }) {
  const [results, setResults] = useState<Job[]>();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  async function load() {
    setPending(true);
    setError(false);
    try {
      const response = await fetch(
        "/api/v1/organizations/" + organizationId + "/monitoring-jobs",
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error();
      setResults(await response.json());
    } catch {
      setResults(undefined);
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <section aria-labelledby="job-center">
      <h2 id="job-center">مرکز کارهای پایش</h2>
      <button type="button" disabled={pending} onClick={() => void load()}>
        دریافت وضعیت پردازش
      </button>
      {pending && <p role="status">در حال دریافت…</p>}
      {error && <p role="alert">دریافت وضعیت ممکن نشد.</p>}
      {results?.length === 0 && (
        <p>پردازشی برای منابع متعلق به شما ثبت نشده است.</p>
      )}
      {results && results.length > 0 && (
        <ul>
          {results.map((job) => (
            <li key={job.id}>
              {job.kind === "GENERATE_WORKLOAD" ? (
                <Link href={"/reports/" + organizationId}>گزارش حجم کار</Link>
              ) : job.kind === "RECONCILE_STORAGE" ? (
                <Link href={"/storage/" + organizationId}>
                  تطبیق ذخیره‌سازی
                </Link>
              ) : (
                <>
                  <Link
                    href={"/sources/" + organizationId + "/" + job.sourceId}
                  >
                    <bdi>{job.source}</bdi>
                  </Link>{" "}
                  ·{" "}
                  {job.kind === "COLLECT_METADATA"
                    ? "گردآوری فراداده"
                    : "تطبیق مشاهده"}
                </>
              )}{" "}
              · {text[job.status]} ·{" "}
              {dateFormat.format(new Date(job.createdAt))} UTC
              {job.attempts !== undefined && (
                <span>
                  {" "}
                  · تعداد تلاش: {job.attempts.toLocaleString("fa-IR")}
                </span>
              )}
              <small dir="ltr">{job.id}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
