"use client";

import Link from "next/link";
import { useState } from "react";

type Decision = "ACCEPTED" | "DISMISSED";

type Suggestions = {
  truncated: boolean;
  suggestions: {
    source: { id: string; identifier: string };
    sharedRuleCount: number;
    evidence: { observationId: string; rule: string }[];
    feedback: Decision | null;
  }[];
};

const copy = {
  fa: {
    title: "منابع پیشنهادی",
    load: "یافتن منابع مرتبط",
    busy: "در حال بررسی منابع مجاز…",
    empty: "در ۳۰ روز گذشته منبع مجاز دیگری با قواعد مشترک پیدا نشد.",
    message: "دریافت منابع پیشنهادی ممکن نشد.",
    forbidden: "دسترسی به این منبع مجاز نیست.",
    basis:
      "پیشنهادها بر اساس تطبیق محتوای مجاز با قواعد فعال شما در ۳۰ روز گذشته‌اند.",
    truncated: "نتایج بر اساس نمونه‌ای محدود از تازه‌ترین تطبیق‌هاست.",
    shared: "قواعد مشترک",
    accept: "مفید بود",
    dismiss: "رد پیشنهاد",
    undo: "پاک کردن بازخورد",
    showDismissed: "نمایش پیشنهادهای ردشده",
    accepted: "مفید",
    dismissed: "ردشده",
    allHidden: "همهٔ پیشنهادهای موجود رد شده‌اند.",
    feedbackFailed: "ثبت بازخورد ممکن نشد. دوباره تلاش کنید.",
  },
  en: {
    title: "Suggested sources",
    load: "Find related sources",
    busy: "Checking authorized sources…",
    empty:
      "No other authorized source matched shared rules in the last 30 days.",
    message: "Suggestions could not be loaded.",
    forbidden: "You do not have access to this source.",
    basis:
      "Suggestions use authorized content matched by your active rules in the last 30 days.",
    truncated: "Results use a limited sample of the most recent matches.",
    shared: "Shared rules",
    accept: "Mark as useful",
    dismiss: "Dismiss suggestion",
    undo: "Clear feedback",
    showDismissed: "Show dismissed suggestions",
    accepted: "Useful",
    dismissed: "Dismissed",
    allHidden: "All current suggestions are dismissed.",
    feedbackFailed: "Feedback could not be saved. Try again.",
  },
};

export function SourceRecommendations({
  endpoint,
  organizationId,
}: {
  endpoint: string;
  organizationId: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [status, setStatus] = useState<"busy" | "forbidden" | "message">();
  const [result, setResult] = useState<Suggestions>();
  const [includeDismissed, setIncludeDismissed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedbackError, setFeedbackError] = useState(false);
  const words = copy[language];
  const visible =
    result?.suggestions.filter(
      ({ feedback }) => includeDismissed || feedback !== "DISMISSED",
    ) ?? [];
  async function save(sourceId: string, decision: Decision | "CLEAR") {
    setSaving(true);
    setFeedbackError(false);
    try {
      const response = await fetch(
        endpoint + "/recommendations/" + sourceId + "/feedback",
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ decision }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 404
      ) {
        await load();
        return;
      }
      if (!response.ok) throw new Error();
      const saved: { decision: Decision | null } = await response.json();
      setResult(
        (current) =>
          current && {
            ...current,
            suggestions: current.suggestions.map((row) =>
              row.source.id === sourceId
                ? { ...row, feedback: saved.decision }
                : row,
            ),
          },
      );
    } catch {
      setFeedbackError(true);
    } finally {
      setSaving(false);
    }
  }
  async function load() {
    setResult(undefined);
    setStatus("busy");
    setFeedbackError(false);
    try {
      const response = await fetch(endpoint + "/recommendations", {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 401 || response.status === 403) {
        setStatus("forbidden");
        return;
      }
      if (!response.ok) throw new Error();
      setResult(await response.json());
      setStatus(undefined);
    } catch {
      setStatus("message");
    }
  }
  return (
    <section
      aria-label={words.title}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2>{words.title}</h2>
      <select
        aria-label="زبان پیشنهادها / Suggestions language"
        value={language}
        onChange={(event) =>
          setLanguage(event.target.value === "en" ? "en" : "fa")
        }
      >
        <option value="fa">فارسی</option>
        <option value="en">English</option>
      </select>
      <p>{words.basis}</p>
      <button
        type="button"
        disabled={status === "busy" || saving}
        onClick={() => void load()}
      >
        {words.load}
      </button>
      {status && (
        <p role={status === "busy" ? "status" : "alert"}>{words[status]}</p>
      )}
      {result?.truncated && <p>{words.truncated}</p>}
      {result && result.suggestions.length === 0 && <p>{words.empty}</p>}
      {result?.suggestions.some(({ feedback }) => feedback === "DISMISSED") && (
        <label>
          <input
            type="checkbox"
            checked={includeDismissed}
            onChange={(event) => setIncludeDismissed(event.target.checked)}
          />{" "}
          {words.showDismissed}
        </label>
      )}
      {feedbackError && <p role="alert">{words.feedbackFailed}</p>}
      {!!result?.suggestions.length && !visible.length && (
        <p role="status">{words.allHidden}</p>
      )}
      {!!visible.length && (
        <ol>
          {visible.map(({ source, sharedRuleCount, evidence, feedback }) => (
            <li key={source.id}>
              <Link
                dir="auto"
                href={"/sources/" + organizationId + "/" + source.id}
              >
                {source.identifier}
              </Link>
              <p>
                {words.shared} {sharedRuleCount.toLocaleString(language)}
              </p>
              <ul>
                {evidence.map(({ observationId, rule }) => (
                  <li key={rule}>
                    <Link
                      dir="auto"
                      href={
                        "/intelligence/" +
                        organizationId +
                        "/observations/" +
                        observationId
                      }
                    >
                      {rule}
                    </Link>
                  </li>
                ))}
              </ul>
              {feedback && (
                <p role="status">
                  {feedback === "ACCEPTED" ? words.accepted : words.dismissed}
                </p>
              )}
              {feedback !== "ACCEPTED" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(source.id, "ACCEPTED")}
                >
                  {words.accept}
                </button>
              )}
              {feedback !== "DISMISSED" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(source.id, "DISMISSED")}
                >
                  {words.dismiss}
                </button>
              )}
              {feedback && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(source.id, "CLEAR")}
                >
                  {words.undo}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
