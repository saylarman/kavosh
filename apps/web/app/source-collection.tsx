"use client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Run = {
  id: string;
  trigger: string;
  status: string;
  attempts: number;
  failureCode: string | null;
  metadata: {
    title: string | null;
    description: string | null;
    memberCount?: number | null;
    posts?: number;
    hasMore?: boolean;
    continuationQueued?: boolean;
  } | null;
};
type Collection = {
  capabilities: { incremental?: boolean };
  canManage: boolean;
  recoveryRunId?: string | null;
  schedule: {
    intervalMinutes: number;
    enabled: boolean;
    nextAt: string;
  } | null;
  runs: Run[];
};
const states: Record<string, string> = {
  QUEUED: "در انتظار",
  RUNNING: "در حال اجرا",
  COMPLETED: "انجام‌شده",
  FAILED: "ناموفق",
  CANCELLED: "لغوشده",
};
const time = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function SourceCollection({ endpoint }: { endpoint: string }) {
  const [data, setData] = useState<Collection>();
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        setData(await response.json());
      } catch {
        if (!controller.signal.aborted)
          setMessage("دریافت تاریخچهٔ گردآوری ممکن نشد.");
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, revision]);

  async function mutate(path: string, method: string, body?: object) {
    setPending(true);
    setMessage("");
    try {
      const response = await fetch(endpoint + path, {
        method,
        headers: { "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) throw new Error();
      setMessage(
        path === "/runs" || path.endsWith("/restart-traversal")
          ? "درخواست در صف پایدار ثبت شد."
          : "تغییر ثبت شد.",
      );
      setRevision((value) => value + 1);
    } catch {
      setMessage(
        "درخواست انجام نشد. دسترسی یا اجرای فعال دیگری را بررسی کنید.",
      );
    } finally {
      setPending(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void mutate("/schedule", "PUT", {
      intervalMinutes: Number(values.get("interval")),
      enabled: values.has("enabled"),
    });
  }
  return (
    <section aria-labelledby="collection-title">
      <h2 id="collection-title">
        {data?.capabilities?.incremental
          ? "گردآوری پست‌های اینستاگرام"
          : "گردآوری فرادادهٔ منبع"}
      </h2>
      <p>
        {data?.capabilities?.incremental
          ? "در هر اجرا یک صفحه از پست‌های حساب مجاز گردآوری می‌شود."
          : "عنوان و توضیح منبع از تلگرام به‌روزرسانی می‌شود. پیام‌های جدید از مسیر وب‌هوک می‌رسند."}
      </p>
      <p role="status">{message}</p>
      {data?.canManage && (
        <>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              void mutate("/runs", "POST", {
                key: crypto.randomUUID(),
                operation: data.capabilities?.incremental
                  ? "INCREMENTAL"
                  : "METADATA",
              })
            }
          >
            {data.capabilities?.incremental
              ? "درخواست گردآوری پست‌ها"
              : "درخواست به‌روزرسانی فراداده"}
          </button>
          <form onSubmit={save} key={data.schedule?.nextAt ?? "new"}>
            <label>
              فاصلهٔ گردآوری (دقیقه)
              <input
                name="interval"
                type="number"
                min={5}
                max={10080}
                required
                defaultValue={data.schedule?.intervalMinutes ?? 60}
              />
            </label>
            <label>
              <input
                name="enabled"
                type="checkbox"
                defaultChecked={data.schedule?.enabled ?? false}
              />
              فعال‌بودن زمان‌بندی
            </label>
            <button type="submit" disabled={pending}>
              ذخیرهٔ زمان‌بندی
            </button>
          </form>
        </>
      )}
      {data?.schedule?.enabled && (
        <p>نوبت بعدی: {time.format(new Date(data.schedule.nextAt))} UTC</p>
      )}
      <button type="button" onClick={() => setRevision((value) => value + 1)}>
        تازه‌سازی وضعیت اجراها
      </button>
      {data &&
        (data.runs.length === 0 ? (
          <p>اجرایی ثبت نشده است.</p>
        ) : (
          <ol>
            {data.runs.map((run) => (
              <li key={run.id}>
                <strong>{states[run.status]}</strong> ·{" "}
                {run.trigger === "MANUAL" ? "دستی" : "زمان‌بندی‌شده"} ·{" "}
                {run.attempts} تلاش
                {run.failureCode && (
                  <p>
                    کد وضعیت: <bdi>{run.failureCode}</bdi>
                  </p>
                )}
                {run.metadata?.title && <p dir="auto">{run.metadata.title}</p>}
                {run.metadata?.description && (
                  <p dir="auto">{run.metadata.description}</p>
                )}
                {run.metadata && !data.capabilities?.incremental && (
                  <p>
                    تعداد اعضای منبع:{" "}
                    {run.metadata.memberCount?.toLocaleString("fa-IR") ??
                      "در دسترس نیست"}
                  </p>
                )}
                {typeof run.metadata?.posts === "number" && (
                  <p>
                    {run.metadata.posts.toLocaleString("fa-IR")} پست بررسی شد
                    {run.metadata.continuationQueued
                      ? "، صفحهٔ بعد زمان‌بندی شد"
                      : run.metadata.hasMore
                        ? "، صفحه‌های بیشتری در دسترس است"
                        : ""}
                  </p>
                )}
                {data.canManage && run.status === "FAILED" && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      void mutate("/runs/" + run.id + "/retry", "POST")
                    }
                  >
                    اجرای دوباره
                  </button>
                )}
                {data.recoveryRunId === run.id && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      void mutate(
                        "/runs/" + run.id + "/restart-traversal",
                        "POST",
                      )
                    }
                  >
                    آغاز دوبارهٔ گردآوری از صفحهٔ اول{" "}
                    <span lang="en" dir="ltr">
                      Restart from the first page
                    </span>
                  </button>
                )}
                {data.canManage &&
                  ["QUEUED", "RUNNING"].includes(run.status) && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm("اجرای گردآوری لغو شود؟"))
                          void mutate("/runs/" + run.id + "/cancel", "POST");
                      }}
                    >
                      لغو اجرا
                    </button>
                  )}
              </li>
            ))}
          </ol>
        ))}
    </section>
  );
}
