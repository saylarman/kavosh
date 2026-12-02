"use client";
import { useState } from "react";

type Job = {
  id: string;
  source: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  createdAt: string;
};
const text = {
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
      <h2 id="job-center">وضعیت پردازش تطبیق</h2>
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
              <bdi>{job.source}</bdi> · {text[job.status]} ·{" "}
              {dateFormat.format(new Date(job.createdAt))} UTC
              <small dir="ltr">{job.id}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
