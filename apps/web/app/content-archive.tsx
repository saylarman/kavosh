"use client";
import { useEffect, useState } from "react";
import { EvidenceFiles } from "./review/evidence-files";

type Entry = {
  id: string;
  observedAt: string;
  text: string;
  views: string | null;
  engagement: string | null;
  content: {
    originalUrl: string | null;
    publishedAt: string | null;
    source: { identifier: string; canonicalUrl: string; provider: string };
  };
};
type SavedSearch = {
  id: string;
  name: string;
  filters: Record<string, string>;
};
const copy = {
  fa: {
    title: "مشاهده‌های اخیر",
    query: "جست‌وجو در متن مشاهده‌ها",
    filters: "فیلترهای بایگانی",
    source: "منبع",
    allSources: "همهٔ منابع مجاز",
    network: "شبکه",
    allNetworks: "همهٔ شبکه‌ها",
    telegram: "تلگرام",
    instagram: "اینستاگرام",
    hashtag: "هشتگ",
    observedFrom: "مشاهده از تاریخ (UTC)",
    observedThrough: "مشاهده تا تاریخ (UTC)",
    publishedFrom: "انتشار از تاریخ (UTC)",
    publishedThrough: "انتشار تا تاریخ (UTC)",
    sort: "ترتیب",
    relevance: "ارتباط با جست‌وجو",
    newest: "تازه‌ترین مشاهده",
    search: "جست‌وجو",
    refresh: "به‌روزرسانی مشاهده‌ها",
    error: "دریافت مشاهده‌ها ممکن نشد.",
    loading: "در حال دریافت مشاهده‌ها…",
    empty: "مشاهدهٔ قابل نمایش وجود ندارد.",
    analyze: "تحلیل مشاهده",
    media: "رسانه",
    published: "انتشار",
    unavailable: "ناموجود",
    observed: "مشاهده · UTC",
    views: "بازدید",
    engagement: "تعامل",
    next: "صفحهٔ بعد",
    saved: "جست‌وجوهای ذخیره‌شده",
    save: "ذخیرهٔ جست‌وجوی فعلی",
    searchName: "نام جست‌وجو",
    remove: "حذف",
    savedError: "مدیریت جست‌وجوهای ذخیره‌شده ممکن نشد.",
  },
  en: {
    title: "Recent observations",
    query: "Search observation text",
    filters: "Archive filters",
    source: "Source",
    allSources: "All authorized sources",
    network: "Network",
    allNetworks: "All networks",
    telegram: "Telegram",
    instagram: "Instagram",
    hashtag: "Hashtag",
    observedFrom: "Observed from (UTC)",
    observedThrough: "Observed through (UTC)",
    publishedFrom: "Published from (UTC)",
    publishedThrough: "Published through (UTC)",
    sort: "Sort",
    relevance: "Search relevance",
    newest: "Newest observation",
    search: "Search",
    refresh: "Refresh observations",
    error: "Could not load observations.",
    loading: "Loading observations…",
    empty: "No authorized observations match.",
    analyze: "Analyze observation",
    media: "Media",
    published: "Published",
    unavailable: "Unavailable",
    observed: "Observed · UTC",
    views: "Views",
    engagement: "Engagement",
    next: "Next page",
    saved: "Saved searches",
    save: "Save current search",
    searchName: "Search name",
    remove: "Remove",
    savedError: "Could not manage saved searches.",
  },
};
function dateFormatter(locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
}

