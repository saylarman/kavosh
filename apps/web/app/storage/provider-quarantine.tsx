"use client";

import { useEffect, useState, type FormEvent } from "react";

type QuarantineEvent = {
  state: "QUARANTINED" | "RELEASED";
  version: number;
  reason: string;
  createdAt: string;
};
type State = {
  quarantinedAt: string | null;
  quarantineVersion: number;
  events: QuarantineEvent[];
  nextBefore: number | null;
};

const copy = {
  fa: {
    title: "قرنطینهٔ رسانه",
    language: "زبان قرنطینه / Quarantine language",
    loading: "در حال دریافت وضعیت…",
    available: "در دسترس",
    quarantined: "در قرنطینه",
    isolate: "قرار دادن در قرنطینه",
    release: "رفع قرنطینه",
    reason: "دلیل",
    password: "گذرواژهٔ فعلی",
    factor: "کد تأیید دومرحله‌ای",
    denied: "دسترسی به اقدام یا فایل مجاز نیست.",
    stale: "وضعیت تغییر کرده است. وضعیت تازه را دریافت کنید.",
    failed: "عملیات قرنطینه امکان‌پذیر نبود.",
    refresh: "به‌روزرسانی وضعیت",
    history: "تاریخچهٔ قرنطینه",
    older: "رویدادهای قدیمی‌تر",
    none: "رویدادی ثبت نشده است.",
  },
  en: {
    title: "Media quarantine",
    language: "زبان قرنطینه / Quarantine language",
    loading: "Loading quarantine status…",
    available: "Available",
    quarantined: "Quarantined",
    isolate: "Quarantine",
    release: "Release quarantine",
    reason: "Reason",
    password: "Current password",
    factor: "Two-factor code",
    denied: "Access to this action or file is unavailable.",
    stale: "The state changed. Refresh before trying again.",
    failed: "The quarantine operation failed.",
    refresh: "Refresh status",
    history: "Quarantine history",
    older: "Older events",
    none: "There are no recorded events.",
  },
};

export function ProviderQuarantine({ path }: { path: string }) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>();
  const [error, setError] = useState<"stale" | "failed" | "denied">();
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [before, setBefore] = useState<number>();
  const words = copy[language];
  const active = Boolean(state?.quarantinedAt);
  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    void fetch(path + (before ? "?before=" + before : ""), {
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
    })
      .then(async (response) => {
        if (!response.ok) {
          if (!request.signal.aborted)
            setError(
              [401, 403, 404].includes(response.status) ? "denied" : "failed",
            );
          return;
        }
        const current: State = await response.json();
        if (!request.signal.aborted) setState(current);
      })
      .catch(() => {
        if (!request.signal.aborted) setError("failed");
      });
    return () => request.abort();
  }, [path, open, before, revision]);

  function refresh(cursor?: number) {
    setError(undefined);
    setState(undefined);
    setBefore(cursor);
    setRevision((value) => value + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setError(undefined);
    setBusy(true);
    try {
      const response = await fetch(path + (active ? "/release" : "/isolate"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          expectedVersion: state.quarantineVersion,
          reason: fields.get("reason"),
          currentPassword: fields.get("currentPassword"),
          factor: fields.get("factor") || undefined,
        }),
      });
      form.reset();
      if (!response.ok) {
        if ([401, 403, 404].includes(response.status)) setState(undefined);
        setError(
          response.status === 409
            ? "stale"
            : [401, 403, 404].includes(response.status)
              ? "denied"
              : "failed",
        );
        return;
      }
      refresh();
    } catch {
      setError("failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) refresh();
      }}
    >
      <summary>{words.title}</summary>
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
      {error && <p role="alert">{words[error]}</p>}
      {open && !state && !error && <p role="status">{words.loading}</p>}
      {open && (
        <button type="button" disabled={busy} onClick={() => refresh()}>
          {words.refresh}
        </button>
      )}
      {state && (
        <>
          <p role="status">{active ? words.quarantined : words.available}</p>
          <form onSubmit={submit}>
            <label>
              {words.reason} <input name="reason" required maxLength={500} />
            </label>
            <label>
              {words.password}{" "}
              <input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                maxLength={1024}
              />
            </label>
            <label>
              {words.factor}{" "}
              <input
                name="factor"
                autoComplete="one-time-code"
                maxLength={22}
                dir="ltr"
              />
            </label>
            <button disabled={busy || error === "stale"}>
              {active ? words.release : words.isolate}
            </button>
          </form>
          <h4>{words.history}</h4>
          {state.events.length === 0 ? (
            <p>{words.none}</p>
          ) : (
            <ol>
              {state.events.map((event) => (
                <li key={event.version}>
                  <time dateTime={event.createdAt}>
                    {new Date(event.createdAt).toLocaleString(language)}
                  </time>{" "}
                  {event.state === "QUARANTINED"
                    ? words.quarantined
                    : words.available}
                  <p dir="auto">{event.reason}</p>
                </li>
              ))}
            </ol>
          )}
          {state.nextBefore && (
            <button
              disabled={busy}
              type="button"
              onClick={() => refresh(state.nextBefore!)}
            >
              {words.older}
            </button>
          )}
        </>
      )}
    </details>
  );
}
