"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { archiveLink } from "../archive-link";

type Observation = {
  id: string;
  observedAt: string;
  version: {
    content: {
      publishedAt: string | null;
      source: { id: string; identifier: string; provider: string };
    };
  };
};
type Detail = {
  title: string;
  status: string;
  version: number;
  createdAt: string;
  assignedTeam: { name: string } | null;
  reviewer: string | null;
  observation: Observation | null;
  tasks: {
    id: string;
    title: string;
    completedAt: string | null;
    dueAt: string | null;
  }[];
  decisions: {
    caseVersion: number;
    toStatus: string;
    reason: string;
    createdAt: string;
  }[];
  evidence: { id: string; createdAt: string; observation: Observation }[];
  activity: { id: string; action: string; occurredAt: string }[];
};

function CaseExport({
  path,
  organizationId,
}: {
  path: string;
  organizationId: string;
}) {
  const [locale, setLocale] = useState<"fa" | "en">("fa");
  const [format, setFormat] = useState<"xlsx" | "pdf">("pdf");
  const [job, setJob] = useState<{
    id: string;
    status: string;
    exportId?: string | null;
  }>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<"denied" | "error" | "expired">();
  const [pollCycle, setPollCycle] = useState(0);
  const retry = useRef<{ signature: string; key: string }>(null);
  const endpoint =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/review-cases/reports";
  const caseId = path.slice(path.lastIndexOf("/") + 1);
  const active = job?.status === "QUEUED" || job?.status === "RUNNING";
  const jobId = job?.id;
  useEffect(() => {
    if (!active || !jobId) return;
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function poll() {
      try {
        const reply = await fetch(endpoint + "/executions", {
          cache: "no-store",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
        });
        if (request.signal.aborted) return;
        if ([401, 403, 404].includes(reply.status)) {
          setJob(undefined);
          setIssue("denied");
          return;
        }
        if (!reply.ok) throw new Error();
        const rows: { id: string; status: string; exportId?: string | null }[] =
          await reply.json();
        if (request.signal.aborted) return;
        const found = rows.find(({ id }) => id === jobId);
        if (!found) {
          setJob(undefined);
          setIssue("denied");
          return;
        }
        setJob(found);
        if (found.status === "QUEUED" || found.status === "RUNNING") {
          if (++attempts < 60) timer = setTimeout(poll, 2000);
          else setIssue("error");
        }
      } catch {
        if (!request.signal.aborted) {
          setIssue("error");
        }
      }
    }
    void poll();
    return () => {
      request.abort();
      clearTimeout(timer);
    };
  }, [active, endpoint, jobId, pollCycle]);

  async function queue() {
    setBusy(true);
    setIssue(undefined);
    setJob(undefined);
    try {
      const signature = JSON.stringify([caseId, locale, format]);
      if (retry.current?.signature !== signature)
        retry.current = { signature, key: crypto.randomUUID() };
      const reply = await fetch(endpoint + "/executions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          caseId,
          scope: "mine",
          days: 7,
          locale,
          format,
          requestKey: retry.current.key,
        }),
      });
      if ([401, 403, 404].includes(reply.status)) {
        setIssue("denied");
        return;
      }
      if (!reply.ok) throw new Error();
      setJob(await reply.json());
      retry.current = null;
    } catch {
      setIssue("error");
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    if (!job?.exportId) return;
    setBusy(true);
    setIssue(undefined);
    try {
      const url = endpoint + "/exports/" + encodeURIComponent(job.exportId);
      const grant = await fetch(url + "/grant", {
        method: "POST",
        signal: AbortSignal.timeout(15000),
      });
      if ([401, 403, 404].includes(grant.status)) {
        setIssue("denied");
        setJob(undefined);
        return;
      }
      if (grant.status === 410) {
        setIssue("expired");
        setJob(undefined);
        return;
      }
      if (!grant.ok) throw new Error();
      const { secret } = await grant.json();
      const reply = await fetch(url + "/download", {
        method: "POST",
        headers: { "x-file-grant": secret },
        signal: AbortSignal.timeout(15000),
      });
      if ([401, 403, 404].includes(reply.status)) {
        setIssue("denied");
        setJob(undefined);
        return;
      }
      if (reply.status === 410) {
        setIssue("expired");
        setJob(undefined);
        return;
      }
      if (!reply.ok) throw new Error();
      const objectUrl = URL.createObjectURL(await reply.blob());
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = format === "pdf" ? "case.pdf" : "case.xlsx";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      setIssue("error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset>
      <legend>خروجی پرونده / Case export</legend>
      <label>
        زبان خروجی پرونده / Case export language
        <select
          value={locale}
          disabled={busy || active}
          onChange={(event) => {
            setLocale(event.target.value === "en" ? "en" : "fa");
            setJob(undefined);
          }}
        >
          <option value="fa">فارسی</option>
          <option value="en">English</option>
        </select>
      </label>
      <label>
        قالب خروجی پرونده / Case export format
        <select
          value={format}
          disabled={busy || active}
          onChange={(event) => {
            setFormat(event.target.value === "xlsx" ? "xlsx" : "pdf");
            setJob(undefined);
          }}
        >
          <option value="pdf">PDF</option>
          <option value="xlsx">XLSX</option>
        </select>
      </label>
      <button
        type="button"
        disabled={busy || active}
        onClick={() => void queue()}
      >
        درخواست خروجی پرونده
      </button>
      {job && (
        <p role="status">
          {(
            {
              QUEUED: "در صف",
              RUNNING: "در حال اجرا",
              COMPLETED: "آماده",
              FAILED: "ناموفق",
              CANCELLED: "لغوشده",
            } as Record<string, string>
          )[job.status] ?? job.status}
        </p>
      )}
      {job?.status === "COMPLETED" && job.exportId && (
        <button type="button" disabled={busy} onClick={() => void download()}>
          دریافت خروجی پرونده
        </button>
      )}
      {active && issue === "error" && (
        <button
          type="button"
          onClick={() => {
            setIssue(undefined);
            setPollCycle((current) => current + 1);
          }}
        >
          بررسی دوباره وضعیت خروجی
        </button>
      )}
      {issue && (
        <p role="alert">
          {issue === "denied"
            ? "خروجی در دسترس نیست."
            : issue === "expired"
              ? "مهلت دریافت خروجی پایان یافته است."
              : "انجام عملیات خروجی ممکن نشد."}
        </p>
      )}
    </fieldset>
  );
}

export function CaseReport({
  path,
  organizationId,
  statuses,
  actions,
}: {
  path: string;
  organizationId: string;
  statuses: Record<string, string>;
  actions: Record<string, string>;
}) {
  const [report, setReport] = useState<Detail>();
  const [state, setState] = useState<"loading" | "error" | "denied">();
  async function load() {
    setReport(undefined);
    setState("loading");
    try {
      const response = await fetch(path + "/report", {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        setState(
          [401, 403, 404].includes(response.status) ? "denied" : "error",
        );
        return;
      }
      setReport(await response.json());
      setState(undefined);
    } catch {
      setState("error");
    }
  }
  function date(value: string) {
    return new Date(value).toLocaleString("fa-IR");
  }
  function reference(o: Observation) {
    const { source, publishedAt } = o.version.content;
    return (
      <>
        <Link
          href={archiveLink(organizationId, "fa", {
            source: source.id,
            observation: o.id,
          })}
        >
          <bdi>
            {source.provider} · {source.identifier}
          </bdi>
        </Link>{" "}
        · مشاهده {date(o.observedAt)}{" "}
        {publishedAt && <>· انتشار {date(publishedAt)}</>}
      </>
    );
  }
  return (
    <>
      <button
        type="button"
        disabled={state === "loading"}
        aria-expanded={!!report}
        onClick={() => (report ? setReport(undefined) : void load())}
      >
        {report ? "بستن گزارش پرونده" : "گزارش همین پرونده"}
      </button>
      {state === "loading" && <p role="status">در حال دریافت گزارش…</p>}
      {(state === "denied" || state === "error") && (
        <p role="alert">
          {state === "denied"
            ? "پرونده در دسترس نیست."
            : "دریافت گزارش ممکن نشد. دوباره تلاش کنید."}
        </p>
      )}
      {report && (
        <section aria-label="گزارش اختصاصی پرونده">
          <h3>{report.title}</h3>
          <p>
            {statuses[report.status]} · نسخه{" "}
            {report.version.toLocaleString("fa-IR")} · ایجاد{" "}
            {date(report.createdAt)}
          </p>
          <p>
            تیم {report.assignedTeam?.name ?? "—"} · بازبین{" "}
            <bdi>{report.reviewer ?? "—"}</bdi>
          </p>
          <p>حداکثر ۱۰۰ مورد اخیر هر بخش در زمان دریافت گزارش</p>
          <button type="button" onClick={() => void load()}>
            به‌روزرسانی گزارش
          </button>
          <CaseExport path={path} organizationId={organizationId} />
          {report.observation && (
            <p>مشاهدهٔ اصلی {reference(report.observation)}</p>
          )}
          <h4>شواهد مجاز</h4>
          {!report.evidence.length && <p>شاهدی برای نمایش وجود ندارد.</p>}
          <ul>
            {report.evidence.map((e) => (
              <li key={e.id}>
                {reference(e.observation)} · پیوست {date(e.createdAt)}
              </li>
            ))}
          </ul>
          <h4>وظایف پرونده</h4>
          <ul>
            {report.tasks.map((t) => (
              <li key={t.id}>
                <bdi>{t.title}</bdi> ·{" "}
                {t.completedAt ? "انجام در " + date(t.completedAt) : "باز"}{" "}
                {t.dueAt && " · سررسید " + date(t.dueAt)}
              </li>
            ))}
          </ul>
          <h4>تصمیم‌ها</h4>
          <ol>
            {report.decisions.map((d) => (
              <li key={d.caseVersion}>
                {statuses[d.toStatus]} · {date(d.createdAt)}{" "}
                <bdi>{d.reason}</bdi>
              </li>
            ))}
          </ol>
          <h4>تاریخچهٔ پرونده</h4>
          <ol>
            {report.activity.map((a) => (
              <li key={a.id}>
                {actions[a.action] ?? "تغییر پرونده"} · {date(a.occurredAt)}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
