"use client";

import { useEffect, useState } from "react";

type Term = {
  term: string;
  occurrences: number;
  observations: number;
  sources: number;
};
type Frequency = {
  from: string;
  through: string;
  keywords: Term[];
  hashtags: Term[];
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
}) {
  return <FrequencyPanel key={props.endpoint} {...props} />;
}

function FrequencyPanel({
  endpoint,
  language,
}: Parameters<typeof TopicFrequencyPanel>[0]) {
  const t = copy[language];
  const [days, setDays] = useState("30");
  const [network, setNetwork] = useState("");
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
        const query = new URLSearchParams({ days });
        if (network) query.set("network", network);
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
  }, [endpoint, days, network, revision]);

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
      {data && (
        <>
          <p>
            <time dateTime={data.from}>{date.format(new Date(data.from))}</time>
            {" – "}
            <time dateTime={data.through}>
              {date.format(new Date(data.through))}
            </time>
            {" UTC"}
          </p>
          {(["keywords", "hashtags"] as const).map((kind) =>
            data[kind].length === 0 ? (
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
                        "observations",
                        "sources",
                      ] as const
                    ).map((column) => (
                      <th key={column} scope="col">
                        {t[column]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data[kind].map((row) => (
                    <tr key={row.term}>
                      <th scope="row">
                        <bdi>{row.term}</bdi>
                      </th>
                      <td>{number.format(row.occurrences)}</td>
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
