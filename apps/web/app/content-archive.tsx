"use client";
import { useEffect, useState } from "react";
import { EvidenceFiles } from "./review/evidence-files";
import styles from "./content-archive.module.css";

type MediaType = "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM" | "DOCUMENT" | "UNKNOWN";

function showsProtectedMedia(entry: Entry) {
  const { mediaType, source } = entry.content;
  return (
    source.provider === "TELEGRAM" ||
    (source.provider === "INSTAGRAM" &&
      (mediaType === "IMAGE" ||
        mediaType === "VIDEO" ||
        mediaType === "CAROUSEL_ALBUM"))
  );
}
type Entry = {
  id: string;
  observedAt: string;
  text: string;
  views: string | null;
  engagement: string | null;
  content: {
    id: string;
    mediaType: MediaType | null;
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
    tooLarge:
      "نمونهٔ شواهد از حد بررسی بزرگ‌تر است. یک بازه یا منبع محدودتر انتخاب کنید.",
    loading: "در حال دریافت مشاهده‌ها…",
    empty: "مشاهدهٔ قابل نمایش وجود ندارد.",
    analyze: "تحلیل مشاهده",
    media: "رسانه",
    mediaType: "نوع رسانه",
    allMedia: "همهٔ انواع رسانه",
    IMAGE: "تصویر",
    VIDEO: "ویدئو",
    CAROUSEL_ALBUM: "آلبوم",
    DOCUMENT: "سند",
    UNKNOWN: "رسانه ثبت نشده",
    versions: "تاریخچهٔ نسخه‌های محتوا",
    noVersions: "نسخه‌ای برای نمایش وجود ندارد.",
    versionAccess: "دسترسی به تاریخچهٔ این محتوا مجاز نیست.",
    versionError: "دریافت تاریخچهٔ محتوا ممکن نشد.",
    firstSeen: "نخستین مشاهدهٔ نسخه · UTC",
    lastSeen: "آخرین مشاهدهٔ نسخه · UTC",
    observationCount: "تعداد مشاهده‌های نسخه",
    published: "انتشار",
    unavailable: "ناموجود",
    topic: "موضوع",
    allTopics: "همهٔ موضوع‌ها",
    loadingTopics: "در حال دریافت موضوع‌ها…",
    topicsUnavailable: "فهرست موضوع‌ها در دسترس نیست.",
    observed: "مشاهده · UTC",
    views: "بازدید",
    engagement: "تعامل",
    next: "صفحهٔ بعد",
    saved: "جست‌وجوهای ذخیره‌شده",
    save: "ذخیرهٔ جست‌وجوی فعلی",
    searchName: "نام جست‌وجو",
    remove: "حذف",
    savedError: "مدیریت جست‌وجوهای ذخیره‌شده ممکن نشد.",
    savedUnavailable: "این جست‌وجوی ذخیره‌شده در دسترس نیست.",
    analyticalScope: "محدودهٔ شواهد تحلیلی اعمال شده است.",
    rankedTerm: "عبارت رتبه‌بندی‌شده",
    clearAnalyticalScope: "پاک کردن محدودهٔ تحلیل",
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
    tooLarge:
      "The evidence sample exceeds the analysis limit. Choose a narrower date range or source.",
    loading: "Loading observations…",
    empty: "No authorized observations match.",
    analyze: "Analyze observation",
    media: "Media",
    mediaType: "Media type",
    allMedia: "All media types",
    IMAGE: "Image",
    VIDEO: "Video",
    CAROUSEL_ALBUM: "Carousel",
    DOCUMENT: "Document",
    UNKNOWN: "No recorded media type",
    versions: "Content version history",
    noVersions: "No content versions to display.",
    versionAccess: "You do not have access to this content history.",
    versionError: "Could not load content history.",
    firstSeen: "Version first observed · UTC",
    lastSeen: "Version last observed · UTC",
    observationCount: "Observations of this version",
    published: "Published",
    unavailable: "Unavailable",
    topic: "Topic",
    allTopics: "All topics",
    loadingTopics: "Loading topics…",
    topicsUnavailable: "The topic catalog is unavailable.",
    observed: "Observed · UTC",
    views: "Views",
    engagement: "Engagement",
    next: "Next page",
    saved: "Saved searches",
    save: "Save current search",
    searchName: "Search name",
    remove: "Remove",
    savedError: "Could not manage saved searches.",
    savedUnavailable: "This saved search is unavailable.",
    analyticalScope: "Analytical evidence scope applied.",
    rankedTerm: "Ranked expression",
    clearAnalyticalScope: "Clear analysis scope",
  },
};
function dateFormatter(locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
}

