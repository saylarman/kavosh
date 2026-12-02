"use client";
import { useEffect, useState } from "react";

type Entry = {
  id: string;
  observedAt: string;
  text: string;
  views: string | null;
  engagement: string | null;
  content: {
    originalUrl: string | null;
    publishedAt: string | null;
    source: { identifier: string; canonicalUrl: string };
  };
};
const dateFormat = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const numbers = new Intl.NumberFormat("fa-IR");

export function ContentArchive({ organizationId }: { organizationId: string }) {
  const [entries, setEntries] = useState<Entry[]>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [after, setAfter] = useState<string>();
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const params = new URLSearchParams({ paged: "true" });
        if (query) params.set("query", query);
        if (after) params.set("after", after);
        const response = await fetch(
          "/api/v1/organizations/" + organizationId + "/content?" + params,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        const page: { entries: Entry[]; next: string | null } =
          await response.json();
        if (controller.signal.aborted) return;
        setEntries(page.entries);
        setNext(page.next);
        setError(false);
      } catch {
        if (!controller.signal.aborted) {
          setEntries(undefined);
          setError(true);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, revision, query, after]);
  return (
    <section aria-labelledby="archive-title">
      <h2 id="archive-title">مشاهده‌های اخیر</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const text = String(
            new FormData(event.currentTarget).get("query"),
          ).trim();
          setEntries(undefined);
          setError(false);
          setAfter(undefined);
          setNext(null);
          setQuery(text);
          setRevision((value) => value + 1);
        }}
      >
        <label>
          جست‌وجو در متن مشاهده‌ها{" "}
          <input name="query" type="search" maxLength={200} />
        </label>
        <button type="submit">جست‌وجو</button>
      </form>
      <button
        type="button"
        onClick={() => {
          setEntries(undefined);
          setError(false);
          setAfter(undefined);
          setNext(null);
          setRevision((value) => value + 1);
        }}
      >
        به‌روزرسانی مشاهده‌ها
      </button>
      {error ? (
        <p role="alert">دریافت مشاهده‌ها ممکن نشد.</p>
      ) : !entries ? (
        <p role="status">در حال دریافت مشاهده‌ها…</p>
      ) : entries.length === 0 ? (
        <p>مشاهدهٔ قابل نمایش وجود ندارد.</p>
      ) : (
        <ul>
          {entries.map((item) => (
            <li key={item.id}>
              <a
                href={
                  item.content.originalUrl ?? item.content.source.canonicalUrl
                }
                target="_blank"
                rel="noreferrer"
              >
                <bdi>{item.content.source.identifier}</bdi>
              </a>
              <p dir="auto">{item.text}</p>
              <a
                href={
                  "/intelligence/" + organizationId + "/observations/" + item.id
                }
              >
                تحلیل مشاهده
              </a>
              <dl>
                <dt>انتشار</dt>
                <dd>
                  {item.content.publishedAt
                    ? dateFormat.format(new Date(item.content.publishedAt))
                    : "ناموجود"}
                </dd>
                <dt>مشاهده · UTC</dt>
                <dd>{dateFormat.format(new Date(item.observedAt))}</dd>
                <dt>بازدید</dt>
                <dd>
                  {item.views === null
                    ? "ناموجود"
                    : numbers.format(BigInt(item.views))}
                </dd>
                <dt>تعامل</dt>
                <dd>
                  {item.engagement === null
                    ? "ناموجود"
                    : numbers.format(BigInt(item.engagement))}
                </dd>
              </dl>
            </li>
          ))}
        </ul>
      )}
      {entries && next && (
        <button
          type="button"
          onClick={() => {
            setEntries(undefined);
            setNext(null);
            setAfter(next);
          }}
        >
          صفحهٔ بعد
        </button>
      )}
    </section>
  );
}
