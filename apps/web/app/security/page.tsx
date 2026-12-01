"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Enrollment = { secret: string; qr: string };

export default function SecurityPage() {
  const [enabled, setEnabled] = useState<boolean>();
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [codes, setCodes] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/v1/mfa", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        setEnabled((await response.json()).enabled);
      } catch {
        if (!controller.signal.aborted)
          setMessage("برای مشاهده تنظیمات امنیتی وارد شوید.");
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const action =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") || "";
    const password = values.get("password");
    const factor = values.get("factor");
    if (
      action === "disable" &&
      !window.confirm("احراز هویت دومرحله‌ای غیرفعال شود؟")
    )
      return;
    setPending(true);
    setMessage("");
    try {
      const url =
        action === "email"
          ? "/api/v1/account-actions/email-change"
          : "/api/v1/mfa" +
            (
              {
                start: "/enrollment",
                confirm: "/confirmation",
                codes: "/recovery-codes",
                disable: "",
              } as Record<string, string>
            )[action];
      const data =
        action === "email"
          ? {
              email: values.get("email"),
              currentPassword: password,
              ...(factor ? { factor } : {}),
            }
          : action === "confirm"
            ? { factor }
            : action === "start"
              ? { password }
              : { password, factor };
      const response = await fetch(url, {
        method: action === "disable" ? "DELETE" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error();
      if (action === "email") {
        setMessage("پیوند تأیید به نشانی جدید ارسال شد.");
        form.reset();
        return;
      }
      const result = await response.json();
      if (action === "start") setEnrollment(result);
      if (action === "confirm" || action === "codes") {
        setEnabled(true);
        setEnrollment(undefined);
        setCodes(result.recoveryCodes);
        setMessage("کدهای بازیابی را در جای امن ذخیره کنید.");
      }
      if (action === "disable") {
        setEnabled(false);
        setCodes([]);
        setMessage("عامل دوم غیرفعال شد.");
      }
      form.reset();
    } catch {
      setMessage(
        "درخواست انجام نشد. گذرواژه، کد و وضعیت ارسال ایمیل را بررسی کنید.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <main>
      <Link href="/sessions">نشست‌های کاربری</Link>
      <h1>امنیت حساب</h1>
      <p role="status">{message}</p>
      {enabled !== undefined && (
        <>
          <h2>احراز هویت دومرحله‌ای</h2>
          {!enabled && !enrollment && (
            <form onSubmit={submit}>
              <label>
                گذرواژه فعلی{" "}
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <button type="submit" value="start" disabled={pending}>
                شروع ثبت عامل دوم
              </button>
            </form>
          )}
          {enrollment && (
            <form onSubmit={submit}>
              <Image
                src={enrollment.qr}
                width={240}
                height={240}
                alt="کد QR ثبت در برنامهٔ رمزساز"
                unoptimized
              />
              <p>
                کلید ثبت دستی <code dir="ltr">{enrollment.secret}</code>
              </p>
              <label>
                رمز برنامه{" "}
                <input
                  name="factor"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  autoComplete="one-time-code"
                  required
                  dir="ltr"
                />
              </label>
              <button type="submit" value="confirm" disabled={pending}>
                تأیید عامل دوم
              </button>
            </form>
          )}
          {enabled && (
            <form onSubmit={submit}>
              <label>
                گذرواژه فعلی{" "}
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                رمز برنامه یا کد بازیابی{" "}
                <input
                  name="factor"
                  autoComplete="one-time-code"
                  required
                  dir="ltr"
                />
              </label>
              <button type="submit" value="codes" disabled={pending}>
                صدور کدهای بازیابی جدید
              </button>
              <button type="submit" value="disable" disabled={pending}>
                غیرفعال کردن عامل دوم
              </button>
            </form>
          )}
          {codes.length > 0 && (
            <section>
              <h2>کدهای بازیابی یک‌بارمصرف</h2>
              <ul>
                {codes.map((code) => (
                  <li key={code}>
                    <code dir="ltr">{code}</code>
                  </li>
                ))}
              </ul>
              <button onClick={() => setCodes([])}>پنهان کردن کدها</button>
            </section>
          )}
          <h2>تغییر ایمیل</h2>
          <form onSubmit={submit}>
            <label>
              نشانی جدید{" "}
              <input
                name="email"
                type="email"
                dir="ltr"
                autoComplete="email"
                required
              />
            </label>
            <label>
              گذرواژه برای تغییر ایمیل{" "}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            {enabled && (
              <label>
                رمز عامل دوم برای تغییر ایمیل{" "}
                <input
                  name="factor"
                  autoComplete="one-time-code"
                  required
                  dir="ltr"
                />
              </label>
            )}
            <button type="submit" value="email" disabled={pending}>
              ارسال پیوند تأیید نشانی جدید
            </button>
          </form>
        </>
      )}
    </main>
  );
}
