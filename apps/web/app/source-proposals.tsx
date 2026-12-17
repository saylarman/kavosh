"use client";

import Link from "next/link";
import { useState } from "react";
import { archiveLink } from "./archive-link";
import { ProviderCapabilities, type Capability } from "./provider-capabilities";

type Action = "ACCEPT" | "DISMISS" | "USEFUL" | "RENEW";
type ProposalSchedule = {
  enabled: boolean;
  intervalHours: number;
  revision: number;
  nextAt: string | null;
};
type Proposal = {
  id: string;
  canonicalUrl: string;
  observationId: string;
  status: "PENDING" | "ACCEPTED" | "DISMISSED";
  expired: boolean;
  createdAt: string;
  expiresAt: string | null;
  revision: number;
  history: { action: string; at: string }[];
  capabilities: Capability[];
  registeredId: string | null;
};

const copy = {
  fa: {
    title: "پیشنهادهای ثبت منبع",
    basis:
      "این پیشنهادهای شخصی از پیوندهای مشاهده‌شده در محتوای مجاز این منبع به دست می‌آیند. فقط مالک اتصال می‌تواند آن‌ها را بررسی کند.",
    policy:
      "پذیرش، منبع را در حالت تعلیق ثبت می‌کند. شروع پایش به تأیید دسترسی و فعال‌سازی جداگانه نیاز دارد.",
    generate: "یافتن پیوندهای پیشنهادی",
    list: "دریافت پیشنهادهای ثبت‌شده",
    busy: "در حال بررسی…",
    empty: "پیشنهادی برای ثبت منبع در دسترس نیست.",
    denied: "دسترسی به این پیشنهادها مجاز نیست.",
    conflict: "وضعیت پیشنهاد تغییر کرده است. فهرست را دوباره دریافت کنید.",
    failed: "عملیات تأیید نشد. پیش از تلاش مجدد، فهرست را دوباره دریافت کنید.",
    evidence: "مشاهدهٔ پیوند در بایگانی",
    details: "جزئیات و تاریخچهٔ بررسی",
    created: "زمان ایجاد",
    expires: "انقضا",
    expired: "منقضی‌شده",
    PENDING: "در انتظار بررسی",
    ACCEPTED: "پذیرفته‌شده",
    DISMISSED: "ردشده",
    ACCEPT: "ثبت منبع در حالت تعلیق",
    DISMISS: "رد ثبت منبع",
    USEFUL: "پیوند مفید بود",
    open: "نمایش منبع ثبت‌شده",
    schedule: "زمان‌بندی پیشنهادها",
    scheduleHelp:
      "فقط پیوندهای مشاهدات مجاز موجود بررسی می‌شوند. این کار هیچ منبعی را ثبت نمی‌کند و پایش را آغاز نمی‌کند.",
    loadSchedule: "دریافت زمان‌بندی پیشنهادها",
    enabled: "یافتن خودکار پیشنهادها",
    interval: "فاصلهٔ بررسی",
    hours: "ساعت",
    next: "بررسی بعدی",
    paused: "بررسی خودکار غیرفعال است.",
    save: "ذخیرهٔ زمان‌بندی پیشنهادها",
    saved: "زمان‌بندی پیشنهادها ذخیره شد.",
    scheduleConflict:
      "زمان‌بندی تغییر کرده است. زمان‌بندی جاری را دوباره دریافت کنید.",
    RENEW: "تمدید با شواهد تازه",
    renewalHelp: "تمدید به مشاهدهٔ تازه و مجاز همین پیوند نیاز دارد.",
    renewalConflict:
      "تمدید انجام نشد. وضعیت پیشنهاد و وجود شواهد تازه را بررسی کنید.",
  },
  en: {
    title: "Source registration proposals",
    basis:
      "These personal proposals come from links in authorized observations of this source. Only the connection owner can review them.",
    policy:
      "Acceptance registers a suspended source. Monitoring requires separate access verification and activation.",
    generate: "Find proposed links",
    list: "Load saved proposals",
    busy: "Checking proposals…",
    empty: "No source registration proposals are available.",
    denied: "You cannot access these proposals.",
    conflict: "The proposal changed. Reload the saved proposals.",
    failed:
      "The operation could not be confirmed. Reload the list before trying again.",
    evidence: "View link in archive",
    details: "Details and review history",
    created: "Created",
    expires: "Expires",
    expired: "Expired",
    PENDING: "Pending review",
    ACCEPTED: "Accepted",
    DISMISSED: "Dismissed",
    ACCEPT: "Register suspended source",
    DISMISS: "Dismiss registration",
    USEFUL: "Useful link",
    open: "Open registered source",
    schedule: "Proposal schedule",
    scheduleHelp:
      "Checks links in existing authorized observations only. This does not register sources or start monitoring.",
    loadSchedule: "Load proposal schedule",
    enabled: "Find proposals automatically",
    interval: "Check interval",
    hours: "hours",
    next: "Next check",
    paused: "Automatic checks are off.",
    save: "Save proposal schedule",
    saved: "Proposal schedule saved.",
    scheduleConflict:
      "The schedule changed. Reload the current proposal schedule.",
    RENEW: "Renew with fresh evidence",
    renewalHelp:
      "Renewal requires a recent authorized observation of this link.",
    renewalConflict:
      "Renewal failed. Check the proposal status and whether fresh evidence is available.",
  },
};

