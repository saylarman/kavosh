"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ReportRecipients } from "./recipient-grants";

type Schedule = {
  id: string;
  name: string;
  scope: string;
  days: number;
  locale: string;
  format: string;
  timezone: string;
  cadence: string;
  weekday: number | null;
  localTime: string;
  state: "ACTIVE" | "PAUSED" | "DISABLED";
  version: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
};

const copy = {
  fa: {
    title: "زمان‌بندی گزارش‌ها",
    add: "افزودن زمان‌بندی",
    edit: "ویرایش",
    submit: "ذخیرهٔ زمان‌بندی",
    cancel: "انصراف",
    refresh: "بارگیری دوباره",
    pause: "توقف موقت",
    activate: "فعال‌سازی",
    disable: "غیرفعال‌سازی",
    name: "نام",
    scope: "دامنه",
    days: "بازهٔ گزارش (روز)",
    format: "قالب",
    locale: "زبان فایل",
    timezone: "منطقهٔ زمانی IANA",
    time: "ساعت محلی",
    cadence: "تکرار",
    weekday: "روز هفته",
    daily: "روزانه",
    weekly: "هفتگی",
    next: "اجرای بعدی",
    last: "آخرین نوبت ثبت‌شده",
    policy: "اگر چند نوبت از دست برود، یک گزارش تولید می‌شود.",
    empty: "هنوز زمان‌بندی‌ای وجود ندارد.",
    loading: "در حال بارگیری زمان‌بندی‌ها",
    errors: {
      403: "دسترسی ندارید.",
      409: "زمان‌بندی تغییر کرده است. دوباره بارگیری کنید.",
      400: "مقادیر زمان‌بندی یا منطقهٔ زمانی معتبر نیست.",
    },
    failure: "انجام عملیات ممکن نشد.",
    states: { ACTIVE: "فعال", PAUSED: "متوقف", DISABLED: "غیرفعال" },
    scopes: ["شخصی", "تیمی", "همهٔ پرونده‌های مجاز"],
  },
  en: {
    title: "Report schedules",
    add: "Add schedule",
    edit: "Edit",
    submit: "Save schedule",
    cancel: "Discard changes",
    refresh: "Reload",
    pause: "Pause",
    activate: "Activate",
    disable: "Disable",
    name: "Name",
    scope: "Scope",
    days: "Report range (days)",
    format: "Format",
    locale: "File language",
    timezone: "IANA time zone",
    time: "Local time",
    cadence: "Frequency",
    weekday: "Weekday",
    daily: "Daily",
    weekly: "Weekly",
    next: "Next run",
    last: "Last queued slot",
    policy: "Missed slots produce one consolidated report.",
    empty: "No report schedule exists.",
    loading: "Loading report schedules",
    errors: {
      403: "Access denied.",
      409: "The schedule changed. Reload and try again.",
      400: "Check the schedule values and time zone.",
    },
    failure: "The request could not be completed.",
    states: { ACTIVE: "Active", PAUSED: "Paused", DISABLED: "Disabled" },
    scopes: ["Personal", "Team", "All authorized cases"],
  },
};

