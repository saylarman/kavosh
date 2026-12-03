"use client";
import { useState } from "react";

type Result = {
  files: { id: string; state: string; detached: boolean }[];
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
