"use client";

import Link from "next/link";
import { useState } from "react";

type Suggestions = {
  truncated: boolean;
  suggestions: {
    source: { id: string; identifier: string };
    sharedRuleCount: number;
    evidence: { observationId: string; rule: string }[];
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
  const words = copy[language];
  async function load() {
    setResult(undefined);
    setStatus("busy");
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
        disabled={status === "busy"}
        onClick={() => void load()}
      >
        {words.load}
      </button>
      {status && (
        <p role={status === "busy" ? "status" : "alert"}>{words[status]}</p>
      )}
      {result?.truncated && <p>{words.truncated}</p>}
      {result && result.suggestions.length === 0 && <p>{words.empty}</p>}
      {!!result?.suggestions.length && (
        <ol>
          {result.suggestions.map(({ source, sharedRuleCount, evidence }) => (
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
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
