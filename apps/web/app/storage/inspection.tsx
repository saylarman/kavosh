"use client";
import { useState } from "react";
import { EvidenceHolds } from "./holds";
import { EvidenceDeletion } from "./deletion";
import { ProviderQuarantine } from "./provider-quarantine";

type Result = {
  files: {
    id: string;
    state: string;
    detached: boolean;
    detachedAt: string | null;
    quarantineEligible: boolean;
    retention: {
      state:
        "REFERENCED" | "HELD" | "NO_POLICY" | "RETAINED" | "PERIOD_ELAPSED";
      policyVersion: number | null;
      retainUntil: string | null;
    };
  }[];
  inventory: {
    scannedObjects: number;
    untrackedCandidates: number;
    stagedCandidates: number;
    truncated: boolean;
  } | null;
  next: string | null;
};

export function StorageInspection({
  organizationId,
}: {
  organizationId: string;
}) {
  const [data, setData] = useState<Result>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [holdFile, setHoldFile] = useState<string>();
  const [deletionFile, setDeletionFile] = useState<string>();
  async function load(after?: string) {
    setBusy(true);
    setFailed(false);
    try {
      const url =
        "/api/v1/organizations/" +
        encodeURIComponent(organizationId) +
        "/storage/reconciliation";
      const response = await fetch(
        url + (after ? "?after=" + encodeURIComponent(after) : ""),
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error();
      const page: Result = await response.json();
      setData((current) =>
        after && current
          ? {
              ...page,
              files: [...current.files, ...page.files],
              inventory: current.inventory,
            }
          : page,
      );
    } catch {
      setData(undefined);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const stateNames: Record<string, string> = {
    OK: "سالم",
    MISSING: "ناموجود",
    INCONSISTENT: "ناسازگار",
    DELETED: "حذف‌شده",
  };
  return (
    <section>
      <h1>بررسی ذخیره‌سازی</h1>
      <button disabled={busy} onClick={() => void load()}>
        اجرای بررسی خواندنی
      </button>
      {busy && <p role="status">در حال بررسی…</p>}
      {failed && <p role="alert">بررسی ذخیره‌سازی ممکن نشد.</p>}
      {data?.inventory && (
        <dl>
          <dt>فایل‌های پیمایش‌شده</dt>
          <dd>{data.inventory.scannedObjects}</dd>
          <dt>فایل‌های احتمالی بدون رکورد</dt>
          <dd>{data.inventory.untrackedCandidates}</dd>
          <dt>فایل‌های موقت مشاهده‌شده</dt>
          <dd>{data.inventory.stagedCandidates}</dd>
        </dl>
      )}
      {data?.inventory?.truncated && <p>پیمایش پس از ۲۵۰ ورودی متوقف شد.</p>}
      {data && !data.files.length && <p>رکورد فایلی ثبت نشده است.</p>}
      {data && (
        <ul>
          {data.files.map((file) => (
            <li key={file.id}>
              <bdi>{file.id}</bdi> · {stateNames[file.state]}
              {file.detached ? " · جداشده" : ""}
              {file.retention && (
                <p>
                  {
                    {
                      REFERENCED: "دارای مرجع فعال",
                      HELD: "تحت حفاظت",
                      NO_POLICY: "بدون سیاست معتبر",
                      RETAINED: "در دورهٔ نگهداری",
                      PERIOD_ELAPSED: "حداقل دورهٔ نگهداری سپری شده",
                    }[file.retention.state]
                  }
                  {file.retention.retainUntil &&
                    " · " +
                      new Date(file.retention.retainUntil).toLocaleString(
                        "fa-IR",
                      )}
                </p>
              )}
              {file.quarantineEligible ? (
                <ProviderQuarantine
                  path={`/api/v1/organizations/${organizationId}/storage/provider-files/${file.id}/quarantine`}
                />
              ) : (
                <button
                  type="button"
                  aria-expanded={holdFile === file.id}
                  onClick={() =>
                    setHoldFile((current) =>
                      current === file.id ? undefined : file.id,
                    )
                  }
                >
                  مدیریت حفاظت
                </button>
              )}
              {!file.quarantineEligible && holdFile === file.id && (
                <EvidenceHolds
                  organizationId={organizationId}
                  fileId={file.id}
                />
              )}
              {file.detachedAt && (
                <button
                  type="button"
                  aria-expanded={deletionFile === file.id}
                  onClick={() =>
                    setDeletionFile((current) =>
                      current === file.id ? undefined : file.id,
                    )
                  }
                >
                  تاریخچهٔ حذف فیزیکی
                </button>
              )}
              {file.detachedAt && deletionFile === file.id && (
                <EvidenceDeletion
                  key={file.id}
                  organizationId={organizationId}
                  fileId={file.id}
                  detachedAt={file.detachedAt}
                  eligible={file.retention?.state === "PERIOD_ELAPSED"}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {data?.next && (
        <button
          disabled={busy}
          onClick={() => void load(data.next ?? undefined)}
        >
          صفحهٔ بعد
        </button>
      )}
    </section>
  );
}
