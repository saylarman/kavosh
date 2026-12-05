"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

export type FileRecord = {
  id: string;
  filename: string;
  mime?: string;
  observedAt?: string;
};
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
    unavailable: "ارائه‌دهنده این رسانه را در دسترس قرار نداد.",
    carouselIncomplete: "فهرست رسانه‌های آلبوم کامل نیست.",
    imageHistory: "تاریخچهٔ تصاویر نمایه",
    current: "تصویر فعلی",
    next: "تصاویر قدیمی‌تر",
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
    unavailable: "The provider did not make this file available.",
    carouselIncomplete: "The album media list is incomplete.",
    imageHistory: "Profile image history",
    current: "Current image",
    next: "Older images",
  },
};
export function EvidenceFiles({
  path,
  writable,
  language = "fa",
  statusPath,
  galleryPath,
  currentFile,
}: {
  path: string;
  writable: boolean;
  language?: "fa" | "en";
  statusPath?: string;
  galleryPath?: string;
  currentFile?: FileRecord;
}) {
  const words = mediaWords[language];
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [preview, setPreview] = useState<{ url: string; mime: string }>();
  const [error, setError] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [statuses, setStatuses] = useState<
    { id: string; state: string; failure?: string | null }[]
  >([]);
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  const [after, setAfter] = useState<string>();
  const [next, setNext] = useState<string>();
  const providerMedia = statusPath || galleryPath;
  const title = galleryPath
    ? words.imageHistory
    : statusPath
      ? words.title
      : words.evidence;
  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    void Promise.all([
      fetch(
        galleryPath
          ? galleryPath + (after ? "?after=" + encodeURIComponent(after) : "")
          : path,
        options,
      ),
      statusPath ? fetch(statusPath, options) : Promise.resolve(undefined),
    ])
      .then(async ([reply, status]) => {
        if ([401, 403, 404].includes((status ?? reply).status)) {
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
          setFiles(galleryPath ? items.items : items);
          setNext(galleryPath && items.next ? items.next : undefined);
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
  }, [path, revision, statusPath, galleryPath, after]);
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
    <section aria-label={title}>
      <h3>{title}</h3>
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
      {providerMedia && (
        <button
          type="button"
          onClick={() => {
            setPreview(undefined);
            setError(false);
            setLoaded(false);
            setAfter(undefined);
            setRevision((value) => value + 1);
          }}
        >
          {words.refresh}
        </button>
      )}
      {!loaded && providerMedia && <p role="status">{words.loading}</p>}
      {loaded &&
        providerMedia &&
        !forbidden &&
        !error &&
        !files.length &&
        !statuses.length &&
        !currentFile && <p>{words.empty}</p>}
      {statuses.map(({ id, state, failure }) =>
        failure === "PROVIDER_CHILDREN_INCOMPLETE" ? (
          <p key={id} role="status">
            {words.carouselIncomplete}
          </p>
        ) : (
          state !== "READY" && (
            <p key={id} role="status">
              {state === "PENDING"
                ? words.pending
                : state === "RUNNING"
                  ? words.running
                  : failure === "PROVIDER_REFERENCE_UNAVAILABLE"
                    ? words.unavailable
                    : words.failed}
            </p>
          )
        ),
      )}
      <ul>
        {!forbidden &&
          (currentFile
            ? [
                currentFile,
                ...files.filter((item) => item.id !== currentFile.id),
              ]
            : files
          ).map((file) => (
            <li key={file.id}>
              {currentFile?.id === file.id && <strong>{words.current} </strong>}
              <bdi>{file.filename}</bdi>
              {file.observedAt && (
                <time dateTime={file.observedAt}>
                  {" "}
                  {new Date(file.observedAt).toLocaleString(language, {
                    timeZone: "UTC",
                  })}{" "}
                  UTC
                </time>
              )}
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
      {loaded && !forbidden && next && (
        <button
          type="button"
          onClick={() => {
            setPreview(undefined);
            setLoaded(false);
            setAfter(next);
          }}
        >
          {words.next}
        </button>
      )}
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
              alt={providerMedia ? words.preview : "پیش‌نمایش شاهد"}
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
