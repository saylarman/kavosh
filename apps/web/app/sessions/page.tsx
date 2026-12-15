"use client";
import Link from "next/link";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import styles from "./sessions.module.css";

type Session = { id: string; createdAt: string; expiresAt: string };
const copy = {
  fa: {
    brand: "کاوش",
    heading: "ورود به کاوش",
    sessions: "نشست‌های کاربری",
    email: "ایمیل",
    password: "گذرواژه",
    show: "نمایش گذرواژه",
    hide: "پنهان کردن گذرواژه",
    factor: "رمز برنامه یا کد بازیابی",
    login: "ورود",
    check: "بررسی نشست موجود",
    security: "امنیت حساب",
    logout: "خروج",
    all: "خروج از همه نشست‌ها",
    none: "نشست فعالی وجود ندارد.",
    created: "ایجاد",
    expires: "انقضا",
    revoke: "پایان نشست",
    confirm: "نشست انتخاب‌شده پایان یابد؟",
    account: "تأیید یا بازیابی حساب",
    invitation: "پذیرش دعوت‌نامه",
    pending: "در حال انجام…",
    signIn: "برای مشاهده نشست‌ها وارد شوید.",
    connectionError: "ارتباط با سامانه برقرار نشد. دوباره تلاش کنید.",
    enterSecondFactor: "رمز برنامه یا کد بازیابی را وارد کنید.",
    credentials: "ایمیل یا گذرواژه پذیرفته نشد.",
    credentialsWithFactor: "اطلاعات ورود یا عامل دوم پذیرفته نشد.",
    rateLimit: "تعداد تلاش‌ها زیاد است. کمی صبر کنید و دوباره تلاش کنید.",
    theme: "ظاهر",
    system: "سامانه",
    light: "روشن",
    dark: "تاریک",
  },
  en: {
    brand: "Kavosh",
    heading: "Sign in to Kavosh",
    sessions: "Account sessions",
    email: "Email",
    password: "Password",
    show: "Show password",
    hide: "Hide password",
    factor: "Authenticator or recovery code",
    login: "Sign in",
    check: "Check existing session",
    security: "Account security",
    logout: "Sign out",
    all: "Sign out of all sessions",
    none: "There are no active sessions.",
    created: "Created",
    expires: "Expires",
    revoke: "End session",
    confirm: "End the selected session?",
    account: "Verify or recover your account",
    invitation: "Accept invitation",
    pending: "Working…",
    signIn: "Sign in to view your sessions.",
    connectionError: "The service could not be reached. Try again.",
    enterSecondFactor: "Enter an authenticator or recovery code.",
    credentials: "The email or password was not accepted.",
    credentialsWithFactor:
      "The credentials or second factor were not accepted.",
    rateLimit: "Too many attempts. Wait a moment and try again.",
    theme: "Appearance",
    system: "System",
    light: "Light",
    dark: "Dark",
  },
};

type Message =
  | "signIn"
  | "connectionError"
  | "enterSecondFactor"
  | "credentials"
  | "credentialsWithFactor"
  | "rateLimit";

export default function SessionsPage() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, setPending] = useState(false);
  const [mfa, setMfa] = useState(false);
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [theme, setTheme] = useState<"system" | "light" | "dark">("system");
  const [showPassword, setShowPassword] = useState(false);
  const labels = copy[language];
  useEffect(() => {
    const root = document.documentElement;
    const original = {
      language: root.lang,
      direction: root.dir,
      theme: root.dataset.theme,
    };
    root.lang = language;
    root.dir = language === "fa" ? "rtl" : "ltr";
    root.dataset.theme = theme;
    return () => {
      root.lang = original.language;
      root.dir = original.direction;
      if (original.theme === undefined) delete root.dataset.theme;
      else root.dataset.theme = original.theme;
    };
  }, [language, theme]);
  const dates = new Intl.DateTimeFormat(language === "fa" ? "fa-IR" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });

  async function loadSessions() {
    const response = await fetch("/api/v1/sessions", { cache: "no-store" });
    if (response.status === 401) {
      setSessions(null);
      setMessage("signIn");
      return;
    }
    if (!response.ok) throw new Error("Session request failed");
    setSessions((await response.json()) as Session[]);
  }

  async function run(operation: () => Promise<void>) {
    setPending(true);
    setMessage(null);
    try {
      await operation();
    } catch {
      setMessage("connectionError");
    } finally {
      setPending(false);
    }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setShowPassword(false);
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
        setMessage("enterSecondFactor");
        return;
      }
      if (response.status === 401 || response.status === 400) {
        setMessage(mfa ? "credentialsWithFactor" : "credentials");
        return;
      }
      if (response.status === 429) {
        setMessage("rateLimit");
        return;
      }
      if (!response.ok) throw new Error("Login request failed");
      setMfa(false);
      form.reset();
      await loadSessions();
    });
  }

  function revoke(path: string) {
    if (!window.confirm(labels.confirm)) return;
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
    <main
      className={styles.page}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
      data-theme={theme}
    >
      <header className={styles.header}>
        <Link className={styles.brand} href="/">
          {labels.brand}
        </Link>
        <div className={styles.preferences}>
          <label>
            زبان / Language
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
            {labels.theme}
            <select
              value={theme}
              onChange={(event) => {
                const value = event.target.value;
                setTheme(
                  value === "light" || value === "dark" ? value : "system",
                );
              }}
            >
              <option value="system">{labels.system}</option>
              <option value="light">{labels.light}</option>
              <option value="dark">{labels.dark}</option>
            </select>
          </label>
        </div>
      </header>
      <h1>{sessions === null ? labels.heading : labels.sessions}</h1>
      <p role={message && message !== "enterSecondFactor" ? "alert" : "status"}>
        {pending ? labels.pending : message && labels[message]}
      </p>
      {sessions === null ? (
        <form onSubmit={login}>
          <label>
            {labels.email}
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              dir="ltr"
            />
          </label>
          <div className={styles.password}>
            <label>
              {labels.password}
              <input
                name="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
              />
            </label>
            <button
              type="button"
              className={styles.visibility}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? labels.hide : labels.show}
            </button>
          </div>
          {mfa && (
            <label>
              {labels.factor}
              <input
                name="factor"
                autoComplete="one-time-code"
                dir="ltr"
                required
              />
            </label>
          )}
          <button type="submit" disabled={pending}>
            {labels.login}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void run(loadSessions)}
          >
            {labels.check}
          </button>
        </form>
      ) : (
        <>
          <Link href="/security">{labels.security}</Link>
          <button disabled={pending} onClick={() => revoke("/current")}>
            {labels.logout}
          </button>
          <button disabled={pending} onClick={() => revoke("")}>
            {labels.all}
          </button>
          {sessions.length === 0 ? (
            <p>{labels.none}</p>
          ) : (
            <ul>
              {sessions.map((session) => (
                <li key={session.id}>
                  {labels.created} {dates.format(new Date(session.createdAt))} ·{" "}
                  {labels.expires} {dates.format(new Date(session.expiresAt))}
                  {" UTC "}
                  <button
                    disabled={pending}
                    onClick={() => revoke("/" + session.id)}
                  >
                    {labels.revoke}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <nav className={styles.account}>
        <Link href="/account-action">{labels.account}</Link>
        {sessions === null && (
          <Link href="/invitation">{labels.invitation}</Link>
        )}
      </nav>
    </main>
  );
}
