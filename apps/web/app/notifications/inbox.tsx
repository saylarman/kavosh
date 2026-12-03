"use client";
import { useEffect, useState } from "react";

type Inbox = {
  unread: number;
  next?: string;
  items: { id: string; caseId: string; kind: string; readAt: string | null }[];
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
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <main>
      <h1>اعلان‌ها</h1>
      <label>
        نمایش اعلان‌ها{" "}
        <select
          value={filter}
          onChange={(event) => {
            setAfter(undefined);
            setData(undefined);
            setError(false);
            setFilter(event.target.value);
          }}
        >
          <option value="all">همه</option>
          <option value="unread">خوانده‌نشده‌ها</option>
        </select>
      </label>
      {!data && !error && <p role="status">در حال دریافت اعلان‌ها…</p>}
      {error && <p role="alert">دریافت یا تغییر اعلان ممکن نشد.</p>}
      {data && (
        <>
          <p>خوانده‌نشده: {data.unread.toLocaleString("fa-IR")}</p>
          {data.unread > 0 && (
            <button
              type="button"
              disabled={pending}
              onClick={() => void change("read-all")}
            >
              خواندن همه
            </button>
          )}
          {data.items.length === 0 && <p>اعلانی وجود ندارد.</p>}
          <ul>
            {data.items.map((item) => (
              <li key={item.id}>
                <a
                  href={
                    "/review/" +
                    encodeURIComponent(organizationId) +
                    "#case-" +
                    encodeURIComponent(item.caseId)
                  }
                >
                  {item.kind === "CASE_ASSIGNED"
                    ? "پرونده‌ای به شما تخصیص یافت"
                    : "تصمیم تازه‌ای برای پرونده ثبت شد"}
                </a>
                {!item.readAt && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void change(item.id + "/read")}
                  >
                    علامت خوانده‌شده
                  </button>
                )}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void change(item.id + "/archive")}
                >
                  بایگانی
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
              صفحهٔ بعد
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
              صفحهٔ اول
            </button>
          )}
        </>
      )}
    </main>
  );
}
