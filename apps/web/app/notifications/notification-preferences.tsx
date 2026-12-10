"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

const channels = [
  "caseAssigned",
  "reviewDecision",
  "workloadReportCompleted",
  "instagramCredentialExpiry",
] as const;
type Preferences = { version: number } & Record<
  (typeof channels)[number],
  boolean
>;

const words = {
  fa: {
    title: "تنظیمات اعلان‌های درون‌برنامه",
    caseAssigned: "تخصیص پرونده",
    reviewDecision: "تصمیم تازهٔ پرونده",
    workloadReportCompleted: "آماده شدن گزارش حجم کار",
    instagramCredentialExpiry: "انقضای مجوز اینستاگرام",
    description: "این تنظیمات روی اعلان‌های آینده اثر دارد.",
    save: "ذخیرهٔ تنظیمات",
    saved: "تنظیمات ذخیره شد.",
    loading: "در حال دریافت تنظیمات…",
    retry: "بارگیری دوباره",
    forbidden: "به تنظیمات این فضای کاری دسترسی ندارید.",
    conflict: "تنظیمات هم‌زمان تغییر کرده است. آخرین نسخه را بارگیری کنید.",
    failure: "امکان دریافت یا ذخیرهٔ تنظیمات وجود ندارد.",
  },
  en: {
    title: "In-app notification preferences",
    caseAssigned: "Case assignments",
    reviewDecision: "New case decisions",
    workloadReportCompleted: "Completed workload reports",
    instagramCredentialExpiry: "Instagram authorization expiry",
    description: "These settings apply to future notifications.",
    save: "Save preferences",
    saved: "Preferences saved.",
    loading: "Loading preferences…",
    retry: "Reload preferences",
    forbidden: "You cannot access preferences for this workspace.",
    conflict: "Preferences changed elsewhere. Reload the current version.",
    failure: "Could not load or save preferences.",
  },
};

export function NotificationPreferences({
  path,
  language,
}: {
  path: string;
  language: "fa" | "en";
}) {
  const copy = words[language];
  const endpoint = path + "/preferences";
  const [settings, setSettings] = useState<Preferences>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<number>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10_000),
          ]),
        });
        if (!response.ok) {
          if (!controller.signal.aborted) {
            setSettings(undefined);
            setStatus(response.status);
          }
          return;
        }
        const data = await response.json();
        if (!controller.signal.aborted) setSettings(data);
      } catch {
        if (!controller.signal.aborted) {
          setSettings(undefined);
          setStatus(500);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    setStatus(undefined);
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify(settings),
      });
      if (!response.ok) {
        setStatus(response.status);
        if (response.status === 403 || response.status === 409)
          setSettings(undefined);
        return;
      }
      setSettings(await response.json());
      setStatus(200);
    } catch {
      setStatus(500);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={copy.title}>
      <h2>{copy.title}</h2>
      {!settings && !status && <p role="status">{copy.loading}</p>}
      {status === 200 && <p role="status">{copy.saved}</p>}
      {status && status !== 200 && (
        <p role="alert">
          {status === 403
            ? copy.forbidden
            : status === 409
              ? copy.conflict
              : copy.failure}{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setStatus(undefined);
              setRevision((value) => value + 1);
            }}
          >
            {copy.retry}
          </button>
        </p>
      )}
      {settings && (
        <form onSubmit={save}>
          <p>{copy.description}</p>
          <fieldset disabled={busy} aria-label={copy.title}>
            {channels.map((kind) => (
              <label key={kind}>
                <input
                  type="checkbox"
                  checked={settings[kind]}
                  onChange={(event) => {
                    setSettings({ ...settings, [kind]: event.target.checked });
                    setStatus(undefined);
                  }}
                />{" "}
                {copy[kind]}
              </label>
            ))}
          </fieldset>
          <button type="submit" disabled={busy}>
            {copy.save}
          </button>
        </form>
      )}
    </section>
  );
}
