"use client";

import { type FormEvent, useState } from "react";

const copy = {
  fa: {
    title: "تطبیق پایدار شواهد",
    load: "تاریخچهٔ تطبیق",
    start: "درخواست تطبیق",
    error: "انجام عملیات تطبیق ممکن نشد.",
    forbidden: "دسترسی به تطبیق مجاز نیست.",
    stale: "وضعیت تغییر کرده است. دوباره بارگیری کنید.",
    inspect: "یافته‌ها",
    retry: "تلاش دوباره",
    cancel: "لغو",
    more: "یافته‌های بیشتر",
    refresh: "به‌روزرسانی یافته‌ها",
    processed: "اشیای مجاز بررسی‌شده",
    empty: "اجرایی ثبت نشده است.",
    clean: "یافته‌ای ثبت نشده است.",
    acknowledge: "ثبت رسیدگی اداری",
    reason: "دلیل رسیدگی",
    password: "گذرواژهٔ فعلی",
    factor: "کد دومرحله‌ای (در صورت فعال بودن)",
    acknowledged: "رسیدگی ثبت شده",
    note: "رسیدگی اداری وضعیت فایل را تغییر نمی‌دهد.",
    states: {
      QUEUED: "در صف",
      RUNNING: "در حال اجرا",
      COMPLETED: "تکمیل‌شده",
      FAILED: "ناموفق",
      CANCELLED: "لغوشده",
      MISSING: "فایل غایب",
      INCONSISTENT: "عدم تطابق یکپارچگی",
      INTERRUPTED: "حذف وقفه‌دار",
    },
  },
  en: {
    title: "Durable evidence reconciliation",
    load: "Scan history",
    start: "Request scan",
    error: "Reconciliation action failed.",
    forbidden: "Reconciliation access is denied.",
    stale: "The state changed. Reload the current results.",
    inspect: "Findings",
    retry: "Retry",
    cancel: "Cancel",
    more: "More findings",
    refresh: "Refresh findings",
    processed: "Authorized objects inspected",
    empty: "No runs recorded.",
    clean: "No findings recorded.",
    acknowledge: "Record administrative acknowledgment",
    reason: "Reason",
    password: "Current password",
    factor: "Two-factor code (if enabled)",
    acknowledged: "Acknowledged",
    note: "Acknowledgment leaves the file state unchanged.",
    states: {
      QUEUED: "Queued",
      RUNNING: "Running",
      COMPLETED: "Completed",
      FAILED: "Failed",
      CANCELLED: "Cancelled",
      MISSING: "Missing object",
      INCONSISTENT: "Integrity mismatch",
      INTERRUPTED: "Interrupted deletion",
    },
  },
};

type Status = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
type Run = {
  id: string;
  createdAt: string;
  generation: number;
  status: Status;
};
type Finding = {
  id: string;
  fileId: string;
  version: number;
  state: "MISSING" | "INCONSISTENT" | "INTERRUPTED";
  resolution: { reason: string } | null;
};
type Details = Run & {
  inspected: number;
  findings: Finding[];
  next: string | null;
};