export function ContentArchive({ organizationId }: { organizationId: string }) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const words = copy[language];
  const locale = language === "fa" ? "fa-IR" : "en-GB";
  const dateFormat = dateFormatter(locale);
  const numbers = new Intl.NumberFormat(locale);
  const [entries, setEntries] = useState<Entry[]>();
  const [openMedia, setOpenMedia] = useState<string>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState("");
  const [sources, setSources] = useState<{ id: string; identifier: string }[]>(
    [],
  );
  const [after, setAfter] = useState<string>();
  const [next, setNext] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedSearch[]>([]);
  const [savedError, setSavedError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const savedPath =
    "/api/v1/organizations/" + organizationId + "/content/saved-searches";
  const currentFilters = new URLSearchParams(filters);

  function applySearch(text: string, submitted: URLSearchParams) {
    setEntries(undefined);
    setError(false);
    setAfter(undefined);
    setNext(null);
    setQuery(text);
    setFilters(submitted.toString());
    setRevision((value) => value + 1);
  }

  useEffect(() => {
    const request = new AbortController();
    void fetch(savedPath, { cache: "no-store", signal: request.signal })
      .then(async (reply) => {
        if (!reply.ok) throw new Error();
        const searches: SavedSearch[] = await reply.json();
        if (!request.signal.aborted) setSaved(searches);
      })
      .catch(() => {
        if (!request.signal.aborted) setSavedError(true);
      });
    return () => request.abort();
  }, [savedPath]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const params = new URLSearchParams(filters);
        params.set("paged", "true");
        if (query) params.set("query", query);
        if (after) params.set("after", after);
        const response = await fetch(
          "/api/v1/organizations/" + organizationId + "/content?" + params,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        const page: { entries: Entry[]; next: string | null } =
          await response.json();
        if (controller.signal.aborted) return;
        setEntries(page.entries);
        setNext(page.next);
        setError(false);
      } catch {
        if (!controller.signal.aborted) {
          setEntries(undefined);
          setError(true);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, revision, query, after, filters]);
  useEffect(() => {
    const request = new AbortController();
    void fetch("/api/v1/organizations/" + organizationId + "/sources", {
      cache: "no-store",
      signal: request.signal,
    })
      .then(async (reply) => {
        if (reply.ok) {
          const items = await reply.json();
          if (!request.signal.aborted) setSources(items);
        }
      })
      .catch(() => undefined);
    return () => request.abort();
  }, [organizationId]);
  return (
    <section
      aria-labelledby="archive-title"
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2 id="archive-title">{words.title}</h2>
      <label>
        زبان / Language{" "}
        <select
          value={language}
          onChange={(event) =>
            setLanguage(event.target.value === "en" ? "en" : "fa")
          }
        >
          <option value="fa">فارسی</option>
          <option value="en">English</option>
        </select>
      </label>
      <form
        key={formKey}
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const text = String(values.get("query") ?? "").trim();
          const submitted = new URLSearchParams();
          for (const [key, value] of values) {
            if (key !== "query" && typeof value === "string" && value.trim())
              submitted.set(key, value.trim());
          }
          applySearch(text, submitted);
        }}
      >
        <label>
          {words.query}{" "}
          <input
            name="query"
            type="search"
            maxLength={200}
            defaultValue={query}
          />
        </label>
        <fieldset>
          <legend>{words.filters}</legend>
          <label>
            {words.source}{" "}
            <select
              name="source"
              defaultValue={currentFilters.get("source") ?? ""}
            >
              <option value="">{words.allSources}</option>
              {currentFilters.get("source") &&
                !sources.some(
                  ({ id }) => id === currentFilters.get("source"),
                ) && (
                  <option value={currentFilters.get("source")!}>
                    {words.unavailable}
                  </option>
                )}
              {sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.identifier}
                </option>
              ))}
            </select>
          </label>
          <label>
            {words.network}{" "}
            <select
              name="provider"
              defaultValue={currentFilters.get("provider") ?? ""}
            >
              <option value="">{words.allNetworks}</option>
              <option value="TELEGRAM">{words.telegram}</option>
              <option value="INSTAGRAM">{words.instagram}</option>
            </select>
          </label>
          <label>
            {words.hashtag}{" "}
            <input
              name="hashtag"
              maxLength={100}
              dir="auto"
              defaultValue={currentFilters.get("hashtag") ?? ""}
            />
          </label>
          <label>
            {words.observedFrom}{" "}
            <input
              name="observedFrom"
              type="date"
              defaultValue={currentFilters.get("observedFrom") ?? ""}
            />
          </label>
          <label>
            {words.observedThrough}{" "}
            <input
              name="observedThrough"
              type="date"
              defaultValue={currentFilters.get("observedThrough") ?? ""}
            />
          </label>
          <label>
            {words.publishedFrom}{" "}
            <input
              name="publishedFrom"
              type="date"
              defaultValue={currentFilters.get("publishedFrom") ?? ""}
            />
          </label>
          <label>
            {words.publishedThrough}{" "}
            <input
              name="publishedThrough"
              type="date"
              defaultValue={currentFilters.get("publishedThrough") ?? ""}
            />
          </label>
          <label>
            {words.sort}{" "}
            <select
              name="sort"
              defaultValue={currentFilters.get("sort") ?? "relevance"}
            >
              <option value="relevance">{words.relevance}</option>
              <option value="newest">{words.newest}</option>
            </select>
          </label>
        </fieldset>
        <button type="submit">{words.search}</button>
      </form>
      <section aria-label={words.saved}>
        <h3>{words.saved}</h3>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = new FormData(form).get("name");
            const fields = Object.fromEntries(currentFilters);
            if (query) fields.query = query;
            setSaving(true);
            setSavedError(false);
            try {
              const response = await fetch(savedPath, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name, filters: fields }),
              });
              if (!response.ok) throw new Error();
              const search: SavedSearch = await response.json();
              setSaved((items) => [
                search,
                ...items.filter(({ id }) => id !== search.id),
              ]);
              form.reset();
            } catch {
              setSavedError(true);
            } finally {
              setSaving(false);
            }
          }}
        >
          <label>
            {words.searchName} <input name="name" required maxLength={120} />
          </label>
          <button type="submit" disabled={saving}>
            {words.save}
          </button>
        </form>
        {savedError && <p role="alert">{words.savedError}</p>}
        {saved.length > 0 && (
          <ul>
            {saved.map((search) => (
              <li key={search.id}>
                <button
                  type="button"
                  onClick={() => {
                    const { query: text = "", ...fields } = search.filters;
                    applySearch(text, new URLSearchParams(fields));
                    setFormKey((value) => value + 1);
                  }}
                >
                  {search.name}
                </button>{" "}
                <button
                  type="button"
                  disabled={saving}
                  aria-label={words.remove + " " + search.name}
                  onClick={async () => {
                    setSaving(true);
                    setSavedError(false);
                    try {
                      const response = await fetch(
                        savedPath + "/" + search.id,
                        { method: "DELETE" },
                      );
                      if (!response.ok) throw new Error();
                      setSaved((items) =>
                        items.filter(({ id }) => id !== search.id),
                      );
                    } catch {
                      setSavedError(true);
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  {words.remove}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <button
        type="button"
        onClick={() => {
          setEntries(undefined);
          setError(false);
          setAfter(undefined);
          setNext(null);
          setRevision((value) => value + 1);
        }}
      >
        {words.refresh}
      </button>
      {error ? (
        <p role="alert">{words.error}</p>
      ) : !entries ? (
        <p role="status">{words.loading}</p>
      ) : entries.length === 0 ? (
        <p>{words.empty}</p>
      ) : (
        <ul>
          {entries.map((item) => (
            <li key={item.id}>
              <a
                href={
                  item.content.originalUrl ?? item.content.source.canonicalUrl
                }
                target="_blank"
                rel="noreferrer"
              >
                <bdi>{item.content.source.identifier}</bdi>
              </a>
              <p dir="auto">{item.text}</p>
              <a
                href={
                  "/intelligence/" + organizationId + "/observations/" + item.id
                }
              >
                {words.analyze}
              </a>
              {item.content.source.provider === "TELEGRAM" && (
                <>
                  <button
                    type="button"
                    aria-expanded={openMedia === item.id}
                    onClick={() =>
                      setOpenMedia(openMedia === item.id ? undefined : item.id)
                    }
                  >
                    {words.media}
                  </button>
                  {openMedia === item.id && (
                    <EvidenceFiles
                      path={`/api/v1/organizations/${organizationId}/observations/${item.id}/files`}
                      statusPath={`/api/v1/organizations/${organizationId}/observations/${item.id}/media-status`}
                      language={language}
                      writable={false}
                    />
                  )}
                </>
              )}
              <dl>
                <dt>{words.published}</dt>
                <dd>
                  {item.content.publishedAt
                    ? dateFormat.format(new Date(item.content.publishedAt))
                    : words.unavailable}
                </dd>
                <dt>{words.observed}</dt>
                <dd>{dateFormat.format(new Date(item.observedAt))}</dd>
                <dt>{words.views}</dt>
                <dd>
                  {item.views === null
                    ? words.unavailable
                    : numbers.format(BigInt(item.views))}
                </dd>
                <dt>{words.engagement}</dt>
                <dd>
                  {item.engagement === null
                    ? words.unavailable
                    : numbers.format(BigInt(item.engagement))}
                </dd>
              </dl>
            </li>
          ))}
        </ul>
      )}
      {entries && next && (
        <button
          type="button"
          onClick={() => {
            setEntries(undefined);
            setNext(null);
            setAfter(next);
          }}
        >
          {words.next}
        </button>
      )}
    </section>
  );
}