export function SourceProposals({
  endpoint,
  organizationId,
  sourceId,
  language,
}: {
  endpoint: string;
  organizationId: string;
  sourceId: string;
  language: "fa" | "en";
}) {
  const labels = copy[language];
  const [rows, setRows] = useState<Proposal[]>();
  const [schedule, setSchedule] = useState<ProposalSchedule>();
  const [state, setState] = useState<
    | "busy"
    | "denied"
    | "failed"
    | "conflict"
    | "scheduleConflict"
    | "renewalConflict"
    | "saved"
  >();
  const busy = state === "busy";
  const dates = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const timestamp = (at: string) => (
    <time dateTime={at}>{dates.format(new Date(at))} UTC</time>
  );

  async function editSchedule(values?: FormData) {
    if (busy || (values && !schedule)) return;
    if (!values) setSchedule(undefined);
    setState("busy");
    try {
      const response = await fetch(endpoint + "/schedule", {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
        ...(values && schedule
          ? {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                enabled: values.has("enabled"),
                intervalHours: Number(values.get("intervalHours")),
                revision: schedule.revision,
              }),
            }
          : {}),
      });
      if (!response.ok) {
        setRows(undefined);
        setSchedule(undefined);
        setState(
          [401, 403, 404].includes(response.status)
            ? "denied"
            : response.status === 409
              ? "scheduleConflict"
              : "failed",
        );
        return;
      }
      const current: ProposalSchedule = await response.json();
      if (
        typeof current.enabled !== "boolean" ||
        ![1, 6, 24].includes(current.intervalHours) ||
        !Number.isInteger(current.revision)
      )
        throw new Error();
      setSchedule(current);
      setState(values ? "saved" : undefined);
    } catch {
      setRows(undefined);
      setSchedule(undefined);
      setState("failed");
    }
  }

  async function request(operation: "GET" | "POST" | Action, row?: Proposal) {
    if (busy) return;
    setState("busy");
    if (!row) setRows(undefined);
    try {
      const response = await fetch(
        row ? endpoint + "/" + encodeURIComponent(row.id) : endpoint,
        {
          method: row ? "PATCH" : operation,
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
          ...(operation === "GET"
            ? {}
            : {
                headers: { "content-type": "application/json" },
                body: JSON.stringify(
                  row ? { action: operation, revision: row.revision } : {},
                ),
              }),
        },
      );
      if (!response.ok) {
        setRows(undefined);
        setSchedule(undefined);
        setState(
          [401, 403, 404].includes(response.status)
            ? "denied"
            : response.status === 409
              ? operation === "RENEW"
                ? "renewalConflict"
                : "conflict"
              : "failed",
        );
        return;
      }
      if (row) {
        const updated: Proposal = await response.json();
        if (row.id !== updated.id) throw new Error();
        setRows((current) =>
          current?.map((item) => (item.id === row.id ? updated : item)),
        );
      } else {
        const items: Proposal[] = await response.json();
        if (!Array.isArray(items)) throw new Error();
        setRows(items);
      }
      setState(undefined);
    } catch {
      setRows(undefined);
      setSchedule(undefined);
      setState("failed");
    }
  }

  return (
    <section aria-label={labels.title}>
      <h3>{labels.title}</h3>
      <p>{labels.basis}</p>
      <p>{labels.policy}</p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void request("POST")}
      >
        {labels.generate}
      </button>{" "}
      <button type="button" disabled={busy} onClick={() => void request("GET")}>
        {labels.list}
      </button>
      <section aria-label={labels.schedule}>
        <h4>{labels.schedule}</h4>
        <p>{labels.scheduleHelp}</p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void editSchedule()}
        >
          {labels.loadSchedule}
        </button>
        {schedule && (
          <form
            key={schedule.revision}
            onSubmit={(event) => {
              event.preventDefault();
              void editSchedule(new FormData(event.currentTarget));
            }}
          >
            <label>
              <input
                name="enabled"
                type="checkbox"
                defaultChecked={schedule.enabled}
                disabled={busy}
              />
              {labels.enabled}
            </label>
            <label>
              {labels.interval}
              <select
                name="intervalHours"
                defaultValue={schedule.intervalHours}
                disabled={busy}
              >
                {[1, 6, 24].map((hours) => (
                  <option value={hours} key={hours}>
                    {hours.toLocaleString(language)}{" "}
                    {language === "en" && hours === 1 ? "hour" : labels.hours}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={busy}>
              {labels.save}
            </button>
            {!schedule.enabled && <p>{labels.paused}</p>}
            {schedule.enabled && schedule.nextAt && (
              <p>
                {labels.next} {timestamp(schedule.nextAt)}
              </p>
            )}
          </form>
        )}
      </section>
      {state && (
        <p role={busy || state === "saved" ? "status" : "alert"}>
          {labels[state]}
        </p>
      )}
      {rows?.length === 0 && <p role="status">{labels.empty}</p>}
      {!!rows?.length && (
        <ol>
          {rows.map((row) => (
            <li key={row.id}>
              <h4>
                <bdi dir="ltr">{row.canonicalUrl}</bdi>
              </h4>
              <p role="status">
                {row.expired && row.status === "PENDING"
                  ? labels.expired
                  : labels[row.status]}
              </p>
              <Link
                href={archiveLink(organizationId, language, {
                  source: sourceId,
                  observation: row.observationId,
                })}
              >
                {labels.evidence}
              </Link>
              <details>
                <summary>{labels.details}</summary>
                <dl>
                  <dt>{labels.created}</dt>
                  <dd>{timestamp(row.createdAt)}</dd>
                  {row.expiresAt && (
                    <>
                      <dt>{labels.expires}</dt>
                      <dd>{timestamp(row.expiresAt)}</dd>
                    </>
                  )}
                </dl>
                <ProviderCapabilities
                  language={language}
                  capabilities={row.capabilities}
                />
                <ol>
                  {row.history.map(({ action, at }, index) => (
                    <li key={index}>
                      {action === "USEFUL" ||
                      action === "RENEW" ||
                      action === "DISMISS" ||
                      action === "ACCEPT"
                        ? labels[action]
                        : labels.created}{" "}
                      · {timestamp(at)}
                    </li>
                  ))}
                </ol>
              </details>
              {row.status === "PENDING" && row.expired && (
                <>
                  <p>{labels.renewalHelp}</p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void request("RENEW", row)}
                  >
                    {labels.RENEW}
                  </button>
                </>
              )}
              {row.status === "PENDING" &&
                !row.expired &&
                (["USEFUL", "DISMISS", "ACCEPT"] as const).map((action) => (
                  <button
                    key={action}
                    type="button"
                    disabled={
                      busy ||
                      (action === "USEFUL" &&
                        row.history.some((event) => event.action === action))
                    }
                    onClick={() => void request(action, row)}
                  >
                    {labels[action]}
                  </button>
                ))}
              {row.registeredId && (
                <Link
                  href={
                    "/sources/" +
                    encodeURIComponent(organizationId) +
                    "/" +
                    encodeURIComponent(row.registeredId)
                  }
                >
                  {labels.open}
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
