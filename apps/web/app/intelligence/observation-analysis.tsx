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
  const displayed = saved?.result ?? result;
  return (
    <main>
      <h1>تحلیل قطعی مشاهده</h1>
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
