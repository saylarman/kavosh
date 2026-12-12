"use client";

import { useEffect, useState } from "react";

type Term = {
  term: string;
  occurrences: number;
  previousOccurrences?: number;
  observations: number;
  sources: number;
};
type Frequency = {
  from: string;
  through: string;
  keywords: Term[];
  hashtags: Term[];
  previousFrom?: string;
  previous?: { keywords: Term[]; hashtags: Term[] };
};
const copy = {
  fa: {
    title: "فراوانی موضوع",
    days: "بازهٔ گزارش (روز)",
    network: "شبکه",
    all: "همهٔ شبکه‌ها",
    telegram: "تلگرام",
    instagram: "اینستاگرام",
    keywords: "کلیدواژه‌ها",
    hashtags: "هشتگ‌ها",
    term: "عبارت",
    occurrences: "تکرار",
    previous: "تکرار در دورهٔ قبلی",
    difference: "تغییر تکرار",
    current: "تکرار در دورهٔ جاری",
    priorWindow: "نمایش رتبه‌های دورهٔ قبلی",
    source: "منبع فراوانی",
    rule: "قاعدهٔ فراوانی",
    observations: "مشاهده‌های متمایز",
    sources: "منابع متمایز",
    empty: "عبارتی در این بازه ثبت نشده است.",
    loading: "در حال دریافت فراوانی…",
    denied: "دسترسی به فراوانی موضوع وجود ندارد.",
    large: "بازهٔ کوتاه‌تر یا یک شبکه را انتخاب کنید.",
    error: "دریافت فراوانی ممکن نشد.",
    refresh: "به‌روزرسانی فراوانی",
  },
  en: {
    title: "Topic frequency",
    days: "Reporting period (days)",
    network: "Network",
    all: "All networks",
    telegram: "Telegram",
    instagram: "Instagram",
    keywords: "Keywords",
    hashtags: "Hashtags",
    term: "Term",
    occurrences: "Occurrences",
    previous: "Previous occurrences",
    difference: "Change in occurrences",
    current: "Current occurrences",
    priorWindow: "Show previous period rankings",
    source: "Frequency source",
    rule: "Frequency rule",
    observations: "Distinct observations",
    sources: "Distinct sources",
    empty: "No terms in this period.",
    loading: "Loading frequency…",
    denied: "You cannot access this topic’s frequency.",
    large: "Choose a shorter period or a specific network.",
    error: "Could not load topic frequency.",
    refresh: "Refresh frequency",
  },
};

export function TopicFrequencyPanel(props: {
  endpoint: string;
  language: "fa" | "en";
  sources: { id: string; identifier: string }[];
  rules: { id: string; name: string }[];
}) {
  return <FrequencyPanel key={props.endpoint} {...props} />;
}

function FrequencyPanel({
  endpoint,
  language,
  sources,
  rules,
}: Parameters<typeof TopicFrequencyPanel>[0]) {
  const t = copy[language];
  const [days, setDays] = useState("30");
  const [network, setNetwork] = useState("");
  const [source, setSource] = useState("");
  const [rule, setRule] = useState("");
  const [showPrior, setShowPrior] = useState(false);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Frequency>();
  const [issue, setIssue] = useState<"denied" | "large" | "error">();
  const locale = language === "fa" ? "fa-IR" : "en-GB";
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      request.abort();
      setIssue("error");
    }, 10_000);
    async function load() {
      try {
        const query = new URLSearchParams({ days, compare: "previous" });
        if (network) query.set("network", network);
        if (source) query.set("source", source);
        if (rule) query.set("rule", rule);
        const url = endpoint + (endpoint.includes("?") ? "&" : "?") + query;
        const response = await fetch(url, {
          cache: "no-store",
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        if (response.status === 413) setIssue("large");
        else if ([401, 403, 404].includes(response.status)) setIssue("denied");
        else {
          if (!response.ok) throw new Error();
          const result = await response.json();
          if (!request.signal.aborted) setData(result);
        }
      } catch {
        if (!request.signal.aborted) setIssue("error");
      } finally {
        clearTimeout(timer);
      }
    }
    void load();
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [endpoint, days, network, source, rule, revision]);

  const displayed = showPrior ? data?.previous : data;
  function clear() {
    setData(undefined);
    setIssue(undefined);
  }
  return (
    <section
      aria-label={t.title}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h3>{t.title}</h3>
      <label>
        {t.days}{" "}
        <select
          value={days}
          onChange={(event) => {
            clear();
            setDays(event.target.value);
          }}
        >
          {[7, 30, 90].map((value) => (
            <option key={value} value={value}>
              {number.format(value)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.network}{" "}
        <select
          value={network}
          onChange={(event) => {
            clear();
            setNetwork(event.target.value);
          }}
        >
          <option value="">{t.all}</option>
          <option value="TELEGRAM">{t.telegram}</option>
          <option value="INSTAGRAM">{t.instagram}</option>
        </select>
      </label>
      <label>
        {t.source}
        <select
          value={source}
          onChange={(event) => {
            clear();
            setSource(event.target.value);
          }}
        >
          <option value="">{t.all}</option>
          {sources.map(({ id, identifier }) => (
            <option key={id} value={id}>
              {identifier}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.rule}
        <select
          value={rule}
          onChange={(event) => {
            clear();
            setRule(event.target.value);
          }}
        >
          <option value="">{t.all}</option>
          {rules.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={showPrior}
          onChange={(event) => setShowPrior(event.target.checked)}
        />
        {t.priorWindow}
      </label>
      <button
        type="button"
        onClick={() => {
          clear();
          setRevision((value) => value + 1);
        }}
      >
        {t.refresh}
      </button>
      {issue && <p role="alert">{t[issue]}</p>}
      {!data && !issue && <p role="status">{t.loading}</p>}
      {data && displayed && (
        <>
          <p>
            <time
              dateTime={
                showPrior ? (data.previousFrom ?? data.from) : data.from
              }
            >
              {date.format(
                new Date(
                  showPrior ? (data.previousFrom ?? data.from) : data.from,
                ),
              )}
            </time>
            {" – "}
            <time dateTime={showPrior ? data.from : data.through}>
              {date.format(new Date(showPrior ? data.from : data.through))}
            </time>
            {" UTC"}
          </p>
          {(["keywords", "hashtags"] as const).map((kind) =>
            displayed[kind].length === 0 ? (
              <p key={kind}>
                {t[kind]} · {t.empty}
              </p>
            ) : (
              <table key={kind}>
                <caption>{t[kind]}</caption>
                <thead>
                  <tr>
                    {(
                      [
                        "term",
                        "occurrences",
                        "previous",
                        "difference",
                        "observations",
                        "sources",
                      ] as const
                    ).map((column) => (
                      <th key={column} scope="col">
                        {column === "previous" && showPrior
                          ? t.current
                          : t[column]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayed[kind].map((row) => (
                    <tr key={row.term}>
                      <th scope="row">
                        <bdi>{row.term}</bdi>
                      </th>
                      <td>{number.format(row.occurrences)}</td>
                      <td>
                        {row.previousOccurrences === undefined
                          ? "—"
                          : number.format(row.previousOccurrences)}
                      </td>
                      <td>
                        {row.previousOccurrences === undefined
                          ? "—"
                          : number.format(
                              row.occurrences - row.previousOccurrences,
                            )}
                      </td>
                      <td>{number.format(row.observations)}</td>
                      <td>{number.format(row.sources)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ),
          )}
        </>
      )}
    </section>
  );
}
