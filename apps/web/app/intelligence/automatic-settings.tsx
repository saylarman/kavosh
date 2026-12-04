"use client";

import { useEffect, useState } from "react";

type Policy = {
  enabled: boolean;
  matchedOnly: boolean;
  claudeSourceId: string | null;
};
type Status = "loading" | "ready" | "denied" | "failed" | "saved";

const words = {
  fa: {
    title: "تحلیل محلی خودکار",
    enable: "فعال‌سازی تحلیل خودکار",
    matching: "فقط مشاهده‌های منطبق با قوانین مالک منبع",
    source: "شناسهٔ منبع اینستاگرام تحت مالکیت برای تحلیل با کلود (اختیاری)",
    save: "ذخیرهٔ سیاست",
    loading: "در حال دریافت سیاست…",
    denied: "برای مدیریت سیاست تحلیل دسترسی ندارید.",
    failed: "دریافت یا ذخیرهٔ سیاست ممکن نشد.",
    saved: "سیاست ذخیره شد.",
  },
  en: {
    title: "Automatic local analysis",
    enable: "Enable automatic analysis",
    matching: "Only observations matched by a source owner’s rule",
    source: "Owned Instagram source ID for Claude analysis (optional)",
    save: "Save policy",
    loading: "Loading policy…",
    denied: "You cannot manage the analysis policy.",
    failed: "Could not load or save the policy.",
    saved: "Policy saved.",
  },
};

export function AutomaticSettings({
  organizationId,
}: {
  organizationId: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [status, setStatus] = useState<Status>("loading");
  const [policy, setPolicy] = useState<Policy>();
  const [saving, setSaving] = useState(false);
  const t = words[language];
  const url =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/intelligence/automatic";
  useEffect(() => {
    const request = new AbortController();
    void fetch(url, { signal: request.signal, cache: "no-store" })
      .then(async (response) => {
        if (request.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setStatus("denied");
          return;
        }
        if (!response.ok) throw new Error();
        const current: Policy = await response.json();
        if (request.signal.aborted) return;
        setPolicy({
          enabled: current.enabled,
          matchedOnly: current.matchedOnly,
          claudeSourceId: current.claudeSourceId,
        });
        setStatus("ready");
      })
      .catch(() => {
        if (!request.signal.aborted) setStatus("failed");
      });
    return () => request.abort();
  }, [url]);

  async function save() {
    setSaving(true);
    try {
      const response = await fetch(url, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(policy),
      });
      if (response.status === 401 || response.status === 403) {
        setPolicy(undefined);
        setStatus("denied");
      } else setStatus(response.ok ? "saved" : "failed");
    } catch {
      setStatus("failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-label={t.title}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2>{t.title}</h2>
      <label>
        زبان / Language{" "}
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
      {status !== "ready" && (
        <p
          role={status === "denied" || status === "failed" ? "alert" : "status"}
        >
          {t[status]}
        </p>
      )}
      {policy && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label>
            <input
              type="checkbox"
              checked={policy.enabled}
              onChange={(event) =>
                setPolicy({ ...policy, enabled: event.target.checked })
              }
              disabled={saving}
            />{" "}
            {t.enable}
          </label>
          <label>
            <input
              type="checkbox"
              checked={policy.matchedOnly}
              onChange={(event) =>
                setPolicy({ ...policy, matchedOnly: event.target.checked })
              }
              disabled={saving}
            />{" "}
            {t.matching}
          </label>
          <label>
            {t.source}{" "}
            <input
              value={policy.claudeSourceId ?? ""}
              onChange={(event) =>
                setPolicy({
                  ...policy,
                  claudeSourceId: event.target.value.trim() || null,
                })
              }
              pattern="[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}"
              disabled={saving}
            />
          </label>
          <button disabled={saving}>{t.save}</button>
        </form>
      )}
    </section>
  );
}
