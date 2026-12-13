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

type TermSuggestions = {
  truncated: boolean;
  suggestions: {
    value: string;
    kind: "KEYWORD" | "HASHTAG";
    distinctPosts: number;
    evidenceObservationIds: string[];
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
    terms: "عبارت‌ها و هشتگ‌های پیشنهادی",
    loadTerms: "یافتن عبارت‌های مرتبط",
    termsBasis:
      "عبارت‌ها در دست‌کم دو مطلب متفاوت از این منبع که با قواعد فعال شما منطبق‌اند، تکرار شده‌اند.",
    termsEmpty: "عبارت تکرارشونده‌ای در نمونهٔ مجاز پیدا نشد.",
    termLimited:
      "پیشنهادها از نمونه‌ای محدود از مطالب و متن آن‌ها استخراج شده‌اند.",
    keyword: "عبارت",
    hashtag: "هشتگ",
    distinctPosts: "تعداد مطالب متفاوت",
    evidence: "مشاهدهٔ شاهد",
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
    terms: "Suggested keywords and hashtags",
    loadTerms: "Find related terms",
    termsBasis:
      "Each term appears in at least two distinct posts from this source that matched your active rules.",
    termsEmpty: "No recurring terms were found in the authorized sample.",
    termLimited: "Suggestions use a limited sample of posts and their text.",
    keyword: "Keyword",
    hashtag: "Hashtag",
    distinctPosts: "Distinct posts",
    evidence: "Supporting observation",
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
  const [terms, setTerms] = useState<TermSuggestions>();
  const [termsStatus, setTermsStatus] = useState<
    "busy" | "forbidden" | "message"
  >();

  async function loadTerms() {
    setTerms(undefined);
    setTermsStatus("busy");
    try {
      const response = await fetch(endpoint + "/recommendations/terms", {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 404
      ) {
        setTermsStatus("forbidden");
        return;
      }
      if (!response.ok) throw new Error();
      const result: TermSuggestions = await response.json();
      setTerms(result);
      setTermsStatus(undefined);
    } catch {
      setTermsStatus("message");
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
      <section aria-label={words.terms}>
        <h3>{words.terms}</h3>
        <p>{words.termsBasis}</p>
        <button
          type="button"
          disabled={termsStatus === "busy"}
          onClick={() => void loadTerms()}
        >
          {words.loadTerms}
        </button>
        {termsStatus && (
          <p role={termsStatus === "busy" ? "status" : "alert"}>
            {words[termsStatus]}
          </p>
        )}
        {terms?.truncated && <p>{words.termLimited}</p>}
        {terms?.suggestions.length === 0 && <p>{words.termsEmpty}</p>}
        {terms && terms.suggestions.length > 0 && (
          <ol>
            {terms.suggestions.map(
              ({ value, kind, distinctPosts, evidenceObservationIds }) => (
                <li key={value}>
                  <p>
                    <bdi>{value}</bdi> ·{" "}
                    {kind === "HASHTAG" ? words.hashtag : words.keyword} ·{" "}
                    {words.distinctPosts}{" "}
                    {distinctPosts.toLocaleString(language)}
                  </p>
                  <ul>
                    {evidenceObservationIds.map((id, index) => (
                      <li key={id}>
                        <Link
                          href={
                            "/intelligence/" +
                            organizationId +
                            "/observations/" +
                            id
                          }
                        >
                          {words.evidence}{" "}
                          {(index + 1).toLocaleString(language)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ),
            )}
          </ol>
        )}
      </section>
    </section>
  );
}
