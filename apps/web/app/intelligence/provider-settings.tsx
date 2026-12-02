"use client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Configuration = { model: string; enabled: boolean };

export function ProviderSettings({
  organizationId,
}: {
  organizationId: string;
}) {
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/intelligence/provider";
  const [config, setConfig] = useState<Configuration | null>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [catalogue, setCatalogue] =
    useState<{ id: string; structuredOutput: boolean | null }[]>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(response.status === 403 ? "forbidden" : "");
        const payload = await response.json();
        if (!controller.signal.aborted) setConfig(payload.configuration);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(
            failure instanceof Error && failure.message === "forbidden"
              ? "دسترسی مدیریت ارائه‌دهنده را ندارید."
              : "دریافت تنظیمات ممکن نشد.",
          );
      });
    return () => controller.abort();
  }, [path]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const body = JSON.stringify({
      model: values.get("model"),
      enabled: values.has("enabled"),
      credential: values.get("credential") || undefined,
      password: values.get("password"),
    });
    form
      .querySelectorAll<HTMLInputElement>('input[type="password"]')
      .forEach((input) => {
        input.value = "";
      });
    setPending(true);
    setError("");
    setNotice("");
    setCatalogue(undefined);
    try {
      const response = await fetch(path, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body,
      });
      if (!response.ok) throw new Error();
      const payload = await response.json();
      setConfig(payload.configuration);
      setNotice("تنظیمات ذخیره شد.");
    } catch {
      setError("ذخیره ممکن نشد. گذرواژه، دسترسی و تنظیمات را بررسی کنید.");
    } finally {
      setPending(false);
    }
  }

  async function verify() {
    setPending(true);
    setError("");
    setNotice("");
    setCatalogue(undefined);
    try {
      const response = await fetch(path + "/verify", { method: "POST" });
      if (!response.ok) throw new Error();
      const result = await response.json();
      setCatalogue(result.models);
      setNotice(
        result.configuredModelFound
          ? "اتصال برقرار شد و مدل تنظیم‌شده در فهرست است."
          : "اتصال برقرار شد. مدل تنظیم‌شده در فهرست دریافتی نیست.",
      );
    } catch {
      setError("بررسی اتصال ارائه‌دهنده ممکن نشد.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main>
      <h1>تنظیمات ارائه‌دهندهٔ تحلیل</h1>
      <a
        href={"/intelligence/" + encodeURIComponent(organizationId) + "/budget"}
      >
        بودجه و مصرف تحلیل
      </a>
      <p>Claude · بررسی اتصال و فهرست مدل‌ها</p>
      <p>
        ارسال گزیده به Claude به درخواست مدیر، فعال‌سازی سازمان، مجوز سرور و
        بودجهٔ کافی نیاز دارد.
      </p>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {config === undefined && !error && (
        <p role="status">در حال دریافت تنظیمات…</p>
      )}
      {config !== undefined && (
        <>
          <form
            onSubmit={save}
            key={config ? config.model + ":" + config.enabled : "new"}
          >
            <label>
              شناسهٔ مدل{" "}
              <input
                name="model"
                defaultValue={config?.model}
                required
                maxLength={128}
                dir="ltr"
              />
            </label>
            <label>
              <input
                name="enabled"
                type="checkbox"
                defaultChecked={config?.enabled}
              />{" "}
              فعال‌سازی برای سازمان
            </label>
            <label>
              {config ? "کلید جدید (اختیاری)" : "کلید API"}{" "}
              <input
                name="credential"
                type="password"
                autoComplete="off"
                maxLength={512}
                required={!config}
              />
            </label>
            <label>
              گذرواژهٔ حساب کاوش{" "}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button disabled={pending}>ذخیرهٔ تنظیمات</button>
          </form>
          {config && (
            <button
              type="button"
              disabled={pending}
              onClick={() => void verify()}
            >
              بررسی اتصال و مدل‌ها
            </button>
          )}
        </>
      )}
      {catalogue && (
        <ul>
          {catalogue.map(({ id, structuredOutput }) => (
            <li key={id}>
              <bdi>{id}</bdi> ·{" "}
              {structuredOutput === null
                ? "خروجی ساختاریافته نامشخص"
                : structuredOutput
                  ? "خروجی ساختاریافته موجود"
                  : "خروجی ساختاریافته در دسترس نیست"}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
