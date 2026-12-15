"use client";
import Link from "next/link";
import type { FormEvent } from "react";
import { useEffect, useState } from "react";

export function AccountFlow({ invitation = false }: { invitation?: boolean }) {
  const [language, setLanguage] = useState("fa");
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const fa = language === "fa";
  const label = (persian: string, english: string) => (fa ? persian : english);
  useEffect(() => {
    const value = window.location.hash.slice(1);
    if (/^[A-Za-z0-9_-]{43}$/u.test(value)) {
      setToken(value);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const path = invitation
      ? "invitations/accept"
      : token
        ? "account-actions/confirm"
        : "account-actions/request";
    const password = values.get("password");
    const payload =
      invitation || token
        ? { token, ...(password ? { password } : {}) }
        : { email: values.get("email"), kind: values.get("kind") };
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/v1/" + path, {
        method: "POST",
        signal: AbortSignal.timeout(20_000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        setMessage(
          response.status === 403 && invitation
            ? label(
                "برای پذیرش با حساب دعوت‌شده وارد شوید.",
                "Sign in with the invited account to accept.",
              )
            : label(
                "درخواست انجام نشد. پیوند، گذرواژه یا محدودیت تلاش‌ها را بررسی کنید.",
                "Check the link, password, or request limits and try again.",
              ),
        );
        return;
      }
      setMessage(
        invitation || token
          ? label(
              "عملیات انجام شد. اکنون وارد شوید.",
              "Action completed. You can now sign in.",
            )
          : label(
              "اگر حساب واجد شرایط باشد، ایمیل راهنما ارسال می‌شود.",
              "If eligible, the account will receive an email.",
            ),
      );
      if (invitation || token) {
        setDone(true);
        setToken("");
      }
    } catch {
      setMessage(label("اتصال برقرار نشد.", "Could not connect."));
    } finally {
      setPending(false);
    }
  }
  return (
    <main dir={fa ? "rtl" : "ltr"} lang={language}>
      <label>
        {label("زبان", "Language")}{" "}
        <select
          value={language}
          onChange={(event) => setLanguage(event.target.value)}
        >
          <option value="fa">فارسی</option>
          <option value="en">English</option>
        </select>
      </label>
      <h1>
        {invitation
          ? label("پذیرش دعوت‌نامه", "Accept invitation")
          : label("تأیید یا بازیابی حساب", "Verify or recover your account")}
      </h1>
      <p role="status">
        {pending
          ? label("در حال بررسی درخواست…", "Checking the request…")
          : message}
      </p>
      {!done &&
        (invitation && !token ? (
          <p>
            {label(
              "پیوند دعوت را از ایمیل باز کنید.",
              "Open the invitation link from your email.",
            )}
          </p>
        ) : (
          <form onSubmit={submit}>
            {invitation || token ? (
              <label>
                {label(
                  "گذرواژه جدید برای فعال‌سازی یا بازیابی",
                  "New password for activation or reset",
                )}{" "}
                <input
                  type="password"
                  autoComplete="new-password"
                  name="password"
                  minLength={15}
                  maxLength={1024}
                />
              </label>
            ) : (
              <>
                <label>
                  {label("ایمیل", "Email")}{" "}
                  <input
                    type="email"
                    name="email"
                    required
                    autoComplete="email"
                    dir="ltr"
                  />
                </label>
                <label>
                  {label("نوع درخواست", "Request type")}{" "}
                  <select name="kind">
                    <option value="RESET">
                      {label("بازیابی گذرواژه", "Reset password")}
                    </option>
                    <option value="VERIFY">
                      {label(
                        "ارسال پیوند تأیید ایمیل",
                        "Send verification link",
                      )}
                    </option>
                  </select>
                </label>
              </>
            )}
            <button type="submit" disabled={pending}>
              {label("ادامه", "Continue")}
            </button>
          </form>
        ))}
      <Link href="/sessions">{label("رفتن به ورود", "Go to sign in")}</Link>
    </main>
  );
}
