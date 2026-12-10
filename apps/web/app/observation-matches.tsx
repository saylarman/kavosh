"use client";
import { useEffect, useState } from "react";

type Match = {
  observationId: string;
  ruleId: string;
  version: number;
  spans: { start: number; end: number }[];
  ruleVersion: {
    rule: { name: string; visibility: "PERSONAL" | "ORGANIZATION" | "TEAM" };
  };
  observation: { version: { text: string } };
};

const labels = {
  fa: {
    title: "نتایج تطبیق خودکار",
    refresh: "به‌روزرسانی نتایج تطبیق",
    failed: "دریافت نتایج تطبیق ممکن نشد.",
    forbidden: "به نتایج تطبیق دسترسی ندارید.",
    loading: "در حال دریافت نتایج…",
    empty: "نتیجهٔ قابل نمایش وجود ندارد.",
    version: "نسخه",
    shared: "سازمانی",
    team: "تیمی",
    excerpts: "عبارت‌های منطبق در مشاهده",
  },
  en: {
    title: "Automatic matches",
    refresh: "Refresh matches",
    failed: "Could not load matches.",
    forbidden: "You cannot access matches.",
    loading: "Loading matches…",
    empty: "No matches are available.",
    version: "Version",
    shared: "Organization",
    team: "Team",
    excerpts: "Matched terms in the observation",
  },
};

export function ObservationMatches({
  organizationId,
}: {
  organizationId: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const t = labels[language];
  const [results, setResults] = useState<Match[]>();
  const [error, setError] = useState<"failed" | "forbidden">();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          "/api/v1/organizations/" + organizationId + "/matches",
          { cache: "no-store", signal: controller.signal },
        );
        if (response.status === 401 || response.status === 403) {
          if (!controller.signal.aborted) setError("forbidden");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setResults(data);
      } catch {
        if (!controller.signal.aborted) setError("failed");
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, revision]);
  return (
    <section
      aria-labelledby="observation-matches"
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2 id="observation-matches">{t.title}</h2>
      <label>
        زبان / Language
        <select
          value={language}
          onChange={(event) =>
            setLanguage(event.target.value === "en" ? "en" : "fa")
          }
        >
          <option value="fa">فارسی</option>
          <option value="en">English</option>
        </select>
      </label>
      <button
        type="button"
        onClick={() => {
          setError(undefined);
          setResults(undefined);
          setRevision((value) => value + 1);
        }}
      >
        {t.refresh}
      </button>
      {error ? (
        <p role="alert">{t[error]}</p>
      ) : !results ? (
        <p role="status">{t.loading}</p>
      ) : results.length === 0 ? (
        <p>{t.empty}</p>
      ) : (
        <ul>
          {results.map((result) => (
            <li key={result.observationId + result.ruleId + result.version}>
              <strong>
                <bdi>{result.ruleVersion.rule.name}</bdi>
              </strong>{" "}
              · {t.version} {result.version}
              {result.ruleVersion.rule.visibility === "TEAM" && " · " + t.team}
              {result.ruleVersion.rule.visibility === "ORGANIZATION" &&
                " · " + t.shared}
              <p dir="auto">{result.observation.version.text}</p>
              <ul aria-label={t.excerpts}>
                {result.spans.map(({ start, end }) => (
                  <li key={start + ":" + end}>
                    <mark>
                      {result.observation.version.text.slice(start, end)}
                    </mark>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
