"use client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Span = { start: number; end: number };
type SavedRule = {
  id: string;
  name: string;
  active: boolean;
  currentVersion: number;
};
type History = SavedRule & {
  versions: { version: number; definition: unknown }[];
};
type Preview = { text: string; matched: boolean; spans: Span[] };

export function MatchingPreview({
  organizationId,
}: {
  organizationId: string;
}) {
  const [result, setResult] = useState<Preview>();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [rules, setRules] = useState<SavedRule[]>([]);
  const [history, setHistory] = useState<History>();
  const [revision, setRevision] = useState(0);
  const base = "/api/v1/organizations/" + organizationId;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(base + "/saved-rules", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error();
        setRules(await response.json());
      } catch {
        if (!controller.signal.aborted)
          setMessage("دریافت قواعد ذخیره‌شده ممکن نشد.");
      }
    }
    void load();
    return () => controller.abort();
  }, [base, revision]);
  async function loadHistory(id: string) {
    try {
      const response = await fetch(base + "/saved-rules/" + id + "/versions", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      setHistory(await response.json());
    } catch {
      setMessage("دریافت تاریخچه ممکن نشد.");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute(
      "value",
    );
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
      if (action === "save" || action === "version") {
        const name = String(values.get("name")).trim();
        if (!name) {
          setMessage("نام قاعده را وارد کنید.");
          return;
        }
        if (action === "version" && !history) return;
        const path =
          base +
          "/saved-rules" +
          (action === "version" ? "/" + history!.id : "");
        const saved = await fetch(path, {
          method: action === "version" ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name,
            rule,
            ...(action === "version"
              ? {
                  expectedVersion: history!.currentVersion,
                  active: values.get("active") === "on",
                }
              : {}),
          }),
        });
        if (saved.status === 409) {
          setMessage(
            "نسخه تغییر کرده یا نام تکراری است. تاریخچه را دوباره باز کنید.",
          );
          return;
        }
        if (!saved.ok) throw new Error();
        const record = (await saved.json()) as SavedRule;
        setRevision((value) => value + 1);
        await loadHistory(record.id);
        setMessage("نسخهٔ قاعده ذخیره شد.");
        return;
      }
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
      <p>
        قاعده را روی متن خودتان امتحان کنید. فقط نام و ساختار قاعده ذخیره
        می‌شوند.
      </p>
      {rules.length > 0 && (
        <ul aria-label="قواعد شخصی">
          {rules.map((rule) => (
            <li key={rule.id}>
              <button type="button" onClick={() => void loadHistory(rule.id)}>
                {rule.name} · نسخه {rule.currentVersion} ·{" "}
                {rule.active ? "فعال" : "غیرفعال"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {history && (
        <div>
          <h3>تاریخچهٔ {history.name}</h3>
          <ul>
            {history.versions.map(({ version }) => (
              <li key={version}>نسخه {version}</li>
            ))}
          </ul>
          <button type="button" onClick={() => setHistory(undefined)}>
            بستن تاریخچه
          </button>
        </div>
      )}
      <form onSubmit={submit}>
        <label>
          نام قاعده{" "}
          <input
            name="name"
            key={history?.id ?? "new"}
            defaultValue={history?.name}
            maxLength={100}
          />
        </label>
        <label>
          متن آزمون <textarea name="text" maxLength={20000} rows={4} />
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
        <button type="submit" value="preview" disabled={pending}>
          آزمون قاعده
        </button>
        <button type="submit" value="save" disabled={pending}>
          ذخیره قاعدهٔ جدید
        </button>
        {history && (
          <>
            <label>
              <input
                name="active"
                key={history.id + ":" + history.currentVersion}
                type="checkbox"
                defaultChecked={history.active}
              />{" "}
              قاعده فعال باشد
            </label>
            <button type="submit" value="version" disabled={pending}>
              ثبت نسخهٔ بعدی برای قاعدهٔ انتخاب‌شده
            </button>
          </>
        )}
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
