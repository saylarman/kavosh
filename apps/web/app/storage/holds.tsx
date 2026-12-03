"use client";

import { type FormEvent, useState } from "react";

type Event = { reason: string; createdAt: string; actorId: string | null };
type Hold = Event & {
  id: string;
  version: number;
  state: "ACTIVE" | "RELEASED";
  release: Event | null;
};
type Page = { holds: Hold[]; next: string | null };

const translations = {
  fa: {
    title: "حفاظت از فایل",
    show: "نمایش تاریخچهٔ حفاظت",
    create: "ثبت دستور حفاظت",
    release: "رفع حفاظت",
    active: "فعال",
    released: "رفع‌شده",
    reason: "دلیل",
    password: "گذرواژهٔ فعلی",
    factor: "کد دومرحله‌ای (در صورت فعال بودن)",
    more: "موارد بیشتر",
    empty: "برای این فایل دستور حفاظتی ثبت نشده است.",
    error: "عملیات ممکن نشد. دسترسی و اطلاعات واردشده را بررسی کنید.",
    stale: "دستور حفاظت تغییر کرده است. تاریخچه را دوباره بارگیری کنید.",
    saved: "تغییر ثبت شد.",
    back: "بازگشت",
  },
  en: {
    title: "File preservation",
    show: "Show preservation history",
    create: "Place a preservation hold",
    release: "Release hold",
    active: "Active",
    released: "Released",
    reason: "Reason",
    password: "Current password",
    factor: "Two-factor code (if enabled)",
    more: "More holds",
    empty: "This file has no preservation holds.",
    error: "The operation failed. Check your access and the submitted values.",
    stale: "The hold has changed. Reload the history.",
    saved: "The change was saved.",
    back: "Back",
  },
};

export function EvidenceHolds({
  organizationId,
  fileId,
}: {
  organizationId: string;
  fileId: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [page, setPage] = useState<Page>();
  const [selected, setSelected] = useState<Hold>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"error" | "stale" | "saved">();
  const labels = translations[language];
  const url =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/storage/evidence/" +
    encodeURIComponent(fileId) +
    "/holds";

  async function load(after?: string) {
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await fetch(
        url + (after ? "?after=" + encodeURIComponent(after) : ""),
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error();
      const result: Page = await response.json();
      setPage((current) =>
        !after || !current
          ? result
          : {
              holds: [
                ...new Map(
                  [...current.holds, ...result.holds].map((hold) => [
                    hold.id,
                    hold,
                  ]),
                ).values(),
              ],
              next: result.next,
            },
      );
      setSelected(undefined);
    } catch {
      setMessage("error");
      setPage(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const factor = values.get("factor");
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await fetch(
        selected ? url + "/" + selected.id + "/release" : url,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            reason: values.get("reason"),
            currentPassword: values.get("password"),
            ...(factor ? { factor } : {}),
            ...(selected ? { expectedVersion: selected.version } : {}),
          }),
        },
      );
      if (response.status === 409) {
        setMessage("stale");
        return;
      }
      if (!response.ok) throw new Error();
      const hold: Hold = await response.json();
      setPage((current) => ({
        holds: [
          hold,
          ...(current?.holds ?? []).filter(({ id }) => id !== hold.id),
        ],
        next: current?.next ?? null,
      }));
      setSelected(undefined);
      setMessage("saved");
    } catch {
      setMessage("error");
    } finally {
      form.reset();
      setBusy(false);
    }
  }

  const date = (timestamp: string) =>
    new Date(timestamp).toLocaleString(language === "fa" ? "fa-IR" : "en-US");
  return (
    <section
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
      aria-label={labels.title}
    >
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
      <button type="button" disabled={busy} onClick={() => void load()}>
        {labels.show}
      </button>
      {message && (
        <p role={message === "saved" ? "status" : "alert"}>{labels[message]}</p>
      )}
      {page && (
        <>
          {page.holds.length === 0 && <p>{labels.empty}</p>}
          <ul>
            {page.holds.map((hold) => (
              <li key={hold.id}>
                <bdi>{hold.reason}</bdi> · {date(hold.createdAt)} ·{" "}
                {hold.state === "RELEASED" ? labels.released : labels.active}
                {hold.release && (
                  <p>
                    <bdi>{hold.release.reason}</bdi> ·{" "}
                    {date(hold.release.createdAt)}
                  </p>
                )}
                {hold.state === "ACTIVE" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setSelected(hold)}
                  >
                    {labels.release}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {page.next && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void load(page.next ?? undefined)}
            >
              {labels.more}
            </button>
          )}
          <form
            key={selected?.id ?? "create"}
            onSubmit={(event) => void submit(event)}
          >
            {selected && (
              <p>
                {labels.release} · <bdi>{selected.reason}</bdi>
              </p>
            )}
            <label>
              {labels.reason} <input name="reason" maxLength={500} required />
            </label>
            <label>
              {labels.password}{" "}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                maxLength={1024}
                required
              />
            </label>
            <label>
              {labels.factor}{" "}
              <input
                name="factor"
                autoComplete="one-time-code"
                maxLength={22}
              />
            </label>
            <button disabled={busy}>
              {selected ? labels.release : labels.create}
            </button>
            {selected && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setSelected(undefined)}
              >
                {labels.back}
              </button>
            )}
          </form>
        </>
      )}
    </section>
  );
}
