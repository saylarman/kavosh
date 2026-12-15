"use client";
import { useEffect, useState } from "react";
import { notificationInboxChanged } from "./notification-shortcut";
import { NotificationPreferences } from "./notification-preferences";

type Inbox = {
  unread: number;
  next?: string;
  items: {
    id: string;
    caseId: string | null;
    connectionId: string | null;
    workloadExecutionId: string | null;
    kind: string;
    readAt: string | null;
  }[];
};

const copy = {
  fa: {
    title: "اعلان‌ها",
    language: "زبان",
    filter: "نمایش اعلان‌ها",
    all: "همه",
    unread: "خوانده‌نشده‌ها",
    loading: "در حال دریافت اعلان‌ها…",
    error: "دریافت یا تغییر اعلان ممکن نشد.",
    readAll: "خواندن همه",
    empty: "اعلانی وجود ندارد.",
    assigned: "پرونده‌ای به شما تخصیص یافت",
    decision: "تصمیم تازه‌ای برای پرونده ثبت شد",
    expiry: "تاریخ انقضای مجوز اینستاگرام را بررسی کنید",
    workloadComplete: "گزارش حجم کار شما آماده است",
    read: "علامت خوانده‌شده",
    archive: "بایگانی",
    next: "صفحهٔ بعد",
    first: "صفحهٔ اول",
  },
  en: {
    title: "Notifications",
    language: "Language",
    filter: "Show notifications",
    all: "All",
    unread: "Unread",
    loading: "Loading notifications…",
    error: "Could not load or update notifications.",
    readAll: "Mark all as read",
    empty: "No notifications.",
    assigned: "A case was assigned to you",
    decision: "A new case decision was recorded",
    expiry: "Check when your Instagram authorization expires",
    workloadComplete: "Your workload report is ready",
    read: "Mark as read",
    archive: "Archive",
    next: "Next page",
    first: "First page",
  },
};

export function NotificationInbox({
  organizationId,
}: {
  organizationId: string;
}) {
  const [data, setData] = useState<Inbox>();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  const [after, setAfter] = useState<string>();
  const [filter, setFilter] = useState("all");
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const words = copy[language];
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/notifications";
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ filter });
    if (after) query.set("after", after);
    void fetch(path + "?" + query, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (reply) => {
        if (!reply.ok) throw new Error();
        const inbox = await reply.json();
        if (!controller.signal.aborted) setData(inbox);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setData(undefined);
          setError(true);
        }
      });
    return () => controller.abort();
  }, [path, revision, after, filter]);
  async function change(action: string) {
    setPending(true);
    setError(false);
    try {
      const reply = await fetch(path + "/" + action, { method: "POST" });
      if (!reply.ok) throw new Error();
      setAfter(undefined);
      setRevision((n) => n + 1);
      window.dispatchEvent(new Event(notificationInboxChanged));
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <main lang={language} dir={language === "fa" ? "rtl" : "ltr"}>
      <h1>{words.title}</h1>
      <label>
        {words.language}{" "}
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
      <label>
        {words.filter}{" "}
        <select
          value={filter}
          onChange={(event) => {
            setAfter(undefined);
            setData(undefined);
            setError(false);
            setFilter(event.target.value);
          }}
        >
          <option value="all">{words.all}</option>
          <option value="unread">{words.unread}</option>
        </select>
      </label>
      {!data && !error && <p role="status">{words.loading}</p>}
      {error && <p role="alert">{words.error}</p>}
      {data && (
        <>
          <p>
            {language === "fa" ? "خوانده‌نشده:" : "Unread:"}{" "}
            {data.unread.toLocaleString(language === "fa" ? "fa-IR" : "en")}
          </p>
          {data.unread > 0 && (
            <button
              type="button"
              disabled={pending}
              onClick={() => void change("read-all")}
            >
              {words.readAll}
            </button>
          )}
          {data.items.length === 0 && <p>{words.empty}</p>}
          <ul>
            {data.items.map((item) => (
              <li key={item.id}>
                {item.workloadExecutionId ? (
                  <a href={"/reports/" + encodeURIComponent(organizationId)}>
                    {words.workloadComplete}
                  </a>
                ) : item.connectionId ? (
                  <a
                    href={
                      "/management?organization=" +
                      encodeURIComponent(organizationId) +
                      "#connection-" +
                      encodeURIComponent(item.connectionId)
                    }
                  >
                    {words.expiry}
                  </a>
                ) : (
                  item.caseId && (
                    <a
                      href={
                        "/review/" +
                        encodeURIComponent(organizationId) +
                        "#case-" +
                        encodeURIComponent(item.caseId)
                      }
                    >
                      {item.kind === "CASE_ASSIGNED"
                        ? words.assigned
                        : words.decision}
                    </a>
                  )
                )}
                {!item.readAt && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void change(item.id + "/read")}
                  >
                    {words.read}
                  </button>
                )}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void change(item.id + "/archive")}
                >
                  {words.archive}
                </button>
              </li>
            ))}
          </ul>
          {data.next && (
            <button
              type="button"
              onClick={() => {
                setAfter(data.next);
                setData(undefined);
              }}
            >
              {words.next}
            </button>
          )}
          {after && (
            <button
              type="button"
              onClick={() => {
                setAfter(undefined);
                setData(undefined);
              }}
            >
              {words.first}
            </button>
          )}
        </>
      )}
      <NotificationPreferences key={path} path={path} language={language} />
    </main>
  );
}
