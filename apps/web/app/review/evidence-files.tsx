"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type FileRecord = { id: string; filename: string };
export function EvidenceFiles({
  path,
  writable,
}: {
  path: string;
  writable: boolean;
}) {
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: "no-store", signal: controller.signal })
      .then(async (reply) => {
        if (!reply.ok) throw new Error();
        const items = await reply.json();
        if (!controller.signal.aborted) setFiles(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [path, revision]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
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
      const url = URL.createObjectURL(await reply.blob());
      if (operation === "preview") setPreview(url);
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
    <section aria-label="فایل‌های شواهد">
      <h3>فایل‌های شواهد</h3>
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
      {error && <p role="alert">بارگذاری یا دسترسی به فایل ممکن نشد.</p>}
      <ul>
        {files.map((file) => (
          <li key={file.id}>
            <bdi>{file.filename}</bdi>
            <button
              type="button"
              disabled={pending}
              onClick={() => void open(file, "preview")}
            >
              پیش‌نمایش
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void open(file, "download")}
            >
              دانلود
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
          <Image
            src={preview}
            alt="پیش‌نمایش شاهد"
            width={320}
            height={240}
            unoptimized
          />
          <button type="button" onClick={() => setPreview(undefined)}>
            بستن پیش‌نمایش
          </button>
        </figure>
      )}
    </section>
  );
}
