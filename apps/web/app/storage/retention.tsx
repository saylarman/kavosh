"use client";

import { type FormEvent, useState } from "react";

type Policy = {
  id: string;
  version: number;
  detachedRetentionDays: number;
  reason: string;
  effectiveAt: string;
};

type History = { policies: Policy[]; next: number | null };

const labels = {
  fa: {
    title: "نگهداری شواهد جداشده",
    description:
      "نسخهٔ معتبر در زمان جدا شدن شواهد، مدت نگهداری آن را تعیین می‌کند. نسخه‌های جدید روی شواهدی که قبلاً جدا شده‌اند اثر ندارند. شواهد جداشده بدون سیاست معتبر، مشمول پاک‌سازی خودکار نمی‌شوند.",
    load: "مشاهدهٔ سیاست و تاریخچه",
    more: "نسخه‌های قدیمی‌تر",
    empty: "هنوز سیاستی ثبت نشده است.",
    days: "مدت نگهداری (۳۰ تا ۳۶۵۰ روز)",
    reason: "دلیل تغییر",
    password: "رمز عبور فعلی",
    factor: "کد تأیید دومرحله‌ای (در صورت فعال بودن)",
    save: "انتشار نسخهٔ جدید",
    version: "نسخه",
    effective: "زمان اجرا",
    failed:
      "دریافت یا ثبت سیاست ممکن نشد. دسترسی و اطلاعات واردشده را بررسی کنید.",
    stale: "نسخهٔ جدیدتری منتشر شده است. تاریخچه را دوباره بارگیری کنید.",
    saved: "نسخهٔ جدید ثبت شد.",
  },
  en: {
    title: "Detached evidence retention",
    description:
      "The version in effect when evidence was detached determines its retention period. New versions do not change the retention of evidence already detached. Evidence detached without an effective policy is ineligible for automatic cleanup.",
    load: "View policy and history",
    more: "Older versions",
    empty: "No policy has been published.",
    days: "Retention period (30 to 3,650 days)",
    reason: "Reason for change",
    password: "Current password",
    factor: "Two-factor code (if enabled)",
    save: "Publish new version",
    version: "Version",
    effective: "Effective at",
    failed:
      "Could not load or publish the policy. Check your access and the submitted values.",
    stale: "A newer version was published. Reload the policy history.",
    saved: "The new version was published.",
  },
};

export function StorageRetention({
  organizationId,
}: {
  organizationId: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [history, setHistory] = useState<History>();
  const [status, setStatus] = useState<"failed" | "stale" | "saved">();
  const [busy, setBusy] = useState(false);
  const t = labels[language];
  const url = `/api/v1/organizations/${encodeURIComponent(organizationId)}/storage/retention`;

  async function load(before?: number) {
    setBusy(true);
    setStatus(undefined);
    try {
      const response = await fetch(url + (before ? `?before=${before}` : ""), {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const page: History = await response.json();
      setHistory((previous) =>
        before && previous
          ? { ...page, policies: [...previous.policies, ...page.policies] }
          : page,
      );
    } catch {
      setHistory(undefined);
      setStatus("failed");
    } finally {
      setBusy(false);
    }
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!history || busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const factor = String(fields.get("factor")).trim();
    setBusy(true);
    setStatus(undefined);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: history.policies[0]?.version ?? 0,
          detachedRetentionDays: Number(fields.get("days")),
          reason: fields.get("reason"),
          currentPassword: fields.get("password"),
          ...(factor ? { factor } : {}),
        }),
      });
      if (response.status === 409) {
        setStatus("stale");
        return;
      }
      if (!response.ok) throw new Error();
      const current: Policy = await response.json();
      setHistory({
        ...history,
        policies: [current, ...history.policies],
      });
      form.reset();
      setStatus("saved");
    } catch {
      setStatus("failed");
    } finally {
      for (const name of ["password", "factor"]) {
        const field = form.elements.namedItem(name);
        if (field instanceof HTMLInputElement) field.value = "";
      }
      setBusy(false);
    }
  }

  const next = history?.next;
  return (
    <section lang={language} dir={language === "fa" ? "rtl" : "ltr"}>
      <button
        lang={language === "fa" ? "en" : "fa"}
        onClick={() => setLanguage(language === "fa" ? "en" : "fa")}
      >
        {language === "fa" ? "English" : "فارسی"}
      </button>
      <h2>{t.title}</h2>
      <p>{t.description}</p>
      <button disabled={busy} onClick={() => void load()}>
        {t.load}
      </button>
      {status && (
        <p role={status === "saved" ? "status" : "alert"}>{t[status]}</p>
      )}
      {history && (
        <>
          {history.policies.length === 0 && <p>{t.empty}</p>}
          <ol>
            {history.policies.map((policy) => (
              <li key={policy.id}>
                <dl>
                  <dt>{t.version}</dt>
                  <dd>{policy.version}</dd>
                  <dt>{t.days}</dt>
                  <dd>{policy.detachedRetentionDays}</dd>
                  <dt>{t.effective}</dt>
                  <dd>
                    <time dateTime={policy.effectiveAt}>
                      {new Date(policy.effectiveAt).toLocaleString(language)}
                    </time>
                  </dd>
                  <dt>{t.reason}</dt>
                  <dd dir="auto">{policy.reason}</dd>
                </dl>
              </li>
            ))}
          </ol>
          {next && (
            <button disabled={busy} onClick={() => void load(next)}>
              {t.more}
            </button>
          )}
          <form onSubmit={(event) => void publish(event)}>
            <fieldset disabled={busy || status === "stale"}>
              <label>
                {t.days}
                <input name="days" type="number" min={30} max={3650} required />
              </label>
              <label>
                {t.reason}
                <textarea name="reason" maxLength={500} required />
              </label>
              <label>
                {t.password}
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                {t.factor}
                <input
                  name="factor"
                  autoComplete="one-time-code"
                  maxLength={22}
                />
              </label>
              <button type="submit">{t.save}</button>
            </fieldset>
          </form>
        </>
      )}
    </section>
  );
}
