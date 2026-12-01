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
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          "/api/v1/organizations/" + organizationId + "/content",
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        setEntries(await response.json());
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
  }, [organizationId, revision]);
  return (
    <section aria-labelledby="archive-title">
      <h2 id="archive-title">مشاهده‌های اخیر</h2>
      <button
        type="button"
        onClick={() => {
          setEntries(undefined);
          setError(false);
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
    </section>
  );
}
