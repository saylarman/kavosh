"use client";

import Link from "next/link";
import { useState } from "react";
import { archiveLink } from "../archive-link";
import { topicNarrative } from "./topic-narrative";

type Review = "CONFIRMED" | "DISMISSED";
type Snapshot = {
  id: string;
  createdAt: string;
  days: number;
  algorithm: string;
  revision: number;
  review: Review | null;
  highlights?: {
    term: string;
    posts: number;
    sources: number;
    example: string;
  }[];
  postCount: number;
  sourceCount: number;
  terms: string[];
  groups: {
    representativeId: string;
    observationIds: string[];
    terms: string[];
    kind: "DUPLICATE" | "SIMILAR";
  }[];
};

const copy = {
  fa: {
    title: "گروه‌های محتوای موضوع",
    basis:
      "این تحلیل بر اساس متن پست‌های مجاز موضوع انجام می‌شود و مستقل از فیلترهای نمودار روند است.",
    days: "بازهٔ گروه‌بندی (روز)",
    limit: "تعداد مشاهدات از سقف ۲۵۰ بیشتر است. بازهٔ کوتاه‌تری انتخاب کنید.",
    explain:
      "متن‌های یکسان پس از یکسان‌سازی، تکراری‌اند. برای تشخیص شباهت به پست نمونه، دست‌کم ۳ عبارت مشترک و ۷۵٪ هم‌پوشانی میان عبارت‌های یکتا لازم است.",
    create: "گروه‌بندی و ذخیره",
    history: "دریافت تاریخچهٔ گروه‌بندی",
    empty: "تحلیل ذخیره‌شده‌ای در دسترس نیست.",
    none: "گروه مشابه یا تکراری پیدا نشد.",
    busy: "در حال بررسی گروه‌ها…",
    error: "عملیات تأیید نشد. تاریخچه را دوباره دریافت کنید.",
    conflict: "این تحلیل تغییر کرده است. تاریخچه را دوباره دریافت کنید.",
    denied: "دسترسی به این تحلیل مجاز نیست.",
    choose: "تحلیل ذخیره‌شده",
    posts: "تعداد پست‌ها",
    sources: "تعداد منابع",
    method: "روش گروه‌بندی",
    terms: "عبارت‌های شاخص",
    DUPLICATE: "محتوای تکراری",
    SIMILAR: "محتوای مشابه",
    representative: "پست نمونه در بایگانی",
    evidence: "مشاهده در بایگانی",
    pending: "در انتظار بررسی",
    CONFIRMED: "تأییدشده",
    DISMISSED: "ردشده",
    confirm: "تأیید این تحلیل",
    dismiss: "رد این تحلیل",
  },
  en: {
    title: "Topic content groups",
    basis:
      "Groups use authorized topic posts and are independent of the trend chart filters.",
    days: "Grouping window (days)",
    limit: "More than 250 observations matched. Choose a shorter window.",
    explain:
      "Identical normalized texts are duplicates. Similar posts share at least three terms with the representative and at least 75% of their combined unique terms.",
    create: "Group and save",
    history: "Load grouping history",
    empty: "No saved analyses are available.",
    none: "No similar or duplicate groups were found.",
    busy: "Checking groups…",
    error: "The operation could not be confirmed. Reload the history.",
    conflict: "This analysis changed. Reload the history.",
    denied: "You cannot access this analysis.",
    choose: "Saved analysis",
    posts: "Posts",
    sources: "Sources",
    method: "Grouping method",
    terms: "Key terms",
    DUPLICATE: "Duplicate content",
    SIMILAR: "Similar content",
    representative: "Representative post in archive",
    evidence: "Open observation in archive",
    pending: "Awaiting review",
    CONFIRMED: "Confirmed",
    DISMISSED: "Dismissed",
    confirm: "Confirm analysis",
    dismiss: "Dismiss analysis",
  },
};

