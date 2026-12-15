"use client";

import { useEffect, useState } from "react";
import { archiveLink } from "./archive-link";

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
type EvidencePage = {
  entries: {
    id: string;
    observedAt: string;
    publishedAt: string | null;
    source: string;
    excerpt: string;
  }[];
  next: string | null;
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
    publishedFrom: "انتشار از (UTC)",
    publishedThrough: "انتشار تا (UTC)",
    observedFrom: "مشاهده از (UTC)",
    observedThrough: "مشاهده تا (UTC)",
    applyDates: "اعمال فیلترها",
    expressionKind: "نوع فیلتر عبارت",
    expression: "عبارت دقیق",
    keyword: "کلیدواژه",
    hashtag: "هشتگ",
    phrase: "عبارت کامل",
    evidence: "شواهد عبارت",
    nextEvidence: "صفحهٔ بعد شواهد",
    analysis: "جزئیات مشاهده",
    archive: "نمایش مشاهده در بایگانی",
    archiveTerm: "نمایش شواهد رتبه‌بندی در بایگانی",
    unpublished: "تاریخ انتشار ناموجود",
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
    publishedFrom: "Published from (UTC)",
    publishedThrough: "Published through (UTC)",
    observedFrom: "Observed from (UTC)",
    observedThrough: "Observed through (UTC)",
    applyDates: "Apply filters",
    expressionKind: "Expression filter type",
    expression: "Exact expression",
    keyword: "Keyword",
    hashtag: "Hashtag",
    phrase: "Exact phrase",
    evidence: "Expression evidence",
    nextEvidence: "Next evidence page",
    analysis: "Observation details",
    archive: "Open observation in archive",
    archiveTerm: "Open ranked evidence in archive",
    unpublished: "Publication date unavailable",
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
  organizationId: string;
  topicId: string;
  language: "fa" | "en";
  sources: { id: string; identifier: string }[];
  rules: { id: string; name: string }[];
}) {
  return <FrequencyPanel key={props.endpoint} {...props} />;
}

function FrequencyPanel({
  endpoint,
  organizationId,
  topicId,
  language,
  sources,
  rules,
}: Parameters<typeof TopicFrequencyPanel>[0]) {
  const t = copy[language];
  const [days, setDays] = useState("30");
  const [network, setNetwork] = useState("");
  const [source, setSource] = useState("");
  const [rule, setRule] = useState("");
  const [dates, setDates] = useState("");
  const [item, setItem] = useState<{
    term: string;
    kind: "keywords" | "hashtags";
    after?: string;
  }>();
  const [evidence, setEvidence] = useState<EvidencePage>();
  const [evidenceError, setEvidenceError] = useState(false);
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
        const query = new URLSearchParams(dates);
        query.set("days", days);
        query.set("compare", "previous");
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
  }, [endpoint, days, network, source, rule, revision, dates]);

  useEffect(() => {
    if (!item || !data) return;
    const controller = new AbortController();
    const query = new URLSearchParams(dates);
    query.set("days", days);
    query.set("asOf", data.through);
    query.set("term", item.term);
    query.set("kind", item.kind);
    query.set("period", showPrior ? "previous" : "current");
    if (item.after) query.set("after", item.after);
    if (network) query.set("network", network);
    if (source) query.set("source", source);
    if (rule) query.set("rule", rule);
    void fetch(endpoint + "?" + query, {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const page: EvidencePage = await response.json();
        if (!controller.signal.aborted) setEvidence(page);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEvidenceError(true);
      });
    return () => controller.abort();
  }, [item, data, dates, days, endpoint, network, rule, showPrior, source]);
  const displayed = showPrior ? data?.previous : data;
  const appliedDates = new URLSearchParams(dates);
  function termArchive(
    term: string,
    kind: "keywords" | "hashtags",
    observation?: string,
  ) {
    return archiveLink(organizationId, language, {
      observation,
      topicId,
      source,
      ruleId: rule,
      provider: network,
      observedStart: showPrior ? data?.previousFrom : data?.from,
      observedEnd: showPrior ? data?.from : data?.through,
      publishedFrom: appliedDates.get("publishedFrom") ?? undefined,
      publishedThrough: appliedDates.get("publishedThrough") ?? undefined,
      rankedTerm: term,
      rankedKind: kind,
      expression: appliedDates.get("expression") ?? undefined,
      expressionKind: appliedDates.get("expressionKind") ?? undefined,
    });
  }
  function clear() {
    setItem(undefined);
    setEvidence(undefined);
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
          onChange={(event) => {
            setItem(undefined);
            setEvidence(undefined);
            setShowPrior(event.target.checked);
          }}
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const filters = new URLSearchParams();
          for (const [field, value] of new FormData(event.currentTarget))
            if (typeof value === "string" && value) filters.set(field, value);
          clear();
          if (!filters.has("expression")) filters.delete("expressionKind");
          setDates(filters.toString());
          setRevision((value) => value + 1);
        }}
      >
        {(
          [
            "publishedFrom",
            "publishedThrough",
            "observedFrom",
            "observedThrough",
          ] as const
        ).map((field) => (
          <label key={field}>
            {t[field]} <input type="date" name={field} />
          </label>
        ))}
        <label>
          {t.expressionKind}
          <select name="expressionKind" defaultValue="phrase">
            <option value="phrase">{t.phrase}</option>
            <option value="keyword">{t.keyword}</option>
            <option value="hashtag">{t.hashtag}</option>
          </select>
        </label>
        <label>
          {t.expression} <input name="expression" maxLength={200} />
        </label>
        <button>{t.applyDates}</button>
      </form>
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
                        <button
                          type="button"
                          onClick={() => {
                            setEvidence(undefined);
                            setEvidenceError(false);
                            setItem({ term: row.term, kind });
                          }}
                        >
                          <bdi>{row.term}</bdi> · {t.evidence}
                        </button>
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
      {item && (
        <section aria-label={t.evidence}>
          <h4>
            {t.evidence} · <bdi>{item.term}</bdi>
          </h4>
          {evidence && !evidenceError && evidence.entries.length > 0 && (
            <a href={termArchive(item.term, item.kind)}>{t.archiveTerm}</a>
          )}
          {evidenceError ? (
            <p role="alert">{t.error}</p>
          ) : !evidence ? (
            <p role="status">{t.loading}</p>
          ) : evidence.entries.length === 0 ? (
            <p>{t.empty}</p>
          ) : (
            <ul>
              {evidence.entries.map((entry) => (
                <li key={entry.id}>
                  <strong>
                    <bdi>{entry.source}</bdi>
                  </strong>
                  <p dir="auto">{entry.excerpt}</p>
                  <p>
                    {t.observedFrom} {date.format(new Date(entry.observedAt))} ·{" "}
                    {entry.publishedAt
                      ? t.publishedFrom +
                        " " +
                        date.format(new Date(entry.publishedAt))
                      : t.unpublished}
                  </p>
                  <a
                    href={
                      "/intelligence/" +
                      encodeURIComponent(organizationId) +
                      "/observations/" +
                      encodeURIComponent(entry.id)
                    }
                  >
                    {t.analysis}
                  </a>
                  {" · "}
                  <a href={termArchive(item.term, item.kind, entry.id)}>
                    {t.archive}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {evidence?.next && (
            <button
              type="button"
              onClick={() => {
                setEvidence(undefined);
                setEvidenceError(false);
                setItem({ ...item, after: evidence.next ?? undefined });
              }}
            >
              {t.nextEvidence}
            </button>
          )}
        </section>
      )}
    </section>
  );
}
