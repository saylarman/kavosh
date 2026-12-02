"use client";
import { useEffect, useState } from "react";

type Analysis = {
  excerpt: string;
  keywords: [string, number][];
  hashtags: string[];
  matches: { ruleId: string; version: number }[];
};

type Snapshot = { createdAt: string; result: Omit<Analysis, "matches"> };

export function ObservationAnalysis({
  organizationId,
  observationId,
}: {
  organizationId: string;
  observationId: string;
}) {
  const [result, setResult] = useState<Analysis>();
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<Snapshot>();
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const snapshotPath =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/intelligence/observations/" +
    encodeURIComponent(observationId) +
    "/snapshot";
  useEffect(() => {
    const controller = new AbortController();
    void fetch(snapshotPath, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const snapshot: Snapshot = await response.json();
        if (!controller.signal.aborted) setSaved(snapshot);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSaveError(true);
      });
    return () => controller.abort();
  }, [snapshotPath]);

  async function saveSnapshot() {
    setSaving(true);
    setSaveError(false);
    try {
      const response = await fetch(snapshotPath, { method: "POST" });
      if (!response.ok) throw new Error();
      const snapshot: Snapshot = await response.json();
      setSaved(snapshot);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    const path =
      "/api/v1/organizations/" +
      encodeURIComponent(organizationId) +
      "/intelligence/observations/" +
      encodeURIComponent(observationId);
    void fetch(path, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const analysis = await response.json();
        if (!controller.signal.aborted) setResult(analysis);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [organizationId, observationId]);
  const [mode, setMode] = useState("DETERMINISTIC");
  const runBase = snapshotPath.replace(/snapshot$/u, "run");
  const query = "?mode=" + mode;
  const runPath = runBase + query;
  const [run, setRun] = useState<{
    status: string;
    corrections?: { id: string; summary: string; reason: string }[];
    result: { excerpt?: string; summary?: string; model?: string } | null;
  }>();
  const [runError, setRunError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(runPath, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 404) {
          if (!controller.signal.aborted) setRun(undefined);
          return;
        }
        if (!response.ok) throw new Error();
        const value = await response.json();
        if (!controller.signal.aborted) setRun(value);
      } catch {
        if (!controller.signal.aborted) setRunError(true);
      }
    }
    void load();
    const timer =
      run?.status === "QUEUED" || run?.status === "RUNNING"
        ? setInterval(() => void load(), 4000)
        : undefined;
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [runPath, run?.status]);

  async function changeRun(cancel: boolean) {
    setRunError(false);
    try {
      const response = await fetch(
        runBase + (cancel ? "/cancel" : "") + query,
        {
          method: "POST",
        },
      );
      if (!response.ok) throw new Error();
      const value = await response.json();
      setRun(cancel ? { status: "CANCELLED", result: null } : value);
    } catch {
      setRunError(true);
    }
  }
  async function saveCorrection(form: HTMLFormElement) {
    setRunError(false);
    const values = new FormData(form);
    try {
      const response = await fetch(runBase + "/corrections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          summary: values.get("summary"),
          reason: values.get("reason"),
        }),
      });
      if (!response.ok) throw new Error();
      const correction = await response.json();
      setRun(
        (current) =>
          current && {
            ...current,
            corrections: [correction, ...(current.corrections ?? [])],
          },
      );
      form.reset();
    } catch {
      setRunError(true);
    }
  }
  const runStatus: Record<string, string> = {
    QUEUED: "در صف",
    RUNNING: "در حال اجرا",
    SUCCEEDED: "تکمیل شد",
    FAILED: "ناموفق",
    CANCELLED: "لغو شد",
  };
  const displayed = saved?.result ?? result;
  return (
    <main>
      <h1>تحلیل قطعی مشاهده</h1>
      {result && (
        <label>
          روش تحلیل{" "}
          <select
            value={mode}
            onChange={(event) => {
              setMode(event.target.value);
              setRun(undefined);
              setRunError(false);
            }}
          >
            <option value="DETERMINISTIC">قطعی داخلی</option>
            <option value="CLAUDE">Claude</option>
          </select>
        </label>
      )}
      {result && !run && (
        <button type="button" onClick={() => void changeRun(false)}>
          {mode === "CLAUDE"
            ? "ارسال گزیده به Claude"
            : "افزودن تحلیل قطعی به صف"}
        </button>
      )}
      {result && run && <p role="status">اجرای صف: {runStatus[run.status]}</p>}
      {result && run?.result && (
        <p dir="auto">{run.result.summary ?? run.result.excerpt}</p>
      )}
      {result && run && ["QUEUED", "RUNNING"].includes(run.status) && (
        <button type="button" onClick={() => void changeRun(true)}>
          لغو اجرای صف
        </button>
      )}
      {result && mode === "CLAUDE" && run?.status === "SUCCEEDED" && (
        <section>
          <h2>اصلاح انسانی</h2>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveCorrection(event.currentTarget);
            }}
          >
            <label>
              خلاصهٔ اصلاح‌شده{" "}
              <textarea name="summary" maxLength={2000} required />
            </label>
            <label>
              دلیل اصلاح <textarea name="reason" maxLength={1000} required />
            </label>
            <button type="submit">ثبت اصلاح</button>
          </form>
          <ol>
            {run.corrections?.map((row) => (
              <li key={row.id}>
                <p dir="auto">{row.summary}</p>
                <p dir="auto">{row.reason}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
      {runError && <p role="alert">دریافت یا تغییر وضعیت صف ممکن نشد.</p>}
      {failed && (
        <p role="alert">مشاهده در دسترس نیست یا دریافت تحلیل ممکن نشد.</p>
      )}
      {!failed && !result && <p role="status">در حال دریافت…</p>}
      {result && (
        <a
          href={
            "/review/" +
            encodeURIComponent(organizationId) +
            "?observation=" +
            encodeURIComponent(observationId)
          }
        >
          ایجاد پروندهٔ بازبینی
        </a>
      )}
      {result && (
        <button
          type="button"
          disabled={saving || Boolean(saved)}
          onClick={() => void saveSnapshot()}
        >
          ثبت نتیجهٔ تحلیل
        </button>
      )}
      {result && saved && (
        <p role="status">
          زمان ثبت: {new Date(saved.createdAt).toLocaleString("fa-IR")}
        </p>
      )}
      {saveError && <p role="alert">دریافت یا ثبت نتیجه ممکن نشد.</p>}
      {result && displayed && (
        <>
          <h2>گزیدهٔ متن</h2>
          <p dir="auto">{displayed.excerpt}</p>
          <h2>واژه‌های پرتکرار</h2>
          {displayed.keywords.length ? (
            <ul>
              {displayed.keywords.map(([word, count]) => (
                <li key={word}>
                  <bdi>{word}</bdi> · {count.toLocaleString("fa-IR")}
                </li>
              ))}
            </ul>
          ) : (
            <p>واژه‌ای یافت نشد.</p>
          )}
          <h2>هشتگ‌ها</h2>
          <p dir="auto">
            {displayed.hashtags.join(" · ") || "هشتگی یافت نشد."}
          </p>
          <p>
            تعداد قواعد مطابق: {result.matches.length.toLocaleString("fa-IR")}
          </p>
        </>
      )}
    </main>
  );
}
