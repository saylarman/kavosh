"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

type Detail = {
  identifier: string;
  canonicalUrl: string;
  state: string;
  accessState: string;
  accessCheckedAt: string | null;
  visibility: string;
  connection: { label: string; state: string };
  history: {
    id: string;
    observedAt: string;
    views: string | null;
    engagement: string | null;
    version: {
      text: string;
      content: { publishedAt: string | null; originalUrl: string | null };
    };
  }[];
};
const time = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const number = new Intl.NumberFormat("fa-IR");
const state: Record<string, string> = {
  ACTIVE: "فعال",
  ARCHIVED: "بایگانی‌شده",
  SUSPENDED: "تعلیق‌شده",
  AUTHORIZED: "دسترسی تأییدشده",
  ACCESS_DENIED: "دسترسی ردشده",
  UNVERIFIED: "دسترسی بررسی‌نشده",
  CONNECTED: "متصل",
  DISCONNECTED: "قطع‌شده",
  PERSONAL: "شخصی",
  TEAM: "تیمی",
  ORGANIZATION: "سازمانی",
};

export function SourceDetails({
  organizationId,
  sourceId,
}: {
  organizationId: string;
  sourceId: string;
}) {
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          "/api/v1/organizations/" +
            encodeURIComponent(organizationId) +
            "/sources/" +
            encodeURIComponent(sourceId),
          { signal: controller.signal, cache: "no-store" },
        );
        if (response.status === 401 || response.status === 403) {
          setError("برای مشاهدهٔ این منبع دسترسی ندارید.");
          return;
        }
        if (!response.ok) throw new Error();
        setDetail(await response.json());
      } catch {
        if (!controller.signal.aborted)
          setError("دریافت جزئیات منبع ممکن نشد.");
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, sourceId]);
  return (
    <main>
      <Link href="/review">بازگشت به فضای بررسی</Link>
      <h1>جزئیات منبع پایش</h1>
      {error ? (
        <p role="alert">{error}</p>
      ) : !detail ? (
        <p role="status">در حال دریافت…</p>
      ) : (
        <>
          <a href={detail.canonicalUrl} target="_blank" rel="noreferrer">
            <bdi>{detail.identifier}</bdi>
          </a>
          <dl>
            <dt>وضعیت</dt>
            <dd>{state[detail.state]}</dd>
            <dt>دامنه</dt>
            <dd>{state[detail.visibility]}</dd>
            <dt>اتصال</dt>
            <dd>
              <bdi>{detail.connection.label}</bdi> ·{" "}
              {state[detail.connection.state]}
            </dd>
            <dt>دسترسی</dt>
            <dd>{state[detail.accessState]}</dd>
            <dt>آخرین بررسی · UTC</dt>
            <dd>
              {detail.accessCheckedAt
                ? time.format(new Date(detail.accessCheckedAt))
                : "ثبت نشده"}
            </dd>
          </dl>
          <h2>تاریخچهٔ مشاهده‌ها</h2>
          {detail.history.length === 0 ? (
            <p>مشاهدهٔ قابل نمایش وجود ندارد.</p>
          ) : (
            <ol>
              {detail.history.map((item) => (
                <li key={item.id}>
                  <time dateTime={item.observedAt}>
                    {time.format(new Date(item.observedAt))} UTC
                  </time>
                  <p dir="auto">{item.version.text}</p>
                  <p>
                    بازدید:{" "}
                    {item.views === null
                      ? "ناموجود"
                      : number.format(BigInt(item.views))}{" "}
                    · تعامل:{" "}
                    {item.engagement === null
                      ? "ناموجود"
                      : number.format(BigInt(item.engagement))}
                  </p>
                  {item.version.content.originalUrl && (
                    <a
                      href={item.version.content.originalUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      پیوند پیام
                    </a>
                  )}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </main>
  );
}
