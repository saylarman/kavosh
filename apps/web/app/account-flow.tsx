"use client";
import Link from "next/link";
import type { FormEvent } from "react";
import { useEffect, useRef, useState } from "react";

type Result =
  "complete" | "requested" | "invited-account" | "failed" | "offline";

export function AccountFlow({ invitation = false }: { invitation?: boolean }) {
  const [language, setLanguage] = useState("fa");
  const [token, setToken] = useState("");
  const [result, setResult] = useState<Result>();
  const [invalidLink, setInvalidLink] = useState(false);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const activeRequest = useRef<AbortController>(null);
  const fa = language === "fa";
  const label = (persian: string, english: string) => (fa ? persian : english);
  useEffect(() => {
    function consumeLink() {
      const { hash, pathname, search } = window.location;
      const value = hash.slice(1);
      if (!value) return;
      activeRequest.current?.abort();
      activeRequest.current = null;
      setPending(false);
      const valid = /^[A-Za-z0-9_-]{43}$/u.test(value);
      setToken(valid ? value : "");
      setInvalidLink(!valid);
      setResult(undefined);
      setDone(false);
      window.history.replaceState(window.history.state, "", pathname + search);
    }

    consumeLink();
    window.addEventListener("hashchange", consumeLink);
    return () => {
      activeRequest.current?.abort();
      window.removeEventListener("hashchange", consumeLink);
    };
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
    const controller = new AbortController();
    activeRequest.current?.abort();
    activeRequest.current = controller;
    setPending(true);
    setResult(undefined);
    setInvalidLink(false);
    try {
      const response = await fetch("/api/v1/" + path, {
        method: "POST",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(20_000),
        ]),
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setResult(
          response.status === 403 && invitation ? "invited-account" : "failed",
        );
        return;
      }
      setResult(invitation || token ? "complete" : "requested");
      if (invitation || token) {
        setDone(true);
        setToken("");
      }
    } catch {
      if (!controller.signal.aborted) setResult("offline");
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        if (!controller.signal.aborted) setPending(false);
      }
    }
  }
  const messages = {
    complete: label(
      "عملیات انجام شد. اکنون وارد شوید.",
      "Action completed. You can now sign in.",
    ),
    requested: label(
      "اگر حساب واجد شرایط باشد، ایمیل راهنما ارسال می‌شود.",
      "If eligible, the account will receive an email.",
    ),
    "invited-account": label(
      "برای پذیرش با حساب دعوت‌شده وارد شوید.",
      "Sign in with the invited account to accept.",
    ),
    failed: label(
      "درخواست انجام نشد. پیوند، گذرواژه یا محدودیت تلاش‌ها را بررسی کنید.",
      "Check the link, password, or request limits and try again.",
    ),
    offline: label("اتصال برقرار نشد.", "Could not connect."),
  };
  const failure =
    result === "failed" || result === "offline" || result === "invited-account";
  return (
    <main dir={fa ? "rtl" : "ltr"} lang={language}>
      <label>
        {label("زبان", "Language")}{" "}
        <select
          aria-label={label("زبان", "Language")}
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
          : result && !failure
            ? messages[result]
            : ""}
      </p>
      {invalidLink && (
        <p role="alert">
          {label("ساختار پیوند معتبر نیست.", "The link format is invalid.")}
        </p>
      )}
      {failure && <p role="alert">{messages[result]}</p>}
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
