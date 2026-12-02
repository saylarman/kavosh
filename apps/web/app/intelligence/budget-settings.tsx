"use client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Budget = {
  policy: { dailyTokens: string; monthlyTokens: string } | null;
  usage: {
    id: string;
    state: string;
    reservedTokens: string;
    inputTokens: string | null;
    outputTokens: string | null;
  }[];
};
const labels = {
  fa: {
    title: "بودجه و مصرف تحلیل",
    daily: "سقف روزانهٔ توکن",
    monthly: "سقف ماهانهٔ توکن",
    save: "ذخیره",
    saved: "بودجه ذخیره شد.",
    error: "دسترسی یا ثبت بودجه ممکن نشد.",
    loading: "در حال دریافت…",
    empty: "مصرفی ثبت نشده است.",
    state: "وضعیت",
    reserved: "رزرو",
    input: "ورودی",
    output: "خروجی",
    cost: "هزینه",
    unknown: "ناموجود",
    states: {
      HELD: "رزروشده",
      STARTED: "آغازشده",
      UNCERTAIN: "نامشخص",
      SETTLED: "تسویه‌شده",
      RELEASED: "آزادشده",
    },
  },
  en: {
    title: "Analysis budget and usage",
    daily: "Daily token limit",
    monthly: "Monthly token limit",
    save: "Save",
    saved: "Budget saved.",
    error: "Budget access or save failed.",
    loading: "Loading…",
    empty: "No usage recorded.",
    state: "State",
    reserved: "Reserved",
    input: "Input",
    output: "Output",
    cost: "Cost",
    unknown: "Unavailable",
    states: {
      HELD: "Held",
      STARTED: "Started",
      UNCERTAIN: "Uncertain",
      SETTLED: "Settled",
      RELEASED: "Released",
    },
  },
};

export function BudgetSettings({ organizationId }: { organizationId: string }) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [budget, setBudget] = useState<Budget>();
  const [state, setState] = useState<
    "loading" | "ready" | "saving" | "saved" | "error"
  >("loading");
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/intelligence/budget";
  const copy = labels[language];
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: "no-store", signal: controller.signal })
      .then(async (reply) => {
        if (!reply.ok) throw new Error();
        const data = await reply.json();
        if (!controller.signal.aborted) {
          setBudget(data);
          setState("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("error");
      });
    return () => controller.abort();
  }, [path]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setState("saving");
    try {
      const reply = await fetch(path, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          dailyTokens: data.get("dailyTokens"),
          monthlyTokens: data.get("monthlyTokens"),
        }),
      });
      if (!reply.ok) throw new Error();
      const policy = await reply.json();
      setBudget((current) => current && { ...current, policy });
      setState("saved");
    } catch {
      setState("error");
    }
  }

  return (
    <main dir={language === "fa" ? "rtl" : "ltr"} lang={language}>
      <h1>{copy.title}</h1>
      <button
        type="button"
        onClick={() => setLanguage(language === "fa" ? "en" : "fa")}
      >
        {language === "fa" ? "English" : "فارسی"}
      </button>
      {state === "loading" && <p role="status">{copy.loading}</p>}
      {state === "error" && <p role="alert">{copy.error}</p>}
      {state === "saved" && <p role="status">{copy.saved}</p>}
      {budget && (
        <>
          <form onSubmit={save}>
            <label>
              {copy.daily}
              <input
                name="dailyTokens"
                defaultValue={budget.policy?.dailyTokens}
                required
                inputMode="numeric"
                pattern="[1-9][0-9]{0,11}"
              />
            </label>
            <label>
              {copy.monthly}
              <input
                name="monthlyTokens"
                defaultValue={budget.policy?.monthlyTokens}
                required
                inputMode="numeric"
                pattern="[1-9][0-9]{0,11}"
              />
            </label>
            <button disabled={state === "saving"}>{copy.save}</button>
          </form>
          {budget.usage.length === 0 ? (
            <p>{copy.empty}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  {[
                    copy.state,
                    copy.reserved,
                    copy.input,
                    copy.output,
                    copy.cost,
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {budget.usage.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {copy.states[row.state as keyof typeof copy.states] ??
                        row.state}
                    </td>
                    <td>{row.reservedTokens}</td>
                    <td>{row.inputTokens ?? copy.unknown}</td>
                    <td>{row.outputTokens ?? copy.unknown}</td>
                    <td>{copy.unknown}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </main>
  );
}
