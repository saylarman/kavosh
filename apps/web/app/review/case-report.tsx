"use client";
import { useState } from "react";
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
