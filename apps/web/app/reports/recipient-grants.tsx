"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Grant = {
  id: string;
  direction: "OUTGOING" | "INCOMING";
  scheduleId?: string;
  recipientId?: string;
  recipientEmail?: string;
  state: "OFFERED" | "ACCEPTED" | "REVOKED";
  version: number;
  scope?: "mine" | "team" | "all";
  days?: number;
  format?: string;
  locale?: "fa" | "en";
  cadence?: "daily" | "weekly";
};

type ScheduleChoice = {
  id: string;
  name: string;
  state: string;
  version: number;
};
const labels = {
  fa: {
    title: "گیرندگان گزارش زمان‌بندی‌شده",
    description:
      "هر گیرنده پس از پذیرش، گزارش جداگانه‌ای براساس دسترسی خودش دریافت می‌کند. تغییر زمان‌بندی نیاز به پذیرش دوباره دارد.",
    schedule: "زمان‌بندی",
    email: "ایمیل عضو",
    offer: "پیشنهاد دسترسی",
    accept: "پذیرش",
    revoke: "لغو دسترسی",
    decline: "رد پیشنهاد",
    outgoing: "پیشنهادهای ارسالی",
    incoming: "پیشنهادهای دریافتی",
    empty: "پیشنهادی وجود ندارد.",
    none: "زمان‌بندی فعال وجود ندارد.",
    pending: "در حال دریافت پیشنهادها…",
    reload: "تلاش دوباره",
    error: "دریافت یا تغییر دسترسی ممکن نشد.",
    forbidden: "دسترسی ندارید.",
    changed: "پیشنهاد یا زمان‌بندی تغییر کرده است.",
    states: {
      OFFERED: "در انتظار پذیرش",
      ACCEPTED: "پذیرفته‌شده",
      REVOKED: "لغوشده",
    },
    scopes: { mine: "شخصی", team: "تیمی", all: "همهٔ پرونده‌های مجاز" },
    cadence: { daily: "روزانه", weekly: "هفتگی" },
    locale: { fa: "فارسی", en: "انگلیسی" },
    days: "روز",
  },
  en: {
    title: "Scheduled report recipients",
    description:
      "Each recipient who accepts receives a separate report based on their access. Schedule changes require renewed consent.",
    schedule: "Schedule",
    email: "Member email",
    offer: "Offer access",
    accept: "Accept",
    revoke: "Revoke access",
    decline: "Decline",
    outgoing: "Sent offers",
    incoming: "Received offers",
    empty: "No offers.",
    none: "No active report schedules.",
    pending: "Loading report offers…",
    reload: "Try again",
    error: "Could not load or update report access.",
    forbidden: "Access denied.",
    changed: "The offer or schedule has changed.",
    states: {
      OFFERED: "Awaiting consent",
      ACCEPTED: "Accepted",
      REVOKED: "Revoked",
    },
    scopes: { mine: "Personal", team: "Team", all: "All authorized cases" },
    cadence: { daily: "Daily", weekly: "Weekly" },
    locale: { fa: "Persian", en: "English" },
    days: "days",
  },
};

export function ReportRecipients({
  path,
  schedules,
  language,
  revision,
}: {
  path: string;
  schedules: ScheduleChoice[] | undefined;
  language: "fa" | "en";
  revision: number;
}) {
  const words = labels[language];
  const endpoint = path + "/reports/recipient-grants";
  const [snapshot, setSnapshot] = useState<{
    endpoint: string;
    grants: Grant[];
  }>();
  const grants = snapshot?.endpoint === endpoint ? snapshot.grants : undefined;
  const [error, setError] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const available =
    schedules?.filter((schedule) => schedule.state === "ACTIVE") ?? [];

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
          credentials: "same-origin",
        });
        if (!response.ok) {
          if (!controller.signal.aborted) {
            setSnapshot(undefined);
            setError(response.status);
          }
          return;
        }
        const data = await response.json();
        if (!controller.signal.aborted) setSnapshot({ endpoint, grants: data });
      } catch {
        if (!controller.signal.aborted) {
          setSnapshot(undefined);
          setError(500);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, reload, revision]);

  async function mutate(suffix: string, value: object) {
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(endpoint + suffix, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(value),
      });
      if (!response.ok) {
        setError(response.status);
        return false;
      }
      setReload((current) => current + 1);
      return true;
    } catch {
      setError(500);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function offer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const schedule = available.find(({ id }) => id === values.get("schedule"));
    if (!schedule) return;
    if (
      await mutate("", {
        scheduleId: schedule.id,
        scheduleVersion: schedule.version,
        recipientEmail: String(values.get("email") ?? "").trim(),
      })
    )
      form.reset();
  }

  return (
    <section aria-label={words.title}>
      <h3>{words.title}</h3>
      <p>{words.description}</p>
      {schedules &&
        (available.length > 0 ? (
          <form onSubmit={offer}>
            <label>
              {words.schedule}{" "}
              <select name="schedule">
                {available.map((schedule) => (
                  <option key={schedule.id} value={schedule.id}>
                    {schedule.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {words.email}{" "}
              <input
                name="email"
                type="email"
                maxLength={254}
                required
                dir="ltr"
              />
            </label>
            <button type="submit" disabled={busy}>
              {words.offer}
            </button>
          </form>
        ) : (
          <p>{words.none}</p>
        ))}
      {!grants && !error && <p role="status">{words.pending}</p>}
      {error && (
        <p role="alert">
          {error === 403
            ? words.forbidden
            : error === 409
              ? words.changed
              : words.error}{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setError(undefined);
              setReload((value) => value + 1);
            }}
          >
            {words.reload}
          </button>
        </p>
      )}
      {grants &&
        (["INCOMING", "OUTGOING"] as const).map((direction) => {
          const options = grants.filter(
            (grant) => grant.direction === direction,
          );
          return (
            <section key={direction}>
              <h4>
                {direction === "INCOMING" ? words.incoming : words.outgoing}
              </h4>
              {options.length === 0 && <p>{words.empty}</p>}
              <ul>
                {options.map((grant) => (
                  <li key={grant.id}>
                    {grant.direction === "OUTGOING" && (
                      <bdi>
                        {schedules?.find(({ id }) => id === grant.scheduleId)
                          ?.name ?? grant.scheduleId}{" "}
                        · {grant.recipientEmail}
                      </bdi>
                    )}{" "}
                    {words.states[grant.state]}
                    {grant.scope && grant.cadence && grant.locale && (
                      <span>
                        {" "}
                        · {words.scopes[grant.scope]} · {grant.days}{" "}
                        {words.days} · {words.cadence[grant.cadence]} ·{" "}
                        {words.locale[grant.locale]} ·{" "}
                        {grant.format?.toUpperCase()}
                      </span>
                    )}
                    {grant.direction === "INCOMING" &&
                      grant.state === "OFFERED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void mutate("/" + grant.id + "/decision", {
                              version: grant.version,
                              state: "ACCEPTED",
                            })
                          }
                        >
                          {words.accept}
                        </button>
                      )}
                    {grant.state !== "REVOKED" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void mutate("/" + grant.id + "/decision", {
                            version: grant.version,
                            state: "REVOKED",
                          })
                        }
                      >
                        {grant.direction === "INCOMING" &&
                        grant.state === "OFFERED"
                          ? words.decline
                          : words.revoke}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
    </section>
  );
}
