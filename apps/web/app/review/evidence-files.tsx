"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type FileRecord = { id: string; filename: string; mime?: string };
const mediaWords = {
  fa: {
    title: "رسانهٔ محافظت‌شده",
    evidence: "فایل‌های شواهد",
    loading: "در حال دریافت رسانه…",
    empty: "رسانه‌ای برای نمایش وجود ندارد.",
    error: "بارگذاری یا دسترسی به فایل ممکن نشد.",
    forbidden: "دسترسی به رسانه امکان‌پذیر نیست.",
    preview: "پیش‌نمایش",
    download: "دانلود",
    close: "بستن پیش‌نمایش",
    refresh: "به‌روزرسانی رسانه",
    pending: "در انتظار دریافت",
    running: "در حال دریافت",
    failed: "دریافت ناموفق بود.",
  },
  en: {
    title: "Protected media",
    evidence: "Evidence files",
    loading: "Loading media…",
    empty: "No media to display.",
    error: "Could not load or access the file.",
    forbidden: "Media access is unavailable.",
    preview: "Preview",
    download: "Download",
    close: "Close preview",
    refresh: "Refresh media",
    pending: "Awaiting collection",
    running: "Collecting media",
    failed: "Media collection failed.",
  },
};
export function EvidenceFiles({
  path,
  writable,
  language = "fa",
  statusPath,
}: {
  path: string;
  writable: boolean;
  language?: "fa" | "en";
  statusPath?: string;
}) {
  const words = mediaWords[language];
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [preview, setPreview] = useState<{ url: string; mime: string }>();
  const [error, setError] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [statuses, setStatuses] = useState<{ id: string; state: string }[]>([]);
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    void Promise.all([
      fetch(path, options),
      statusPath ? fetch(statusPath, options) : Promise.resolve(undefined),
    ])
      .then(async ([reply, status]) => {
        if (status && [401, 403, 404].includes(status.status)) {
          if (!controller.signal.aborted) {
            setForbidden(true);
            setFiles([]);
            setStatuses([]);
            setPreview(undefined);
          }
          return;
        }
        if (!reply.ok || (status && !status.ok)) throw new Error();
        const [items, collection] = await Promise.all([
          reply.json(),
          status?.json(),
        ]);
        if (!controller.signal.aborted) {
          setFiles(items);
          setStatuses(collection ?? []);
          setForbidden(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });
    return () => controller.abort();
  }, [path, revision, statusPath]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get("file");
    if (!(file instanceof File) || !file.size) return;
    setPending(true);
    setError(false);
    try {
      const query = new URLSearchParams({
        filename: file.name,
        observationId: String(values.get("observationId")),
      });
      const reply = await fetch(path + "?" + query, {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: file,
      });
      if (!reply.ok) throw new Error();
      form.reset();
      setRevision((value) => value + 1);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function open(file: FileRecord, operation: "preview" | "download") {
    setPending(true);
    setError(false);
    setPreview(undefined);
    try {
      const resource = path + "/" + file.id;
      const grant = await fetch(resource + "/grants/" + operation, {
        method: "POST",
      });
      if (!grant.ok) throw new Error();
      const { secret } = await grant.json();
      const reply = await fetch(resource + "/content/" + operation, {
        method: "POST",
        headers: { "x-file-grant": secret },
      });
      if (!reply.ok) throw new Error();
      const blob = await reply.blob();
      const url = URL.createObjectURL(blob);
      if (operation === "preview") setPreview({ url, mime: blob.type });
      else {
        const link = document.createElement("a");
        link.href = url;
        link.download = file.filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function detach(file: FileRecord) {
    if (!window.confirm("فایل شاهد از پرونده جدا شود؟")) return;
    setPending(true);
    setError(false);
    setPreview(undefined);
    try {
      const reply = await fetch(path + "/" + file.id + "/detach", {
        method: "POST",
      });
      if (!reply.ok) throw new Error();
      setRevision((value) => value + 1);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <section aria-label={statusPath ? words.title : words.evidence}>
      <h3>{statusPath ? words.title : words.evidence}</h3>
      {writable && (
        <form onSubmit={upload}>
          <label>
            شناسهٔ مشاهدهٔ مبنا{" "}
            <input name="observationId" required maxLength={36} dir="ltr" />
          </label>
          <label>
            تصویر شاهد{" "}
            <input name="file" type="file" accept=".png,.jpeg,.jpg" required />
          </label>
          <button disabled={pending}>بارگذاری تصویر شاهد</button>
        </form>
      )}
      {error && <p role="alert">{words.error}</p>}
      {forbidden && <p role="alert">{words.forbidden}</p>}
      {statusPath && (
        <button
          type="button"
          onClick={() => {
            setPreview(undefined);
            setError(false);
            setLoaded(false);
            setRevision((value) => value + 1);
          }}
        >
          {words.refresh}
        </button>
      )}
      {!loaded && statusPath && <p role="status">{words.loading}</p>}
      {loaded &&
        statusPath &&
        !forbidden &&
        !error &&
        !files.length &&
        !statuses.length && <p>{words.empty}</p>}
      {statuses.map(
        ({ id, state }) =>
          state !== "READY" && (
            <p key={id} role="status">
              {state === "PENDING"
                ? words.pending
                : state === "RUNNING"
                  ? words.running
                  : words.failed}
            </p>
          ),
      )}
      <ul>
        {files.map((file) => (
          <li key={file.id}>
            <bdi>{file.filename}</bdi>
            {file.mime !== "application/pdf" && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void open(file, "preview")}
              >
                {words.preview}
              </button>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={() => void open(file, "download")}
            >
              {words.download}
            </button>
            {writable && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void detach(file)}
              >
                جداسازی شاهد
              </button>
            )}
          </li>
        ))}
      </ul>
      {preview && (
        <figure>
          {preview.mime === "video/mp4" ? (
            <video
              src={preview.url}
              controls
              aria-label={words.preview}
              style={{ maxWidth: "100%" }}
            />
          ) : (
            <Image
              src={preview.url}
              alt={statusPath ? words.preview : "پیش‌نمایش شاهد"}
              width={320}
              height={240}
              unoptimized
            />
          )}
          <button type="button" onClick={() => setPreview(undefined)}>
            {words.close}
          </button>
        </figure>
      )}
    </section>
  );
}
