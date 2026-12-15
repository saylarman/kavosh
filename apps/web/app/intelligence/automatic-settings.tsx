"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Policy = {
  enabled: boolean;
  matchedOnly: boolean;
  claudeSourceId: string | null;
};
type Status = "loading" | "ready" | "denied" | "failed" | "saved";
type Activity = {
  counts: { mode: string; status: string; count: number }[];
  recent: {
    id: string;
    observationId: string;
    mode: string;
    status: string;
    attempts: number;
    createdAt: string;
    finishedAt: string | null;
    automaticPolicyVersion: number;
  }[];
};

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
    activity: "فعالیت تحلیل خودکار من در ۳۰ روز گذشته",
    refresh: "دریافت فعالیت",
    activityLoading: "در حال دریافت فعالیت تحلیل…",
    activityError: "دریافت فعالیت تحلیل ممکن نشد.",
    activityEmpty: "اجرای خودکار مجازی در این بازه ثبت نشده است.",
    counts: "تعداد اجراها به تفکیک روش و وضعیت",
    mode: "روش",
    state: "وضعیت",
    count: "تعداد",
    recent: "۱۰ اجرای اخیر",
    observation: "باز کردن مشاهده",
    attempts: "تلاش‌ها",
    policyVersion: "نسخهٔ سیاست",
    created: "ایجاد",
    finished: "پایان",
    modes: { DETERMINISTIC: "قطعی محلی", CLAUDE: "کلود" },
    states: {
      QUEUED: "در صف",
      RUNNING: "در حال اجرا",
      SUCCEEDED: "موفق",
      FAILED: "ناموفق",
      CANCELLED: "لغوشده",
    },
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
    activity: "My automatic analysis activity over the past 30 days",
    refresh: "Load analysis activity",
    activityLoading: "Loading analysis activity…",
    activityError: "Could not load analysis activity.",
    activityEmpty: "No authorized automatic runs were recorded in this period.",
    counts: "Runs by method and status",
    mode: "Method",
    state: "Status",
    count: "Count",
    recent: "10 most recent runs",
    observation: "Open observation",
    attempts: "Attempts",
    policyVersion: "Policy version",
    created: "Created",
    finished: "Finished",
    modes: { DETERMINISTIC: "Local deterministic", CLAUDE: "Claude" },
    states: {
      QUEUED: "Queued",
      RUNNING: "Running",
      SUCCEEDED: "Succeeded",
      FAILED: "Failed",
      CANCELLED: "Cancelled",
    },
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
  const [activity, setActivity] = useState<Activity>();
  const [activityStatus, setActivityStatus] = useState<
    "activityLoading" | "activityError"
  >();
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

  async function loadActivity() {
    setActivity(undefined);
    setActivityStatus("activityLoading");
    try {
      const response = await fetch(url + "/activity", {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error();
      const current: Activity = await response.json();
      setActivity(current);
      setActivityStatus(undefined);
    } catch {
      setActivityStatus("activityError");
    }
  }

  const locale = language === "fa" ? "fa-IR" : "en-GB";
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const modeName = (mode: string) =>
    t.modes[mode as keyof typeof t.modes] ?? mode;
  const stateName = (state: string) =>
    t.states[state as keyof typeof t.states] ?? state;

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
      {policy && (
        <section aria-label={t.activity}>
          <h3>{t.activity}</h3>
          <button
            type="button"
            disabled={activityStatus === "activityLoading"}
            onClick={() => void loadActivity()}
          >
            {t.refresh}
          </button>
          {activityStatus && (
            <p role={activityStatus === "activityError" ? "alert" : "status"}>
              {t[activityStatus]}
            </p>
          )}
          {activity && activity.counts.length === 0 && <p>{t.activityEmpty}</p>}
          {activity && activity.counts.length > 0 && (
            <>
              <table>
                <caption>{t.counts}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t.mode}</th>
                    <th scope="col">{t.state}</th>
                    <th scope="col">{t.count}</th>
                  </tr>
                </thead>
                <tbody>
                  {activity.counts.map(({ mode, status, count }) => (
                    <tr key={mode + status}>
                      <td>{modeName(mode)}</td>
                      <td>{stateName(status)}</td>
                      <td>{count.toLocaleString(locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h4>{t.recent}</h4>
              <ul>
                {activity.recent.map((row) => (
                  <li key={row.id}>
                    <strong>
                      {modeName(row.mode)} · {stateName(row.status)}
                    </strong>
                    <span>
                      {t.attempts} {row.attempts.toLocaleString(locale)} ·{" "}
                      {t.policyVersion}{" "}
                      {row.automaticPolicyVersion.toLocaleString(locale)}
                    </span>
                    <span>
                      {t.created}{" "}
                      <time dateTime={row.createdAt}>
                        {time.format(new Date(row.createdAt))} UTC
                      </time>
                    </span>
                    {row.finishedAt && (
                      <span>
                        {t.finished}{" "}
                        <time dateTime={row.finishedAt}>
                          {time.format(new Date(row.finishedAt))} UTC
                        </time>
                      </span>
                    )}
                    <Link
                      href={
                        "/intelligence/" +
                        organizationId +
                        "/observations/" +
                        row.observationId
                      }
                    >
                      {t.observation}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </section>
  );
}
