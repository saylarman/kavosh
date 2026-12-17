"use client";
import {
  FieldGroups,
  WorkspaceLinks,
  WorkspaceSection,
} from "../workspace-sections";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ReportSchedules } from "./schedules";

type Report = { id: string; scopes: string[]; days: number[] };
type Saved = { id: string; name: string; scope: string; days: number };
type Workbook = {
  id: string;
  scope: string;
  days: number;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  format: "xlsx" | "pdf";
};
type Execution = {
  id: string;
  format: "xlsx" | "pdf";
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  attempts: number;
  scheduledFor?: string | null;
};
const executionStatus: Record<Execution["status"], string> = {
  QUEUED: "در صف",
  RUNNING: "در حال اجرا",
  COMPLETED: "آماده",
  FAILED: "ناموفق",
  CANCELLED: "لغوشده",
};
type Workload = {
  days: number;
  active: number;
  completed: number;
  overdue: number;
};
const scopes: Record<string, string> = {
  mine: "شخصی",
  team: "تیمی",
  all: "همهٔ پرونده‌های مجاز",
};

export function ReportCatalog({
  organizationId,
  initialScope,
  initialDays,
}: {
  organizationId: string;
  initialScope?: string;
  initialDays?: string;
}) {
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/review-cases";
  const [catalog, setCatalog] = useState<Report[]>();
  const [catalogRefresh, setCatalogRefresh] = useState(0);
  const [catalogError, setCatalogError] = useState<"forbidden" | "failed">();
  const [saved, setSaved] = useState<Saved[]>([]);
  const [workbooks, setWorkbooks] = useState<Workbook[]>([]);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [result, setResult] = useState<Workload>();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const pendingRequest = useRef<{ signature: string; key: string }>(null);
  const activeExecution = executions.some(
    ({ status }) => status === "QUEUED" || status === "RUNNING",
  );
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const signal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(15_000),
        ]);
        const [runs, files] = await Promise.all([
          fetch(path + "/reports/executions", {
            cache: "no-store",
            signal,
          }),
          fetch(path + "/reports/exports", {
            cache: "no-store",
            signal,
          }),
        ]);
        if (!runs.ok || !files.ok) throw new Error();
        const [nextRuns, nextFiles] = await Promise.all([
          runs.json(),
          files.json(),
        ]);
        if (!controller.signal.aborted) {
          setExecutions(nextRuns);
          setWorkbooks(nextFiles);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (activeExecution && !controller.signal.aborted)
          timer = window.setTimeout(() => void refresh(), 4000);
      }
    };
    void refresh();
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeExecution, path]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path + "/reports", {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    })
      .then(async (reply) => {
        if (reply.status === 401 || reply.status === 403) {
          if (!controller.signal.aborted) setCatalogError("forbidden");
          return;
        }
        if (!reply.ok) throw new Error();
        const items = await reply.json();
        if (!controller.signal.aborted) setCatalog(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalogError("failed");
      });
    void fetch(path + "/reports/saved", {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    })
      .then(async (reply) => {
        if (!reply.ok) throw new Error();
        const list = await reply.json();
        if (!controller.signal.aborted) setSaved(list);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [path, catalogRefresh]);
  async function changeExecution(suffix: string, input?: object) {
    setPending(true);
    setError(false);
    try {
      const reply = await fetch(path + "/reports/executions" + suffix, {
        method: "POST",
        headers: input ? { "content-type": "application/json" } : undefined,
        body: input ? JSON.stringify(input) : undefined,
      });
      if (!reply.ok) throw new Error();
      const item: Execution = await reply.json();
      setExecutions((rows) =>
        [item, ...rows.filter(({ id }) => id !== item.id)].slice(0, 30),
      );
      if (input) pendingRequest.current = null;
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  async function createWorkbook(form: HTMLFormElement) {
    const values = new FormData(form);
    setPending(true);
    setError(false);
    try {
      const reply = await fetch(path + "/reports/exports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          scope: values.get("scope"),
          days: Number(values.get("days")),
          locale: values.get("locale"),
        }),
      });
      if (!reply.ok) throw new Error();
      const item: Workbook = await reply.json();
      setWorkbooks((current) =>
        [item, ...current.filter(({ id }) => id !== item.id)].slice(0, 30),
      );
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function downloadWorkbook(id: string, format: "xlsx" | "pdf") {
    const url = path + "/reports/exports/" + encodeURIComponent(id);
    setPending(true);
    setError(false);
    try {
      const grant = await fetch(url + "/grant", { method: "POST" });
      if (grant.status === 410) {
        markWorkbookExpired(id);
        return;
      }
      if (!grant.ok) throw new Error();
      const { secret } = await grant.json();
      const reply = await fetch(url + "/download", {
        method: "POST",
        headers: { "x-file-grant": secret },
      });
      if (reply.status === 410) {
        markWorkbookExpired(id);
        return;
      }
      if (!reply.ok) throw new Error();
      const objectUrl = URL.createObjectURL(await reply.blob());
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = format === "pdf" ? "workload.pdf" : "workload.xlsx";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  function markWorkbookExpired(id: string) {
    setWorkbooks((current) =>
      current.map((item) =>
        item.id === id ? { ...item, expired: true } : item,
      ),
    );
  }
  async function save(form: HTMLFormElement) {
    const values = new FormData(form);
    const name = String(values.get("name") ?? "").trim();
    if (!name) return;
    setPending(true);
    setError(false);
    try {
      const reply = await fetch(path + "/reports/saved", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          scope: values.get("scope"),
          days: Number(values.get("days")),
        }),
      });
      if (!reply.ok) throw new Error();
      const item = await reply.json();
      setSaved((current) => [
        item,
        ...current.filter(({ id }) => id !== item.id),
      ]);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void preview(String(values.get("scope")), Number(values.get("days")));
  }

  async function preview(scope: string, days: number) {
    const query = new URLSearchParams({ scope, days: String(days) });
    setPending(true);
    setError(false);
    setResult(undefined);
    try {
      const reply = await fetch(path + "/workload?" + query, {
        cache: "no-store",
      });
      if (!reply.ok) throw new Error();
      setResult(await reply.json());
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <main>
      <h1>گزارش‌ها</h1>
      <WorkspaceLinks
        label="بخش‌های گزارش"
        items={[
          ...(catalog?.length
            ? [{ id: "report-config", label: "پیکربندی و پیش‌نمایش" }]
            : []),
          ...(saved.length
            ? [{ id: "report-saved", label: "تنظیمات ذخیره‌شده" }]
            : []),
          ...(executions.length
            ? [{ id: "report-runs", label: "سابقهٔ اجرا" }]
            : []),
          ...(workbooks.length
            ? [{ id: "report-files", label: "فایل‌ها" }]
            : []),
          { id: "report-schedules", label: "زمان‌بندی" },
        ]}
      />
      {error && <p role="alert">دریافت گزارش ممکن نشد.</p>}
      {!catalog && !catalogError && (
        <p role="status">در حال دریافت فهرست گزارش‌ها…</p>
      )}
      {catalogError === "forbidden" && (
        <p role="alert">دسترسی به فهرست گزارش‌ها مجاز نیست.</p>
      )}
      {catalogError === "failed" && (
        <>
          <p role="alert">دریافت فهرست گزارش‌ها ممکن نشد.</p>
          <button
            type="button"
            onClick={() => {
              setCatalogError(undefined);
              setCatalogRefresh((revision) => revision + 1);
            }}
          >
            بارگیری دوبارهٔ فهرست گزارش‌ها
          </button>
        </>
      )}
      {catalog?.length ? (
        <WorkspaceSection id="report-config">
          {catalog.map((report) => (
            <section key={report.id}>
              <h2>حجم کار بازبینی</h2>
              <form onSubmit={load}>
                <FieldGroups>
                  <fieldset>
                    <legend>محدوده و پیش‌نمایش</legend>
                    <label>
                      محدودهٔ گزارش{" "}
                      <select name="scope" defaultValue={initialScope}>
                        {report.scopes.map((scope) => (
                          <option key={scope} value={scope}>
                            {scopes[scope]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      بازهٔ ایجاد وظیفه{" "}
                      <select name="days" defaultValue={initialDays}>
                        {report.days.map((days) => (
                          <option key={days} value={days}>
                            {days.toLocaleString("fa-IR")} روز
                          </option>
                        ))}
                      </select>
                    </label>
                    <button disabled={pending}>نمایش گزارش</button>
                  </fieldset>
                  <fieldset>
                    <legend>تنظیمات قابل استفادهٔ مجدد</legend>
                    <label>
                      نام گزارش <input name="name" maxLength={120} />
                    </label>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={(event) => {
                        const form = event.currentTarget.form;
                        if (form) void save(form);
                      }}
                    >
                      ذخیرهٔ تنظیمات گزارش
                    </button>
                  </fieldset>
                  <fieldset>
                    <legend>خروجی و اجرا</legend>
                    <label>
                      زبان فایل{" "}
                      <select name="locale">
                        <option value="fa">فارسی</option>
                        <option value="en">English</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={(event) => {
                        const form = event.currentTarget.form;
                        if (form) void createWorkbook(form);
                      }}
                    >
                      ساخت فایل اکسل
                    </button>
                    <label>
                      قالب اجرای پس‌زمینه{" "}
                      <select name="format">
                        <option value="xlsx">XLSX</option>
                        <option value="pdf">PDF</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={(event) => {
                        const form = event.currentTarget.form;
                        if (!form) return;
                        const values = new FormData(form);
                        const config = {
                          scope: values.get("scope"),
                          days: Number(values.get("days")),
                          locale: values.get("locale"),
                          format: values.get("format"),
                        };
                        const signature = JSON.stringify([
                          organizationId,
                          config,
                        ]);
                        if (pendingRequest.current?.signature !== signature)
                          pendingRequest.current = {
                            signature,
                            key: crypto.randomUUID(),
                          };
                        void changeExecution("", {
                          ...config,
                          requestKey: pendingRequest.current.key,
                        });
                      }}
                    >
                      درخواست اجرای گزارش
                    </button>
                  </fieldset>
                </FieldGroups>
              </form>
            </section>
          ))}
        </WorkspaceSection>
      ) : null}
      {saved.length > 0 && (
        <WorkspaceSection id="report-saved">
          <section>
            <h2>گزارش‌های ذخیره‌شده</h2>
            <ul>
              {saved.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void preview(item.scope, item.days)}
                  >
                    {item.name}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </WorkspaceSection>
      )}
      {result && (
        <dl aria-label="نتیجهٔ گزارش">
          <dt>باز</dt>
          <dd>{result.active.toLocaleString("fa-IR")}</dd>
          <dt>تکمیل‌شده</dt>
          <dd>{result.completed.toLocaleString("fa-IR")}</dd>
          <dt>سررسید گذشته</dt>
          <dd>{result.overdue.toLocaleString("fa-IR")}</dd>
        </dl>
      )}
      {executions.length > 0 && (
        <WorkspaceSection id="report-runs">
          <section>
            <h2>تاریخچهٔ اجرای گزارش</h2>
            <ul>
              {executions.map((run) => (
                <li key={run.id}>
                  {run.format.toUpperCase()} · {executionStatus[run.status]} ·{" "}
                  {run.attempts.toLocaleString("fa-IR")}
                  {run.scheduledFor && (
                    <>
                      {" "}
                      ·{" "}
                      <time dateTime={run.scheduledFor}>
                        {new Date(run.scheduledFor).toLocaleString("fa-IR")}
                      </time>
                    </>
                  )}
                  {(run.status === "QUEUED" || run.status === "RUNNING") && (
                    <button
                      disabled={pending}
                      onClick={() =>
                        void changeExecution("/" + run.id + "/cancel")
                      }
                    >
                      لغو اجرا
                    </button>
                  )}
                  {run.status === "FAILED" && (
                    <button
                      disabled={pending}
                      onClick={() =>
                        void changeExecution("/" + run.id + "/retry")
                      }
                    >
                      تلاش دوباره
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </WorkspaceSection>
      )}
      {workbooks.length > 0 && (
        <WorkspaceSection id="report-files">
          <section>
            <h2>فایل‌های گزارش</h2>
            <ul>
              {workbooks.map((item) => (
                <li key={item.id}>
                  {scopes[item.scope]}، {item.days.toLocaleString("fa-IR")} روز،{" "}
                  {new Date(item.createdAt).toLocaleString("fa-IR")}{" "}
                  {item.expired ? (
                    <span role="status">مهلت دریافت پایان یافته است.</span>
                  ) : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        void downloadWorkbook(item.id, item.format)
                      }
                    >
                      {item.format === "pdf"
                        ? "دریافت فایل PDF"
                        : "دریافت فایل اکسل"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </WorkspaceSection>
      )}
      <WorkspaceSection id="report-schedules">
        <ReportSchedules path={path} />
      </WorkspaceSection>
    </main>
  );
}
