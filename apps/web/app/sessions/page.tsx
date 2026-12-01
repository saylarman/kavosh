"use client";
import Link from "next/link";

import { useState } from "react";
import type { FormEvent } from "react";

type Session = { id: string; createdAt: string; expiresAt: string };
const dates = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export default function SessionsPage() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [mfa, setMfa] = useState(false);

  async function loadSessions() {
    const response = await fetch("/api/v1/sessions", { cache: "no-store" });
    if (response.status === 401) {
      setSessions(null);
      setMessage("برای مشاهده نشست‌ها وارد شوید.");
      return;
    }
    if (!response.ok) throw new Error("Session request failed");
    setSessions((await response.json()) as Session[]);
  }

  async function run(operation: () => Promise<void>) {
    setPending(true);
    setMessage("");
    try {
      await operation();
    } catch {
      setMessage("ارتباط با سامانه برقرار نشد. دوباره تلاش کنید.");
    } finally {
      setPending(false);
    }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void run(async () => {
      const response = await fetch("/api/v1/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: values.get("email"),
          password: values.get("password"),
          ...(mfa ? { factor: values.get("factor") } : {}),
        }),
      });
      if (response.status === 202) {
        setMfa(true);
        setMessage("رمز برنامه یا کد بازیابی را وارد کنید.");
        return;
      }
      if (response.status === 401 || response.status === 400) {
        setMessage(
          mfa
            ? "اطلاعات ورود یا عامل دوم پذیرفته نشد."
            : "ایمیل یا گذرواژه پذیرفته نشد.",
        );
        return;
      }
      if (response.status === 429) {
        setMessage("تعداد تلاش‌ها زیاد است. کمی صبر کنید و دوباره تلاش کنید.");
        return;
      }
      if (!response.ok) throw new Error("Login request failed");
      setMfa(false);
      form.reset();
      await loadSessions();
    });
  }

  function revoke(path: string) {
    if (!window.confirm("نشست انتخاب‌شده پایان یابد؟")) return;
    void run(async () => {
      const response = await fetch("/api/v1/sessions" + path, {
        method: "DELETE",
      });
      if (!response.ok && response.status !== 401)
        throw new Error("Revocation request failed");
      await loadSessions();
    });
  }

  return (
    <main>
      <h1>نشست‌های کاربری</h1>
      <p role="status">{pending ? "در حال انجام…" : message}</p>
      {sessions === null ? (
        <form onSubmit={login}>
          <label>
            ایمیل{" "}
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              dir="ltr"
            />
          </label>
          <label>
            گذرواژه{" "}
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
            />
          </label>
          {mfa && (
            <label>
              رمز برنامه یا کد بازیابی{" "}
              <input
                name="factor"
                autoComplete="one-time-code"
                dir="ltr"
                required
              />
            </label>
          )}
          <button type="submit" disabled={pending}>
            ورود
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void run(loadSessions)}
          >
            بررسی نشست موجود
          </button>
        </form>
      ) : (
        <>
          <Link href="/security">امنیت حساب</Link>
          <button disabled={pending} onClick={() => revoke("/current")}>
            خروج
          </button>
          <button disabled={pending} onClick={() => revoke("")}>
            خروج از همه نشست‌ها
          </button>
          {sessions.length === 0 ? (
            <p>نشست فعالی وجود ندارد.</p>
          ) : (
            <ul>
              {sessions.map((session) => (
                <li key={session.id}>
                  ایجاد {dates.format(new Date(session.createdAt))}، انقضا{" "}
                  {dates.format(new Date(session.expiresAt))}
                  {" UTC "}
                  <button
                    disabled={pending}
                    onClick={() => revoke("/" + session.id)}
                  >
                    پایان نشست
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Link href="/account-action">تأیید یا بازیابی حساب</Link>
    </main>
  );
}
