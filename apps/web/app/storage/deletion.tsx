"use client";

import { type FormEvent, useState } from "react";

type Operation = {
  id: string;
  state: string;
  attempts: number;
  completedAt?: string | null;
  leaseUntil?: string | null;
};

const copy = {
  fa: {
    title: "حذف فیزیکی فایل",
    load: "مشاهدهٔ عملیات حذف",
    empty: "برای این فایل عملیات حذفی ثبت نشده است.",
    attempts: "تعداد تلاش‌ها",
    completed: "زمان پایان",
    reason: "دلیل حذف",
    password: "گذرواژهٔ فعلی",
    factor: "کد دومرحله‌ای (در صورت فعال بودن)",
    submit: "درخواست حذف فیزیکی",
    confirm: "حذف فیزیکی فایل برگشت‌پذیر نیست.",
    denied: "برای مدیریت حذف این فایل دسترسی ندارید.",
    conflict: "وضعیت فایل تغییر کرده است یا شرایط حذف برقرار نیست.",
    error: "عملیات حذف بارگیری یا ثبت نشد.",
    states: {
      PENDING: "در انتظار",
      CLAIMED: "واگذارشده",
      DELETING: "در حال حذف",
      DELETED: "حذف فیزیکی تأیید شد",
      FAILED: "ناموفق",
      MISSING: "فایل ناموجود",
      RECONCILIATION_REQUIRED: "نیازمند تطبیق",
    },
  },
  en: {
    title: "Physical file deletion",
    load: "View deletion operation",
    empty: "No deletion operation has been recorded for this file.",
    attempts: "Attempts",
    completed: "Completed",
    reason: "Deletion reason",
    password: "Current password",
    factor: "Two-factor code (if enabled)",
    submit: "Request physical deletion",
    confirm: "Physical file deletion is irreversible.",
    denied: "You do not have permission to manage this file’s deletion.",
    conflict: "The file changed or is ineligible for deletion.",
    error: "Could not load or submit the deletion operation.",
    states: {
      PENDING: "Pending",
      CLAIMED: "Claimed",
      DELETING: "Deleting",
      DELETED: "Physical deletion confirmed",
      FAILED: "Failed",
      MISSING: "File missing",
      RECONCILIATION_REQUIRED: "Reconciliation required",
    },
  },
};

export function EvidenceDeletion({
  organizationId,
  fileId,
  detachedAt,
  eligible,
}: {
  organizationId: string;
  fileId: string;
  detachedAt: string;
  eligible: boolean;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [operation, setOperation] = useState<Operation | null>();
  const [canRecover, setCanRecover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<"denied" | "conflict" | "error">();
  const labels = copy[language];
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/storage/evidence/" +
    encodeURIComponent(fileId) +
    "/deletion";

  async function request(values?: FormData) {
    setBusy(true);
    setIssue(undefined);
    try {
      const factor = values?.get("factor");
      const response = await fetch(
        path,
        values
          ? {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                expectedDetachedAt: detachedAt,
                reason: values.get("reason"),
                currentPassword: values.get("password"),
                ...(factor ? { factor } : {}),
              }),
            }
          : { cache: "no-store" },
      );
      if (!response.ok) {
        setOperation(undefined);
        setIssue(
          [401, 403, 404].includes(response.status)
            ? "denied"
            : response.status === 409
              ? "conflict"
              : "error",
        );
        return;
      }
      const body = await response.text();
      const result: Operation | null = body ? JSON.parse(body) : null;
      setOperation(result);
      setCanRecover(
        result?.state === "DELETING" &&
          !!result.leaseUntil &&
          Date.parse(result.leaseUntil) <= Date.now(),
      );
    } catch {
      setIssue("error");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    form.reset();
    void request(values);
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
      <button type="button" disabled={busy} onClick={() => void request()}>
        {labels.load}
      </button>
      {issue && <p role="alert">{labels[issue]}</p>}
      {operation === null && <p>{labels.empty}</p>}
      {operation && (
        <>
          <p role="status">
            {labels.states[operation.state as keyof typeof labels.states] ??
              operation.state}
          </p>
          <dl>
            <dt>{labels.attempts}</dt>
            <dd>{operation.attempts.toLocaleString(language)}</dd>
            {operation.completedAt && (
              <>
                <dt>{labels.completed}</dt>
                <dd>
                  {new Date(operation.completedAt).toLocaleString(language)}
                </dd>
              </>
            )}
          </dl>
        </>
      )}
      {eligible &&
        (operation === null ||
          operation?.state === "FAILED" ||
          (operation?.state === "DELETING" && canRecover)) && (
          <form onSubmit={submit}>
            <label>
              {labels.reason} <input name="reason" maxLength={500} required />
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
            <label>
              <input type="checkbox" required /> {labels.confirm}
            </label>
            <button disabled={busy}>{labels.submit}</button>
          </form>
        )}
    </section>
  );
}