export function TopicClusters({
  endpoint,
  language,
  topicId,
  organizationId,
}: {
  endpoint: string;
  language: "fa" | "en";
  topicId: string;
  organizationId: string;
}) {
  const t = copy[language];
  const [days, setDays] = useState(30);
  const [records, setRecords] = useState<Snapshot[]>();
  const [selected, setSelected] = useState("");
  const [state, setState] = useState<
    "busy" | "error" | "denied" | "conflict" | "limit"
  >();
  const current = records?.find((item) => item.id === selected);
  const narrative = current && topicNarrative(current, language);
  const busy = state === "busy";
  const num = (n: number) => n.toLocaleString(language);
  const date = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "UTC",
  });
  async function run(operation: "GET" | "POST" | Review) {
    if (busy) return;
    const review = operation === "CONFIRMED" || operation === "DISMISSED";
    if (review && !current) return;
    setState("busy");
    setRecords(undefined);
    try {
      const response = await fetch(
        review ? endpoint + "/" + encodeURIComponent(current!.id) : endpoint,
        {
          method: review ? "PATCH" : operation,
          cache: "no-store",
          signal: AbortSignal.timeout(20_000),
          ...(operation === "GET"
            ? {}
            : {
                headers: { "content-type": "application/json" },
                body: JSON.stringify(
                  review
                    ? { revision: current!.revision, review: operation }
                    : { days },
                ),
              }),
        },
      );
      if (!response.ok) {
        setState(
          [401, 403, 404].includes(response.status)
            ? "denied"
            : response.status === 409
              ? "conflict"
              : response.status === 413
                ? "limit"
                : "error",
        );
        return;
      }
      const result = await response.json();
      const next: Snapshot[] = operation === "GET" ? result : [result];
      if (!Array.isArray(next) || (review && next[0]?.id !== current?.id))
        throw new Error();
      setSelected(next[0]?.id ?? "");
      setRecords(next);
      setState(undefined);
    } catch {
      setState("error");
    }
  }
  return (
    <section aria-label={t.title}>
      <h4>{t.title}</h4>
      <p>{t.basis}</p>
      <label>
        {t.days}
        <select
          value={days}
          disabled={busy}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {[7, 30, 90].map((value) => (
            <option key={value} value={value}>
              {num(value)}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={busy} onClick={() => void run("POST")}>
        {t.create}
      </button>{" "}
      <button type="button" disabled={busy} onClick={() => void run("GET")}>
        {t.history}
      </button>
      {state && <p role={busy ? "status" : "alert"}>{t[state]}</p>}
      {records?.length === 0 && <p role="status">{t.empty}</p>}
      {current && (
        <>
          <label>
            {t.choose}
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              {records?.map((row, i) => (
                <option value={row.id} key={row.id}>
                  {num(i + 1)} · {date.format(new Date(row.createdAt))} UTC ·{" "}
                  {num(row.days)} {language === "fa" ? "روز" : "days"}
                </option>
              ))}
            </select>
          </label>
          <dl>
            <dt>{t.posts}</dt>
            <dd>{num(current.postCount)}</dd>
            <dt>{t.sources}</dt>
            <dd>{num(current.sourceCount)}</dd>
            <dt>{t.method}</dt>
            <dd>
              <bdi>{current.algorithm}</bdi>
              {current.algorithm === "normalized-jaccard-v1" && (
                <p>{t.explain}</p>
              )}
            </dd>
            {current.terms.length > 0 && (
              <>
                <dt>{t.terms}</dt>
                <dd dir="auto">{current.terms.join(" · ")}</dd>
              </>
            )}
          </dl>
          {narrative && <p data-testid="topic-narrative">{narrative}</p>}
          {!!current.highlights?.length && (
            <details>
              <summary>
                {language === "fa"
                  ? "خلاصهٔ آماری موضوع و شواهد"
                  : "Deterministic topic summary and evidence"}
              </summary>
              <p>
                {language === "fa"
                  ? "بر اساس تعداد پست‌های متمایز، با آخرین مشاهدهٔ هر پست"
                  : "Based on distinct posts using the latest observation of each post"}
              </p>
              <ul>
                {current.highlights.map((h) => (
                  <li key={h.term}>
                    <bdi>{h.term}</bdi> · {num(h.posts)}{" "}
                    {language === "fa" ? "پست از" : "posts from"}{" "}
                    {num(h.sources)} {language === "fa" ? "منبع" : "sources"} ·{" "}
                    <Link
                      href={archiveLink(organizationId, language, {
                        topicId,
                        observation: h.example,
                      })}
                    >
                      {language === "fa" ? "نمونه" : "Example"}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {current.groups.length === 0 && <p>{t.none}</p>}
          {current.groups.map((group, i) => (
            <section
              key={group.representativeId}
              aria-label={t[group.kind] + " " + num(i + 1)}
            >
              <h5>
                {t[group.kind]} · {num(i + 1)}
              </h5>
              {group.terms.length > 0 && (
                <p dir="auto">{group.terms.join(" · ")}</p>
              )}
              <ol>
                {[
                  ...new Set([group.representativeId, ...group.observationIds]),
                ].map((observation, index) => (
                  <li key={observation}>
                    <Link
                      href={archiveLink(organizationId, language, {
                        topicId,
                        observation,
                      })}
                    >
                      {index === 0
                        ? t.representative
                        : t.evidence + " " + num(index + 1)}
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          ))}
          <p role="status">{current.review ? t[current.review] : t.pending}</p>
          <button
            type="button"
            disabled={current.review === "CONFIRMED"}
            onClick={() => void run("CONFIRMED")}
          >
            {t.confirm}
          </button>{" "}
          <button
            type="button"
            disabled={current.review === "DISMISSED"}
            onClick={() => void run("DISMISSED")}
          >
            {t.dismiss}
          </button>
        </>
      )}
    </section>
  );
}