type ContentVersion = {
  id: string;
  observationId: string;
  text: string;
  firstObservedAt: string;
  lastObservedAt: string;
  observationCount: string;
};

function ArchiveVersionHistory({
  path,
  organizationId,
  language,
  media,
}: {
  path: string;
  organizationId: string;
  language: "fa" | "en";
  media: boolean;
}) {
  const words = copy[language];
  const locale = language === "fa" ? "fa-IR" : "en-GB";
  const format = dateFormatter(locale);
  const numbers = new Intl.NumberFormat(locale);
  const [versions, setVersions] = useState<ContentVersion[]>();
  const [cursor, setCursor] = useState<string>();
  const [next, setNext] = useState<string>();
  const [problem, setProblem] = useState<"versionError" | "versionAccess">();
  const [revision, setRevision] = useState(0);
  const [view, setView] = useState<string>();
  useEffect(() => {
    const request = new AbortController();
    void fetch(path + (cursor ? "?after=" + encodeURIComponent(cursor) : ""), {
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
    })
      .then(async (reply) => {
        if (!reply.ok) {
          if (!request.signal.aborted)
            setProblem(
              [401, 403, 404].includes(reply.status)
                ? "versionAccess"
                : "versionError",
            );
          return;
        }
        const page: { versions: ContentVersion[]; next: string | null } =
          await reply.json();
        if (!request.signal.aborted) {
          setVersions(page.versions);
          setNext(page.next ?? undefined);
        }
      })
      .catch(() => {
        if (!request.signal.aborted) setProblem("versionError");
      });
    return () => request.abort();
  }, [path, cursor, revision]);
  function showPage(after?: string) {
    setVersions(undefined);
    setNext(undefined);
    setProblem(undefined);
    setView(undefined);
    setCursor(after);
    setRevision((value) => value + 1);
  }
  return (
    <section aria-label={words.versions}>
      <h3>{words.versions}</h3>
      {problem ? (
        <p role="alert">{words[problem]}</p>
      ) : !versions ? (
        <p role="status">{words.loading}</p>
      ) : !versions.length ? (
        <p>{words.noVersions}</p>
      ) : (
        <ol>
          {versions.map((version) => (
            <li key={version.id}>
              {version.text && <p dir="auto">{version.text}</p>}
              <dl>
                <dt>{words.firstSeen}</dt>
                <dd>
                  <time dateTime={version.firstObservedAt}>
                    {format.format(new Date(version.firstObservedAt))}
                  </time>
                </dd>
                <dt>{words.lastSeen}</dt>
                <dd>
                  <time dateTime={version.lastObservedAt}>
                    {format.format(new Date(version.lastObservedAt))}
                  </time>
                </dd>
                <dt>{words.observationCount}</dt>
                <dd>{numbers.format(BigInt(version.observationCount))}</dd>
              </dl>
              {media && (
                <>
                  <button
                    type="button"
                    aria-expanded={view === version.id}
                    onClick={() =>
                      setView(view === version.id ? undefined : version.id)
                    }
                  >
                    {words.media}
                  </button>
                  {view === version.id && (
                    <EvidenceFiles
                      path={`/api/v1/organizations/${organizationId}/observations/${version.observationId}/files`}
                      statusPath={`/api/v1/organizations/${organizationId}/observations/${version.observationId}/media-status`}
                      language={language}
                      writable={false}
                    />
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
      )}
      {next && (
        <button type="button" onClick={() => showPage(next)}>
          {words.next}
        </button>
      )}
      {problem === "versionError" && (
        <button type="button" onClick={() => showPage(cursor)}>
          {words.refresh}
        </button>
      )}
    </section>
  );
}

export function ContentArchive({
  organizationId,
  initialQuery = "",
  initialFilters = "",
  initialLanguage = "fa",
}: {
  organizationId: string;
  initialQuery?: string;
  initialFilters?: string;
  initialLanguage?: "fa" | "en";
}) {
  const [language, setLanguage] = useState<"fa" | "en">(initialLanguage);
  const words = copy[language];
  const locale = language === "fa" ? "fa-IR" : "en-GB";
  const dateFormat = dateFormatter(locale);
  const numbers = new Intl.NumberFormat(locale);
  const [entries, setEntries] = useState<Entry[]>();
  const [openMedia, setOpenMedia] = useState<string>();
  const [openHistory, setOpenHistory] = useState<string>();
  const [error, setError] = useState<"error" | "tooLarge">();
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState(initialQuery);
  const [filters, setFilters] = useState(initialFilters);
  const [sources, setSources] = useState<{ id: string; identifier: string }[]>(
    [],
  );
  const [topics, setTopics] = useState<{ id: string; name: string }[]>();
  const [topicsError, setTopicsError] = useState(false);
  const [after, setAfter] = useState<string>();
  const [next, setNext] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedSearch[]>([]);
  const [savedError, setSavedError] = useState<
    "savedError" | "savedUnavailable"
  >();
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const savedPath =
    "/api/v1/organizations/" + organizationId + "/content/saved-searches";
  const currentFilters = new URLSearchParams(filters);
  const currentTopic = currentFilters.get("topicId");
  const analysisFields = (
    [
      "observation",
      "ruleId",
      "observedStart",
      "observedEnd",
      "rankedTerm",
      "rankedKind",
      "expression",
      "expressionKind",
    ] as const
  ).filter((field) => currentFilters.has(field));

  function applySearch(text: string, submitted: URLSearchParams) {
    setEntries(undefined);
    setError(undefined);
    setOpenHistory(undefined);
    setOpenMedia(undefined);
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
        if (!request.signal.aborted) setSavedError("savedError");
      });
    return () => request.abort();
  }, [savedPath]);
  useEffect(() => {
    const request = new AbortController();
    void fetch(
      "/api/v1/organizations/" +
        encodeURIComponent(organizationId) +
        "/saved-rules/topics",
      { cache: "no-store", signal: request.signal },
    )
      .then(async (reply) => {
        if (!reply.ok) throw new Error();
        const available: {
          id: string;
          name: string;
          status: string;
          visibility: string;
        }[] = await reply.json();
        if (!request.signal.aborted)
          setTopics(
            available.filter(
              ({ status, visibility }) =>
                status === "ACTIVE" && visibility === "ORGANIZATION",
            ),
          );
      })
      .catch(() => {
        if (!request.signal.aborted) setTopicsError(true);
      });
    return () => request.abort();
  }, [organizationId]);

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
        if (response.status === 413) {
          if (!controller.signal.aborted) {
            setEntries(undefined);
            setNext(null);
            setError("tooLarge");
          }
          return;
        }
        if (!response.ok) throw new Error();
        const page: { entries: Entry[]; next: string | null } =
          await response.json();
        if (controller.signal.aborted) return;
        setEntries(page.entries);
        setNext(page.next);
        setError(undefined);
      } catch {
        if (!controller.signal.aborted) {
          setEntries(undefined);
          setError("error");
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
      className={styles.archive}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2 id="archive-title">{words.title}</h2>
      {analysisFields.length > 0 && (
        <p className={styles.analyticalScope}>
          {words.analyticalScope}{" "}
          {entries && !error && currentFilters.has("rankedTerm") && (
            <>
              {words.rankedTerm} ·{" "}
              <bdi>{currentFilters.get("rankedTerm")}</bdi>{" "}
            </>
          )}
          <button
            type="button"
            onClick={() => {
              const nextFilters = new URLSearchParams(currentFilters);
              for (const field of analysisFields) nextFilters.delete(field);
              applySearch(query, nextFilters);
              setFormKey((value) => value + 1);
            }}
          >
            {words.clearAnalyticalScope}
          </button>
        </p>
      )}
      <label className={styles.language}>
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
        {analysisFields.map((field) => (
          <input
            key={field}
            type="hidden"
            name={field}
            value={currentFilters.get(field) ?? ""}
          />
        ))}
        <label>
          {words.query}{" "}
          <input
            name="query"
            type="search"
            maxLength={200}
            defaultValue={query}
          />
        </label>
        <fieldset className={styles.filters}>
          <legend>{words.filters}</legend>
          <div className={styles.filterFields}>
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
              {words.topic}{" "}
              <select name="topicId" defaultValue={currentTopic ?? ""}>
                <option value="">{words.allTopics}</option>
                {currentTopic &&
                  !topics?.some(({ id }) => id === currentTopic) && (
                    <option value={currentTopic}>{words.unavailable}</option>
                  )}
                {topics?.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {!topics && !topicsError && (
              <p role="status">{words.loadingTopics}</p>
            )}
            {topicsError && <p role="alert">{words.topicsUnavailable}</p>}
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
              {words.mediaType}{" "}
              <select
                name="mediaType"
                defaultValue={currentFilters.get("mediaType") ?? ""}
              >
                <option value="">{words.allMedia}</option>
                {(
                  [
                    "IMAGE",
                    "VIDEO",
                    "CAROUSEL_ALBUM",
                    "DOCUMENT",
                    "UNKNOWN",
                  ] as const
                ).map((type) => (
                  <option key={type} value={type}>
                    {words[type]}
                  </option>
                ))}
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
          </div>
        </fieldset>
        <button type="submit">{words.search}</button>
      </form>
      <section aria-label={words.saved}>
        <h3>{words.saved}</h3>
        <form
          className={styles.savedSearch}
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = new FormData(form).get("name");
            const fields = Object.fromEntries(currentFilters);
            if (query) fields.query = query;
            setSaving(true);
            setSavedError(undefined);
            try {
              const response = await fetch(savedPath, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name, filters: fields }),
              });
              if (response.status === 404) {
                setSavedError("savedUnavailable");
                return;
              }
              if (!response.ok) throw new Error();
              const search: SavedSearch = await response.json();
              setSaved((items) => [
                search,
                ...items.filter(({ id }) => id !== search.id),
              ]);
              form.reset();
            } catch {
              setSavedError("savedError");
            } finally {
              setSaving(false);
            }
          }}
        >
          <label>
            {words.searchName} <input name="name" required maxLength={120} />
          </label>
          <button
            type="submit"
            disabled={
              saving ||
              (analysisFields.length > 0 &&
                (!currentFilters.has("rankedTerm") ||
                  currentFilters.has("observation") ||
                  !entries?.length))
            }
          >
            {words.save}
          </button>
        </form>
        {savedError && <p role="alert">{words[savedError]}</p>}
        {saved.length > 0 && (
          <ul>
            {saved.map((search) => (
              <li key={search.id}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    setSavedError(undefined);
                    try {
                      const response = await fetch(
                        savedPath + "/" + search.id,
                        {
                          cache: "no-store",
                        },
                      );
                      if (response.status === 404) {
                        setSaved((items) =>
                          items.filter(({ id }) => id !== search.id),
                        );
                        setSavedError("savedUnavailable");
                        return;
                      }
                      if (!response.ok) throw new Error();
                      const fresh: SavedSearch = await response.json();
                      const { query: text = "", ...fields } = fresh.filters;
                      applySearch(text, new URLSearchParams(fields));
                      setFormKey((value) => value + 1);
                    } catch {
                      setSavedError("savedError");
                    } finally {
                      setSaving(false);
                    }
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
                    setSavedError(undefined);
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
                      setSavedError("savedError");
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
          setError(undefined);
          setAfter(undefined);
          setNext(null);
          setRevision((value) => value + 1);
        }}
      >
        {words.refresh}
      </button>
      {error ? (
        <p role="alert">{words[error]}</p>
      ) : !entries ? (
        <p role="status">{words.loading}</p>
      ) : entries.length === 0 ? (
        <p>{words.empty}</p>
      ) : (
        <ul className={styles.results}>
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
              <button
                type="button"
                aria-expanded={openHistory === item.id}
                onClick={() =>
                  setOpenHistory(openHistory === item.id ? undefined : item.id)
                }
              >
                {words.versions}
              </button>
              {openHistory === item.id && (
                <ArchiveVersionHistory
                  path={`/api/v1/organizations/${organizationId}/content/${item.content.id}/versions`}
                  organizationId={organizationId}
                  language={language}
                  media={showsProtectedMedia(item)}
                />
              )}
              {showsProtectedMedia(item) && (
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
                <dt>{words.mediaType}</dt>
                <dd>{words[item.content.mediaType ?? "UNKNOWN"]}</dd>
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