export function ReportSchedules({ path }: { path: string }) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const words = copy[language];
  const url = path + "/reports/schedules";
  const [items, setItems] = useState<Schedule[]>();
  const [form, setForm] = useState<Schedule | "new">();
  const [weekly, setWeekly] = useState(false);
  const [error, setError] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    void fetch(url, {
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
      cache: "no-store",
    })
      .then(async (reply) => {
        if (!reply.ok) {
          if (!abort.signal.aborted) setError(reply.status);
          return;
        }
        const rows: Schedule[] = await reply.json();
        if (!abort.signal.aborted) setItems(rows);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(500);
      });
    return () => abort.abort();
  }, [url, refresh]);

  async function change(
    method: "POST" | "PATCH",
    suffix: string,
    data: object,
  ) {
    setBusy(true);
    setError(undefined);
    try {
      const reply = await fetch(url + suffix, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!reply.ok) {
        setError(reply.status);
        return;
      }
      const item: Schedule = await reply.json();
      setItems((rows) =>
        rows?.some(({ id }) => id === item.id)
          ? rows.map((row) => (row.id === item.id ? item : row))
          : [item, ...(rows ?? [])],
      );
      setForm(undefined);
    } catch {
      setError(500);
    } finally {
      setBusy(false);
    }
  }

  const previous = form === "new" ? undefined : form;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void change(
      previous ? "PATCH" : "POST",
      previous ? "/" + previous.id : "",
      {
        name: values.get("name"),
        scope: values.get("scope"),
        days: Number(values.get("days")),
        locale: values.get("locale"),
        format: values.get("format"),
        timezone: values.get("timezone"),
        localTime: values.get("localTime"),
        cadence: weekly ? "weekly" : "daily",
        weekday: weekly ? Number(values.get("weekday")) : null,
        ...(previous ? { version: previous.version } : {}),
      },
    );
  }

  function switchState(item: Schedule, state: Schedule["state"]) {
    void change("POST", "/" + item.id + "/state", {
      state,
      version: item.version,
    });
  }

  function date(value: string, timezone: string) {
    return new Intl.DateTimeFormat(language, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone,
    }).format(new Date(value));
  }

  return (
    <section
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
      aria-label={words.title}
    >
      <h2>{words.title}</h2>
      <select
        aria-label="زبان / Language"
        value={language}
        onChange={(event) =>
          setLanguage(event.target.value === "en" ? "en" : "fa")
        }
      >
        <option value="fa">فارسی</option>
        <option value="en">English</option>
      </select>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setError(undefined);
          setRefresh((n) => n + 1);
        }}
      >
        {words.refresh}
      </button>
      {error && (
        <p role="alert">
          {words.errors[error as keyof typeof words.errors] ?? words.failure}
        </p>
      )}
      {!items && !error && <p role="status">{words.loading}</p>}
      {items && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setWeekly(false);
              setForm("new");
            }}
          >
            {words.add}
          </button>
          {!items.length && <p>{words.empty}</p>}
          {items.length > 0 && (
            <ul>
              {items.map((item) => (
                <li key={item.id}>
                  <bdi>{item.name}</bdi> · {words.states[item.state]} ·{" "}
                  <bdi>
                    {item.localTime} {item.timezone}
                  </bdi>
                  {item.nextRunAt && (
                    <p>
                      {words.next}{" "}
                      <time dateTime={item.nextRunAt}>
                        {date(item.nextRunAt, item.timezone)}
                      </time>
                    </p>
                  )}
                  {item.lastRunAt && (
                    <p>
                      {words.last}{" "}
                      <time dateTime={item.lastRunAt}>
                        {date(item.lastRunAt, item.timezone)}
                      </time>
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setWeekly(item.cadence === "weekly");
                      setForm(item);
                    }}
                  >
                    {words.edit}
                  </button>
                  {item.state === "ACTIVE" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => switchState(item, "PAUSED")}
                    >
                      {words.pause}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => switchState(item, "ACTIVE")}
                    >
                      {words.activate}
                    </button>
                  )}
                  {item.state !== "DISABLED" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => switchState(item, "DISABLED")}
                    >
                      {words.disable}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {form && (
        <form key={previous?.id ?? "new"} onSubmit={submit}>
          <label>
            {words.name}{" "}
            <input
              name="name"
              defaultValue={previous?.name}
              maxLength={100}
              required
            />
          </label>
          <label>
            {words.scope}{" "}
            <select name="scope" defaultValue={previous?.scope}>
              {["mine", "team", "all"].map((scope, index) => (
                <option key={scope} value={scope}>
                  {words.scopes[index]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {words.days}{" "}
            <select name="days" defaultValue={previous?.days ?? 30}>
              {[7, 30, 90].map((days) => (
                <option key={days}>{days}</option>
              ))}
            </select>
          </label>
          <label>
            {words.locale}{" "}
            <select name="locale" defaultValue={previous?.locale ?? language}>
              <option value="fa">فارسی</option>
              <option value="en">English</option>
            </select>
          </label>
          <label>
            {words.format}{" "}
            <select name="format" defaultValue={previous?.format}>
              <option value="xlsx">XLSX</option>
              <option value="pdf">PDF</option>
            </select>
          </label>
          <label>
            {words.timezone}{" "}
            <input
              name="timezone"
              dir="ltr"
              defaultValue={previous?.timezone ?? "Asia/Tehran"}
              maxLength={80}
              required
            />
          </label>
          <label>
            {words.time}{" "}
            <input
              type="time"
              name="localTime"
              defaultValue={previous?.localTime ?? "09:00"}
              required
            />
          </label>
          <label>
            {words.cadence}{" "}
            <select
              value={weekly ? "weekly" : "daily"}
              onChange={(event) => setWeekly(event.target.value === "weekly")}
            >
              <option value="daily">{words.daily}</option>
              <option value="weekly">{words.weekly}</option>
            </select>
          </label>
          {weekly && (
            <label>
              {words.weekday}{" "}
              <select name="weekday" defaultValue={previous?.weekday ?? 0}>
                {Array.from({ length: 7 }, (_, index) => (
                  <option key={index} value={index}>
                    {new Intl.DateTimeFormat(language, {
                      weekday: "long",
                      timeZone: "UTC",
                    }).format(new Date(Date.UTC(2026, 0, 4 + index)))}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p>{words.policy}</p>
          <button disabled={busy}>{words.submit}</button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setForm(undefined)}
          >
            {words.cancel}
          </button>
        </form>
      )}
      <ReportRecipients
        path={path}
        schedules={items}
        language={language}
        revision={refresh}
      />
    </section>
  );
}