export function StorageReconciliationRuns({
  organizationId,
}: {
  organizationId: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const labels = copy[language];
  const [items, setItems] = useState<Run[]>();
  const [selected, setSelected] = useState<Details>();
  const [issue, setIssue] = useState<"error" | "forbidden" | "stale">();
  const [busy, setBusy] = useState(false);
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/storage/reconciliation/runs";

  async function request<T>(suffix: string, payload?: object): Promise<T> {
    const response = await fetch(
      path + suffix,
      payload
        ? {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          }
        : { cache: "no-store" },
    );
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setIssue(undefined);
    try {
      await action();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setIssue(
        code === "409"
          ? "stale"
          : ["401", "403", "404"].includes(code)
            ? "forbidden"
            : "error",
      );
      if (["401", "403", "404"].includes(code)) {
        setSelected(undefined);
        setItems(undefined);
      }
    } finally {
      setBusy(false);
    }
  }

  async function load() {
    setItems(await request<Run[]>(""));
  }
  async function show(id: string, cursor?: string) {
    const page = await request<Details>(
      "/" + id + (cursor ? "?after=" + encodeURIComponent(cursor) : ""),
    );
    setSelected((previous) =>
      cursor && previous?.id === id
        ? {
            ...page,
            findings: [
              ...new Map(
                [...previous.findings, ...page.findings].map((item) => [
                  item.id,
                  item,
                ]),
              ).values(),
            ],
          }
        : page,
    );
  }

  function acknowledge(event: FormEvent<HTMLFormElement>, finding: Finding) {
    event.preventDefault();
    if (!selected) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const factor = values.get("factor");
    form.reset();
    void act(async () => {
      const updated = await request<Finding>(
        "/" + selected.id + "/findings/" + finding.id + "/acknowledge",
        {
          version: finding.version,
          reason: values.get("reason"),
          currentPassword: values.get("password"),
          ...(factor ? { factor } : {}),
        },
      );
      setSelected({
        ...selected,
        findings: selected.findings.map((item) =>
          item.id === updated.id ? updated : item,
        ),
      });
    });
  }

  return (
    <section
      aria-label={labels.title}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2>{labels.title}</h2>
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
      <button disabled={busy} onClick={() => void act(load)}>
        {labels.load}
      </button>
      <button
        disabled={busy}
        onClick={() =>
          void act(async () => {
            await request<Run>("", { requestKey: crypto.randomUUID() });
            await load();
          })
        }
      >
        {labels.start}
      </button>
      {issue && <p role="alert">{labels[issue]}</p>}
      {items?.length === 0 && <p>{labels.empty}</p>}
      {items && (
        <ul>
          {items.map((run) => (
            <li key={run.id}>
              <time dateTime={run.createdAt}>
                {new Date(run.createdAt).toLocaleString(language)}
              </time>{" "}
              {labels.states[run.status]}{" "}
              <button
                disabled={busy}
                onClick={() => void act(() => show(run.id))}
              >
                {labels.inspect}
              </button>
              {(run.status === "QUEUED" ||
                run.status === "RUNNING" ||
                run.status === "FAILED" ||
                run.status === "CANCELLED") && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const verb =
                        run.status === "QUEUED" || run.status === "RUNNING"
                          ? "cancel"
                          : "retry";
                      await request("/" + run.id + "/" + verb, {
                        generation: run.generation,
                      });
                      await load();
                      if (selected?.id === run.id) await show(run.id);
                    })
                  }
                >
                  {run.status === "QUEUED" || run.status === "RUNNING"
                    ? labels.cancel
                    : labels.retry}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {selected && (
        <>
          <p>
            {labels.processed} · {selected.inspected.toLocaleString(language)} ·{" "}
            {labels.states[selected.status]}
          </p>
          <button
            disabled={busy}
            onClick={() => void act(() => show(selected.id))}
          >
            {labels.refresh}
          </button>
          {selected.findings.length === 0 && <p>{labels.clean}</p>}
          <ul>
            {selected.findings.map((finding) => (
              <li key={finding.id}>
                {labels.states[finding.state]} · <bdi>{finding.fileId}</bdi>
                {finding.resolution ? (
                  <p>
                    {labels.acknowledged} · {finding.resolution.reason}
                  </p>
                ) : (
                  <details>
                    <summary>{labels.acknowledge}</summary>
                    <p>{labels.note}</p>
                    <form onSubmit={(event) => acknowledge(event, finding)}>
                      <label>
                        {labels.reason}{" "}
                        <input name="reason" maxLength={500} required />
                      </label>
                      <label>
                        {labels.password}{" "}
                        <input
                          name="password"
                          type="password"
                          autoComplete="current-password"
                          required
                        />
                      </label>
                      <label>
                        {labels.factor}{" "}
                        <input name="factor" autoComplete="one-time-code" />
                      </label>
                      <button disabled={busy}>{labels.acknowledge}</button>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
          {selected.next && (
            <button
              disabled={busy}
              onClick={() => void act(() => show(selected.id, selected.next!))}
            >
              {labels.more}
            </button>
          )}
        </>
      )}
    </section>
  );
}
