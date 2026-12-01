"use client";
import { useState } from "react";
import type { FormEvent } from "react";

type Span = { start: number; end: number };
type Preview = { text: string; matched: boolean; spans: Span[] };

export function MatchingPreview({
  organizationId,
}: {
  organizationId: string;
}) {
  const [result, setResult] = useState<Preview>();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const text = String(values.get("text"));
    const terms = String(values.get("terms"))
      .split(/[,،]/u)
      .map((term) => term.trim())
      .filter(Boolean);
    if (!terms.length || terms.length > 20) {
      setMessage("یک تا بیست عبارت وارد کنید.");
      return;
    }
    const exact = values.get("exact") === "on";
    const nodes = terms.map((value) => ({
      kind: "term",
      value,
      exact,
      hashtag: value.startsWith("#"),
    }));
    const group = { kind: values.get("operator"), rules: nodes };
    const exclusions = String(values.get("exclude"))
      .split(/[,،]/u)
      .map((term) => term.trim())
      .filter(Boolean);
    if (exclusions.length > 20) {
      setMessage("حداکثر بیست عبارت مستثنا وارد کنید.");
      return;
    }
    const rule = exclusions.length
      ? {
          kind: "and",
          rules: [
            group,
            {
              kind: "not",
              rule: {
                kind: "or",
                rules: exclusions.map((value) => ({
                  kind: "term",
                  value,
                  exact,
                  hashtag: value.startsWith("#"),
                })),
              },
            },
          ],
        }
      : group;
    setPending(true);
    setResult(undefined);
    setMessage("");
    try {
      const response = await fetch(
        "/api/v1/organizations/" + organizationId + "/rules/preview",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text, rule }),
        },
      );
      if (!response.ok) throw new Error();
      const evaluated = (await response.json()) as {
        matched: boolean;
        spans: Span[];
      };
      setResult({ text, ...evaluated });
    } catch {
      setMessage(
        "ارزیابی قاعده ممکن نشد. عبارت‌ها و مجوز دسترسی را بررسی کنید.",
      );
    } finally {
      setPending(false);
    }
  }

  const excerpts = result?.spans.map(({ start, end }) =>
    result.text.slice(start, end),
  );
  return (
    <section aria-labelledby="matching-preview">
      <h2 id="matching-preview">آزمون قاعدهٔ تطبیق</h2>
      <p>قاعده را روی متن خودتان امتحان کنید. این پیش‌نمایش ذخیره نمی‌شود.</p>
      <form onSubmit={submit}>
        <label>
          متن آزمون <textarea name="text" required maxLength={20000} rows={4} />
        </label>
        <label>
          عبارت‌ها یا هشتگ‌ها، جداشده با ویرگول{" "}
          <input name="terms" required maxLength={4000} />
        </label>
        <label>
          شرط تطبیق{" "}
          <select name="operator">
            <option value="and">همهٔ عبارت‌ها</option>
            <option value="or">دست‌کم یک عبارت</option>
          </select>
        </label>
        <label>
          عبارت‌های مستثنا <input name="exclude" maxLength={4000} />
        </label>
        <label>
          <input name="exact" type="checkbox" /> تطبیق دقیق
        </label>
        <button type="submit" disabled={pending}>
          آزمون قاعده
        </button>
      </form>
      <p role="status">
        {message ||
          (result
            ? result.matched
              ? "قاعده منطبق شد."
              : "انطباقی پیدا نشد."
            : "")}
      </p>
      {excerpts && excerpts.length > 0 && (
        <ul aria-label="عبارت‌های منطبق">
          {excerpts.map((excerpt, index) => (
            <li key={index}>
              <mark>{excerpt}</mark>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
