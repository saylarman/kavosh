"use client";

import { TopicFrequencyPanel } from "./topic-frequency-panel";
import { TopicTrendPanel } from "./topic-trend-panel";

import { HistoricalMatchingJobs } from "./historical-matching-jobs";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Span = { start: number; end: number };
type SavedRule = {
  id: string;
  name: string;
  active: boolean;
  currentVersion: number;
  visibility: "PERSONAL" | "ORGANIZATION" | "TEAM";
  sourceId: string | null;
  teamId: string | null;
  topicId: string | null;
};
type History = SavedRule & {
  editable: boolean;
  versions: { version: number; definition: unknown }[];
};
type Preview = { text: string; matched: boolean; spans: Span[] };

const words = {
  fa: {
    title: "آزمون قاعدهٔ تطبیق",
    intro:
      "قاعده را روی متن خودتان امتحان کنید. فقط نام و ساختار قاعده ذخیره می‌شوند.",
    personal: "شخصی",
    shared: "سازمانی",
    team: "تیمی",
    teamLabel: "تیم قاعده",
    chooseTeam: "انتخاب تیم",
    topics: "موضوع‌ها",
    topicVisibility: "دامنهٔ موضوع",
    topicDescription: "توضیحات",
    topicCategory: "دسته",
    topicPriority: "اولویت",
    topicTags: "برچسب‌ها (جداشده با ویرگول)",
    topicEdit: "ویرایش موضوع",
    topicSave: "ذخیرهٔ موضوع",
    topicCancel: "انصراف",
    topicActive: "فعال",
    topicArchived: "بایگانی‌شده",
    topicStale: "موضوع تغییر کرده است. فهرست را دوباره بارگیری کنید.",
    topicSaved: "موضوع ذخیره شد.",
    topic: "موضوع",
    noTopic: "بدون موضوع",
    keepTopic: "موضوع فعلی را حفظ کن",
    ruleTopicEdit: "موضوع نسخهٔ جدید قاعده",
    topicName: "نام موضوع جدید",
    createTopic: "ایجاد موضوع",
    topicError: "دریافت یا ذخیرهٔ موضوع ممکن نشد.",
    topicConflict: "موضوعی با این نام وجود دارد.",
    topicCreated: "موضوع ایجاد شد.",
    historical: "بازپردازش مشاهده‌های پیشین",
    historicalWindow: "بازهٔ شامل هر دو تاریخ، تا ۳۱ روز و ۱۰۰ مشاهده.",
    historicalFrom: "از تاریخ",
    historicalThrough: "تا تاریخ",
    historicalRun: "بازپردازش",
    historicalRange: "بازه‌ای معتبر تا ۳۱ روز انتخاب کنید.",
    historicalError: "بازپردازش انجام نشد. بازه و مجوز دسترسی را بررسی کنید.",
    historicalLimit:
      "این بازه بیش از ۱۰۰ مشاهده دارد. بازهٔ کوتاه‌تری انتخاب کنید.",
    historicalEvaluated: "بررسی‌شده",
    historicalMatched: "منطبق",
    historicalInserted: "انطباق جدید",
    historicalHistory: "سابقهٔ بازپردازش",
    historicalHistoryEmpty: "سابقهٔ بازپردازشی وجود ندارد.",
    historicalHistoryError: "دریافت سابقهٔ بازپردازش ممکن نشد.",
    historicalOlder: "اجراهای قدیمی‌تر",
    rules: "قواعد ذخیره‌شده",
    version: "نسخه",
    active: "فعال",
    inactive: "غیرفعال",
    history: "تاریخچهٔ",
    close: "بستن تاریخچه",
    name: "نام قاعده",
    text: "متن آزمون",
    terms: "عبارت‌ها یا هشتگ‌ها، جداشده با ویرگول",
    operator: "شرط تطبیق",
    and: "همهٔ عبارت‌ها",
    or: "دست‌کم یک عبارت",
    exclude: "عبارت‌های مستثنا",
    exact: "تطبیق دقیق",
    preview: "آزمون قاعده",
    save: "ذخیره قاعدهٔ جدید",
    activate: "قاعده فعال باشد",
    newVersion: "ثبت نسخهٔ بعدی برای قاعدهٔ انتخاب‌شده",
    matched: "قاعده منطبق شد.",
    notMatched: "انطباقی پیدا نشد.",
    excerpts: "عبارت‌های منطبق",
    visibility: "دامنهٔ قاعدهٔ جدید",
    source: "منبع قاعدهٔ مشترک",
    choose: "انتخاب منبع",
    scoped:
      "قاعده و نتیجهٔ آن فقط برای اعضایی نمایش داده می‌شود که به منبع و اتصال دسترسی دارند.",
    readOnly: "این قاعده برای شما فقط خواندنی است.",
    loading: "در حال دریافت…",
    forbidden: "دسترسی لازم برای این عملیات را ندارید.",
    emptyRules: "قاعدهٔ ذخیره‌شده‌ای وجود ندارد.",
    emptySource: "منبع فعال و مجازی برای این قاعده در دسترس نیست.",
    rulesError: "دریافت قواعد ذخیره‌شده ممکن نشد.",
    historyError: "دریافت تاریخچه ممکن نشد.",
    sourcesError: "دریافت منابع مجاز ممکن نشد.",
    termsError: "یک تا بیست عبارت وارد کنید.",
    exclusionError: "حداکثر بیست عبارت مستثنا وارد کنید.",
    nameError: "نام قاعده را وارد کنید.",
    conflict: "نسخه تغییر کرده یا نام تکراری است. تاریخچه را دوباره باز کنید.",
    saved: "نسخهٔ قاعده ذخیره شد.",
    failed: "ارزیابی قاعده ممکن نشد. عبارت‌ها و مجوز دسترسی را بررسی کنید.",
  },
  en: {
    title: "Test a matching rule",
    intro: "Try a rule on your own text. Test text is discarded.",
    personal: "Personal",
    shared: "Organization",
    team: "Team",
    teamLabel: "Rule team",
    chooseTeam: "Select a team",
    topics: "Topics",
    topicVisibility: "Topic visibility",
    topicDescription: "Description",
    topicCategory: "Category",
    topicPriority: "Priority",
    topicTags: "Tags (comma-separated)",
    topicEdit: "Edit topic",
    topicSave: "Save topic",
    topicCancel: "Cancel",
    topicActive: "Active",
    topicArchived: "Archived",
    topicStale: "The topic changed. Reload the list.",
    topicSaved: "Topic saved.",
    topic: "Topic",
    noTopic: "No topic",
    keepTopic: "Keep current topic",
    ruleTopicEdit: "Topic for the new rule version",
    topicName: "New topic name",
    createTopic: "Create topic",
    topicError: "Could not load or save topics.",
    topicConflict: "A topic with this name already exists.",
    topicCreated: "The topic was created.",
    historical: "Reprocess past observations",
    historicalWindow:
      "Both dates are included. Up to 31 days and 100 observations.",
    historicalFrom: "From date",
    historicalThrough: "Through date",
    historicalRun: "Reprocess",
    historicalRange: "Choose a valid date range of up to 31 days.",
    historicalError:
      "Could not reprocess observations. Check the date range and your access.",
    historicalLimit:
      "This period contains more than 100 observations. Choose a shorter period.",
    historicalEvaluated: "Evaluated",
    historicalMatched: "Matched",
    historicalInserted: "New matches",
    historicalHistory: "Reprocessing history",
    historicalHistoryEmpty: "No reprocessing history is available.",
    historicalHistoryError: "Could not load reprocessing history.",
    historicalOlder: "Older runs",
    rules: "Saved rules",
    version: "Version",
    active: "Active",
    inactive: "Inactive",
    history: "History for",
    close: "Close history",
    name: "Rule name",
    text: "Test text",
    terms: "Comma-separated terms or hashtags",
    operator: "Matching condition",
    and: "All terms",
    or: "At least one term",
    exclude: "Excluded terms",
    exact: "Exact matching",
    preview: "Test rule",
    save: "Save new rule",
    activate: "Enable rule",
    newVersion: "Save new version for selected rule",
    matched: "The rule matched.",
    notMatched: "No match found.",
    excerpts: "Matched terms",
    visibility: "New rule visibility",
    source: "Source for shared rule",
    choose: "Select a source",
    scoped:
      "Only members with access to the source and its connection can view this rule and its matches.",
    readOnly: "You have read-only access to this rule.",
    loading: "Loading…",
    forbidden: "You do not have permission for this action.",
    emptyRules: "There are no saved rules.",
    emptySource: "No active authorized source is available for this rule.",
    rulesError: "Could not load saved rules.",
    historyError: "Could not load rule history.",
    sourcesError: "Could not load authorized sources.",
    termsError: "Enter one to twenty terms.",
    exclusionError: "Enter up to twenty excluded terms.",
    nameError: "Enter a rule name.",
    conflict:
      "The version changed or the name is already in use. Reopen the history and try again.",
    saved: "The rule version was saved.",
    failed: "Could not apply the rule. Check its terms and your access.",
  },
};

function TopicStatistics({
  path,
  language,
}: {
  path: string;
  language: "fa" | "en";
}) {
  const [values, setValues] = useState<{
    matchedObservations: number;
    matchedSources: number;
  }>();
  const [issue, setIssue] = useState<"absent" | "denied" | "error">();
  const fa = language === "fa";
  const title = fa ? "آمار موضوع" : "Topic statistics";
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      request.abort();
      setIssue("error");
    }, 10_000);
    void (async () => {
      try {
        const reply = await fetch(path, {
          cache: "no-store",
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        if (reply.status === 401 || reply.status === 403) {
          setIssue("denied");
          return;
        }
        if (reply.status === 404) {
          setIssue("absent");
          return;
        }
        if (!reply.ok) throw new Error();
        const data = await reply.json();
        if (!request.signal.aborted) setValues(data);
      } catch {
        if (!request.signal.aborted) setIssue("error");
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [path]);
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {issue === "absent" && (
        <p role="status">
          {fa
            ? "موضوع دیگر در دسترس نیست."
            : "This topic is no longer available."}
        </p>
      )}
      {issue === "denied" && (
        <p role="alert">
          {fa
            ? "دسترسی به آمار موضوع ندارید."
            : "You cannot access these statistics."}
        </p>
      )}
      {issue === "error" && (
        <p role="alert">
          {fa ? "دریافت آمار ممکن نشد." : "Could not load topic statistics."}
        </p>
      )}
      {!values && !issue && (
        <p role="status">
          {fa ? "در حال دریافت آمار…" : "Loading topic statistics…"}
        </p>
      )}
      {values && (
        <dl>
          <dt>{fa ? "مشاهده‌های منطبق" : "Matched observations"}</dt>
          <dd>
            {values.matchedObservations.toLocaleString(fa ? "fa-IR" : "en-GB")}
          </dd>
          <dt>{fa ? "منابع منطبق" : "Matched sources"}</dt>
          <dd>
            {values.matchedSources.toLocaleString(fa ? "fa-IR" : "en-GB")}
          </dd>
        </dl>
      )}
    </section>
  );
}

function TopicAudit({
  path,
  language,
}: {
  path: string;
  language: "fa" | "en";
}) {
  const [rows, setRows] =
    useState<{ id: string; action: string; occurredAt: string }[]>();
  const [issue, setIssue] = useState<"denied" | "error">();
  const fa = language === "fa";
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      request.abort();
      setRows(undefined);
      setIssue("error");
    }, 10_000);
    void (async () => {
      try {
        const reply = await fetch(path, {
          cache: "no-store",
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        if ([401, 403, 404].includes(reply.status)) {
          setRows(undefined);
          setIssue("denied");
          return;
        }
        if (!reply.ok) throw new Error();
        const data = await reply.json();
        if (!request.signal.aborted) setRows(data);
      } catch {
        if (!request.signal.aborted) {
          setRows(undefined);
          setIssue("error");
        }
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [path]);

  const date = new Intl.DateTimeFormat(fa ? "fa-IR" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  return (
    <section aria-label={fa ? "تاریخچهٔ موضوع" : "Topic history"}>
      <h3>{fa ? "تاریخچهٔ موضوع" : "Topic history"}</h3>
      {issue === "denied" && (
        <p role="alert">
          {fa
            ? "دسترسی به تاریخچهٔ موضوع ندارید."
            : "You cannot access this topic’s history."}
        </p>
      )}
      {issue === "error" && (
        <p role="alert">
          {fa ? "دریافت تاریخچه ممکن نشد." : "Could not load topic history."}
        </p>
      )}
      {!rows && !issue && (
        <p role="status">
          {fa ? "در حال دریافت تاریخچه…" : "Loading topic history…"}
        </p>
      )}
      {rows?.length === 0 && (
        <p>{fa ? "رویدادی ثبت نشده است." : "No events have been recorded."}</p>
      )}
      {rows && rows.length > 0 && (
        <ul>
          {rows.map(({ id, action, occurredAt }) => (
            <li key={id}>
              {action === "matching.topic_created"
                ? fa
                  ? "موضوع ایجاد شد."
                  : "Topic created."
                : action === "matching.topic_versioned"
                  ? fa
                    ? "موضوع ویرایش شد."
                    : "Topic edited."
                  : fa
                    ? "موضوع تغییر کرد."
                    : "Topic changed."}
              {" · "}
              <time dateTime={occurredAt}>
                {date.format(new Date(occurredAt))} UTC
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function HistoricalMatching({
  base,
  organizationId,
  rule,
  language,
}: {
  base: string;
  organizationId: string;
  rule: History;
  language: keyof typeof words;
}) {
  type Counts = { evaluated: number; matched: number; inserted: number };
  type Execution = Counts & {
    id: string;
    createdAt: string;
    version: number;
    from: string;
    through: string;
  };
  const t = words[language];
  const locale = language === "fa" ? "fa-IR" : "en";
  const number = new Intl.NumberFormat(locale);
  const timestamp = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const [pending, setPending] = useState(false);
  const [counts, setCounts] = useState<Counts>();
  const [error, setError] = useState<
    | "historicalRange"
    | "historicalError"
    | "historicalLimit"
    | "conflict"
    | "forbidden"
  >();

  const [executions, setExecutions] = useState<Execution[]>();
  const [historyError, setHistoryError] = useState<
    "historicalHistoryError" | "forbidden"
  >();
  const [historyRequest, setHistoryRequest] = useState<{ before?: string }>({});
  const [nextHistory, setNextHistory] = useState<string>();
  const [historyPending, setHistoryPending] = useState(true);
  const historyPath =
    base + "/saved-rules/" + encodeURIComponent(rule.id) + "/historical";

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(10000),
    ]);
    const before = historyRequest.before;
    const url = before
      ? historyPath + "?before=" + encodeURIComponent(before)
      : historyPath;
    void fetch(url, { signal, cache: "no-store" })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (
          response.status === 401 ||
          response.status === 403 ||
          response.status === 404
        ) {
          setExecutions(undefined);
          setNextHistory(undefined);
          setHistoryError("forbidden");
          return;
        }
        if (!response.ok) throw new Error();
        const history: Execution[] = await response.json();
        if (controller.signal.aborted) return;
        setExecutions((current) => {
          const rows = new Map(
            (before ? (current ?? []) : []).map((run) => [run.id, run]),
          );
          for (const run of history)
            if (!rows.has(run.id)) rows.set(run.id, run);
          return [...rows.values()];
        });
        const cursor = response.headers.get("x-next-history-cursor");
        setNextHistory(cursor && cursor !== before ? cursor : undefined);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setExecutions(undefined);
        setNextHistory(undefined);
        setHistoryError("historicalHistoryError");
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryPending(false);
      });
    return () => controller.abort();
  }, [historyPath, historyRequest]);

  function reloadHistory() {
    setExecutions(undefined);
    setHistoryError(undefined);
    setNextHistory(undefined);
    setHistoryPending(true);
    setHistoryRequest({});
  }

  function loadOlder() {
    if (!nextHistory || historyPending) return;
    setHistoryPending(true);
    setHistoryRequest({ before: nextHistory });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setCounts(undefined);
    setError(undefined);
    const values = new FormData(event.currentTarget);
    const from = String(values.get("from") ?? "");
    const through = String(values.get("through") ?? "");
    const duration = Date.parse(through) - Date.parse(from);
    if (
      !Number.isFinite(duration) ||
      duration < 0 ||
      duration >= 31 * 86400000
    ) {
      setError("historicalRange");
      return;
    }
    setPending(true);
    try {
      const response = await fetch(historyPath, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          from,
          through,
          expectedVersion: rule.currentVersion,
        }),
      });
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 404
      ) {
        reloadHistory();
        setError("forbidden");
        return;
      }
      if (response.status === 409) {
        setError("conflict");
        return;
      }
      if (response.status === 413) {
        setError("historicalLimit");
        return;
      }
      if (!response.ok) throw new Error();
      const result: Counts = await response.json();
      setCounts(result);
      reloadHistory();
    } catch {
      setError("historicalError");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <form onSubmit={submit}>
        <fieldset disabled={pending}>
          <legend>{t.historical}</legend>
          <p>{t.historicalWindow}</p>
          <label>
            {t.historicalFrom}
            <input type="date" name="from" required />
          </label>
          <label>
            {t.historicalThrough}
            <input type="date" name="through" required />
          </label>
          <button>{t.historicalRun}</button>
        </fieldset>
        {pending && <p role="status">{t.loading}</p>}
        {error && <p role="alert">{t[error]}</p>}
        {counts && (
          <dl role="status">
            <dt>{t.historicalEvaluated}</dt>
            <dd>{number.format(counts.evaluated)}</dd>
            <dt>{t.historicalMatched}</dt>
            <dd>{number.format(counts.matched)}</dd>
            <dt>{t.historicalInserted}</dt>
            <dd>{number.format(counts.inserted)}</dd>
          </dl>
        )}
      </form>
      <section aria-label={t.historicalHistory}>
        <h4>{t.historicalHistory}</h4>
        {historyPending && <p role="status">{t.loading}</p>}
        {historyError && <p role="alert">{t[historyError]}</p>}
        {executions?.length === 0 && <p>{t.historicalHistoryEmpty}</p>}
        {executions && executions.length > 0 && (
          <ol>
            {executions.map((run) => (
              <li key={run.id}>
                <time dateTime={run.createdAt}>
                  {timestamp.format(new Date(run.createdAt))}
                </time>
                {" · "}
                {t.version} {number.format(run.version)}
                <dl>
                  <dt>{t.historicalFrom}</dt>
                  <dd>
                    <time dateTime={run.from}>
                      <bdi>{run.from}</bdi>
                    </time>
                  </dd>
                  <dt>{t.historicalThrough}</dt>
                  <dd>
                    <time dateTime={run.through}>
                      <bdi>{run.through}</bdi>
                    </time>
                  </dd>
                  <dt>{t.historicalEvaluated}</dt>
                  <dd>{number.format(run.evaluated)}</dd>
                  <dt>{t.historicalMatched}</dt>
                  <dd>{number.format(run.matched)}</dd>
                  <dt>{t.historicalInserted}</dt>
                  <dd>{number.format(run.inserted)}</dd>
                </dl>
              </li>
            ))}
          </ol>
        )}
        {nextHistory && (
          <button
            type="button"
            onClick={loadOlder}
            disabled={historyPending || pending}
          >
            {t.historicalOlder}
          </button>
        )}
      </section>
      <HistoricalMatchingJobs
        organizationId={organizationId}
        ruleId={rule.id}
        expectedVersion={rule.currentVersion}
        language={language}
        onFinished={reloadHistory}
      />
    </>
  );
}

export function MatchingPreview({
  organizationId,
  canManage,
  managedTeams,
}: {
  organizationId: string;
  canManage: boolean;
  managedTeams: { id: string; name: string }[];
}) {
  const [result, setResult] = useState<Preview>();
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const t = words[language];
  const [message, setMessage] = useState<keyof typeof t>();
  const [rulesStatus, setRulesStatus] = useState<
    "loading" | "ready" | "rulesError" | "forbidden"
  >("loading");
  const [visibility, setVisibility] = useState<
    "PERSONAL" | "ORGANIZATION" | "TEAM"
  >("PERSONAL");
  const [sources, setSources] =
    useState<{ id: string; identifier: string }[]>();
  const [sourceError, setSourceError] = useState<
    "sourcesError" | "forbidden"
  >();
  const [sourceId, setSourceId] = useState("");
  const [topics, setTopics] = useState<
    {
      id: string;
      name: string;
      visibility: "PERSONAL" | "TEAM" | "ORGANIZATION";
      teamId: string | null;
      description: string | null;
      category: string | null;
      priority: number;
      tags: string[];
      status: "ACTIVE" | "ARCHIVED";
      version: number;
      canManage?: boolean;
    }[]
  >();
  const [topicId, setTopicId] = useState("");
  const [topicName, setTopicName] = useState("");
  const [topicScope, setTopicScope] = useState(
    canManage ? "ORGANIZATION" : "PERSONAL",
  );
  const [editingTopic, setEditingTopic] = useState<string>();
  const [statisticsTopic, setStatisticsTopic] = useState<string>();
  const topic = topics?.find(({ id }) => id === editingTopic);
  const [topicRevision, setTopicRevision] = useState(0);
  const [topicPending, setTopicPending] = useState(false);
  const [topicFeedback, setTopicFeedback] = useState<
    | "topicError"
    | "topicConflict"
    | "topicCreated"
    | "topicSaved"
    | "topicStale"
    | "forbidden"
  >();
  const [teamId, setTeamId] = useState("");
  const publishingShared =
    (visibility === "ORGANIZATION" && canManage) ||
    (visibility === "TEAM" && managedTeams.length > 0);
  const readyToSave =
    visibility === "PERSONAL" ||
    (publishingShared &&
      !!sourceId &&
      (visibility !== "TEAM" ||
        managedTeams.some((team) => team.id === teamId)));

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
        if (response.status === 401 || response.status === 403) {
          if (!controller.signal.aborted) setRulesStatus("forbidden");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        setRules(data);
        setRulesStatus("ready");
      } catch {
        if (!controller.signal.aborted) setRulesStatus("rulesError");
      }
    }
    void load();
    return () => controller.abort();
  }, [base, revision]);
  useEffect(() => {
    if (!publishingShared) return;
    const controller = new AbortController();
    const options = { signal: controller.signal, cache: "no-store" as const };
    async function load() {
      try {
        const [sourceReply, connectionReply] = await Promise.all([
          fetch(base + "/sources", options),
          fetch(base + "/connections", options),
        ]);
        if (
          [sourceReply, connectionReply].some(
            ({ status }) => status === 401 || status === 403,
          )
        ) {
          if (!controller.signal.aborted) setSourceError("forbidden");
          return;
        }
        if (!sourceReply.ok || !connectionReply.ok) throw new Error();
        const allSources: {
          id: string;
          identifier: string;
          connectionId: string;
          state: string;
          accessState: string;
        }[] = await sourceReply.json();
        const allConnections: { id: string; state: string }[] =
          await connectionReply.json();
        const connected = new Set(
          allConnections
            .filter(({ state }) => state === "CONNECTED")
            .map(({ id }) => id),
        );
        if (!controller.signal.aborted)
          setSources(
            allSources.filter(
              ({ state, accessState, connectionId }) =>
                state === "ACTIVE" &&
                accessState === "AUTHORIZED" &&
                connected.has(connectionId),
            ),
          );
      } catch {
        if (!controller.signal.aborted) setSourceError("sourcesError");
      }
    }
    void load();
    return () => controller.abort();
  }, [base, publishingShared, visibility]);

  const topicsPath = base + "/saved-rules/topics";
  useEffect(() => {
    const controller = new AbortController();
    void fetch(topicsPath, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setTopicFeedback("forbidden");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setTopics(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setTopicFeedback("topicError");
      });
    return () => controller.abort();
  }, [topicsPath, topicRevision]);

  async function createTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = topicName.trim();
    if (!name || topicPending) return;
    setTopicPending(true);
    setTopicFeedback(undefined);
    try {
      const values = new FormData(event.currentTarget);
      const read = (key: string) => String(values.get(key) ?? "").trim();
      const description = read("description");
      const category = read("category");
      const response = await fetch(
        topic ? topicsPath + "/" + encodeURIComponent(topic.id) : topicsPath,
        {
          method: topic ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name,
            description: description || null,
            category: category || null,
            priority: Number(read("priority")),
            tags: read("tags")
              .split(/[,،]/u)
              .map((tag) => tag.trim())
              .filter(Boolean),
            ...(topic
              ? { expectedVersion: topic.version, status: read("status") }
              : {
                  visibility: topicScope,
                  ...(topicScope === "TEAM"
                    ? { teamId: read("topicTeam") }
                    : {}),
                }),
          }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setTopicFeedback("forbidden");
        return;
      }
      if (response.status === 409) {
        setTopicFeedback(topic ? "topicStale" : "topicConflict");
        if (topic) {
          setEditingTopic(undefined);
          setTopicName("");
          setTopicRevision((revision) => revision + 1);
        }
        return;
      }
      if (!response.ok) throw new Error();
      const saved = await response.json();
      setTopics((current) => [
        ...(current ?? []).filter(({ id }) => id !== saved.id),
        saved,
      ]);
      setTopicName("");
      setEditingTopic(undefined);
      if (saved.visibility === "ORGANIZATION" && saved.status === "ACTIVE")
        setTopicId(saved.id);
      else if (topicId === saved.id) setTopicId("");
      setTopicFeedback(topic ? "topicSaved" : "topicCreated");
    } catch {
      setTopicFeedback("topicError");
    } finally {
      setTopicPending(false);
    }
  }

  async function loadHistory(id: string) {
    setHistory(undefined);
    try {
      const response = await fetch(base + "/saved-rules/" + id + "/versions", {
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setMessage("forbidden");
        return;
      }
      if (!response.ok) throw new Error();
      setHistory(await response.json());
    } catch {
      setMessage("historyError");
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
      setMessage("termsError");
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
      setMessage("exclusionError");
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
    setMessage(undefined);
    try {
      if (action === "save" || action === "version") {
        const name = String(values.get("name")).trim();
        if (!name) {
          setMessage("nameError");
          return;
        }
        if (action === "version" && !history?.editable) return;
        if (action === "save" && !readyToSave) return;
        const path =
          base +
          "/saved-rules" +
          (action === "version" ? "/" + history!.id : "");
        const versionTopic = values.get("versionTopic");
        const binding =
          action === "version"
            ? versionTopic === "clear"
              ? { topicId: null }
              : typeof versionTopic === "string" &&
                  versionTopic &&
                  history &&
                  matchingTopics(history.visibility, history.teamId).some(
                    ({ id }) => id === versionTopic,
                  )
                ? { topicId: versionTopic }
                : {}
            : matchingTopics(visibility, teamId).some(
                  ({ id }) => id === topicId,
                )
              ? { topicId }
              : {};
        const saved = await fetch(path, {
          method: action === "version" ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name,
            rule,
            ...binding,
            ...(action === "version"
              ? {
                  expectedVersion: history?.currentVersion,
                  active: values.get("active") === "on",
                }
              : visibility !== "PERSONAL"
                ? {
                    visibility,
                    sourceId,
                    ...(visibility === "TEAM" ? { teamId } : {}),
                  }
                : {}),
          }),
        });
        if (saved.status === 409) {
          setMessage("conflict");
          return;
        }
        if (saved.status === 401 || saved.status === 403) {
          setMessage("forbidden");
          return;
        }
        if (!saved.ok) throw new Error();
        const record = (await saved.json()) as SavedRule;
        setRevision((value) => value + 1);
        await loadHistory(record.id);
        setMessage("saved");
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
      setMessage("failed");
    } finally {
      setPending(false);
    }
  }

  function matchingTopics(
    ruleScope: SavedRule["visibility"],
    ruleTeam: string | null,
  ) {
    return (topics ?? []).filter(
      (row) =>
        row.status === "ACTIVE" &&
        row.visibility === ruleScope &&
        (ruleScope !== "TEAM" || (!!ruleTeam && row.teamId === ruleTeam)),
    );
  }
  const topicNames = new Map((topics ?? []).map(({ id, name }) => [id, name]));
  const excerpts = result?.spans.map(({ start, end }) =>
    result.text.slice(start, end),
  );
  return (
    <section
      aria-labelledby="matching-preview"
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2 id="matching-preview">{t.title}</h2>
      <p>{t.intro}</p>
      <label>
        زبان / Language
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
      {rulesStatus === "loading" && <p role="status">{t.loading}</p>}
      {rulesStatus === "ready" && rules.length === 0 && <p>{t.emptyRules}</p>}
      {(rulesStatus === "forbidden" || rulesStatus === "rulesError") && (
        <p role="alert">{t[rulesStatus]}</p>
      )}
      {
        <details>
          <summary>{t.topics}</summary>
          {!topics && !topicFeedback && <p role="status">{t.loading}</p>}
          <ul>
            {topics?.map((row) => (
              <li key={row.id}>
                {row.status === "ACTIVE" && (
                  <button
                    type="button"
                    aria-expanded={statisticsTopic === row.id}
                    onClick={() =>
                      setStatisticsTopic((current) =>
                        current === row.id ? undefined : row.id,
                      )
                    }
                  >
                    {language === "fa" ? "آمار موضوع" : "Topic statistics"}
                  </button>
                )}
                {row.status === "ACTIVE" && statisticsTopic === row.id && (
                  <TopicStatistics
                    key={topicsPath + row.id}
                    path={
                      topicsPath +
                      "/" +
                      encodeURIComponent(row.id) +
                      "/statistics"
                    }
                    language={language}
                  />
                )}
                {row.status === "ACTIVE" && statisticsTopic === row.id && (
                  <TopicFrequencyPanel
                    organizationId={organizationId}
                    topicId={row.id}
                    sources={sources ?? []}
                    rules={rules.filter(
                      (rule) => rule.active && rule.topicId === row.id,
                    )}
                    endpoint={
                      topicsPath +
                      "/" +
                      encodeURIComponent(row.id) +
                      "/frequency"
                    }
                    language={language}
                  />
                )}
                {row.status === "ACTIVE" && statisticsTopic === row.id && (
                  <TopicTrendPanel
                    organizationId={organizationId}
                    topicId={row.id}
                    sources={sources ?? []}
                    rules={rules.filter(
                      (rule) => rule.active && rule.topicId === row.id,
                    )}
                    endpoint={
                      topicsPath + "/" + encodeURIComponent(row.id) + "/trend"
                    }
                    language={language}
                  />
                )}
                <bdi>{row.name}</bdi> ·{" "}
                {row.visibility === "TEAM"
                  ? t.team
                  : row.visibility === "PERSONAL"
                    ? t.personal
                    : t.shared}
                {" · "}
                {row.status === "ARCHIVED"
                  ? t.topicArchived
                  : t.topicActive} · {row.priority}
                {row.description && <p dir="auto">{row.description}</p>}
                {(row.category || row.tags.length > 0) && (
                  <p dir="auto">
                    {[row.category, ...row.tags].filter(Boolean).join(" · ")}
                  </p>
                )}
                {row.canManage && (
                  <button
                    type="button"
                    disabled={topicPending}
                    onClick={() => {
                      setEditingTopic(row.id);
                      setTopicName(row.name);
                      setTopicFeedback(undefined);
                    }}
                  >
                    {t.topicEdit}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {topic?.canManage && (
            <TopicAudit
              key={topicsPath + topic.id}
              path={
                topicsPath + "/" + encodeURIComponent(topic.id) + "/history"
              }
              language={language}
            />
          )}
          <form key={topic?.id ?? "new-topic"} onSubmit={createTopic}>
            <label>
              {t.topicName}{" "}
              <input
                value={topicName}
                maxLength={100}
                required
                onChange={(event) => setTopicName(event.target.value)}
              />
            </label>
            {!topic && (
              <label>
                {t.topicVisibility}{" "}
                <select
                  value={topicScope}
                  onChange={(event) => setTopicScope(event.target.value)}
                >
                  <option value="PERSONAL">{t.personal}</option>
                  {managedTeams.length > 0 && (
                    <option value="TEAM">{t.team}</option>
                  )}
                  {canManage && (
                    <option value="ORGANIZATION">{t.shared}</option>
                  )}
                </select>
              </label>
            )}
            {!topic && topicScope === "TEAM" && (
              <label>
                {t.teamLabel}{" "}
                <select name="topicTeam" defaultValue="" required>
                  <option value="">{t.chooseTeam}</option>
                  {managedTeams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {t.topicDescription}{" "}
              <textarea
                name="description"
                defaultValue={topic?.description ?? ""}
              />
            </label>
            <label>
              {t.topicCategory}{" "}
              <input name="category" defaultValue={topic?.category ?? ""} />
            </label>
            <label>
              {t.topicPriority}{" "}
              <input
                name="priority"
                type="number"
                min={0}
                max={100}
                step={1}
                required
                defaultValue={topic?.priority ?? 50}
              />
            </label>
            <label>
              {t.topicTags}{" "}
              <input name="tags" defaultValue={topic?.tags.join(", ") ?? ""} />
            </label>
            {topic && (
              <label>
                {t.topicActive} / {t.topicArchived}{" "}
                <select name="status" defaultValue={topic.status}>
                  <option value="ACTIVE">{t.topicActive}</option>
                  <option value="ARCHIVED">{t.topicArchived}</option>
                </select>
              </label>
            )}
            <button disabled={topicPending || !topics || !topicName.trim()}>
              {topic ? t.topicSave : t.createTopic}
            </button>
            {topic && (
              <button
                type="button"
                onClick={() => {
                  setEditingTopic(undefined);
                  setTopicName("");
                }}
              >
                {t.topicCancel}
              </button>
            )}
          </form>
          {topicFeedback && (
            <p
              role={
                topicFeedback === "topicCreated" ||
                topicFeedback === "topicSaved"
                  ? "status"
                  : "alert"
              }
            >
              {t[topicFeedback]}
            </p>
          )}
        </details>
      }
      {rules.length > 0 && (
        <ul aria-label={t.rules}>
          {rules.map((rule) => (
            <li key={rule.id}>
              <button type="button" onClick={() => void loadHistory(rule.id)}>
                <bdi>{rule.name}</bdi> ·{" "}
                {rule.visibility === "TEAM"
                  ? t.team
                  : rule.visibility === "ORGANIZATION"
                    ? t.shared
                    : t.personal}{" "}
                · {t.version} {rule.currentVersion} ·{" "}
                {rule.active ? t.active : t.inactive}
              </button>
              {rule.topicId && topicNames.has(rule.topicId) && (
                <span>
                  {" "}
                  · {t.topic} <bdi>{topicNames.get(rule.topicId)}</bdi>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {history && (
        <div>
          <h3>
            {t.history} <bdi>{history.name}</bdi>
          </h3>
          {!history.editable && <p>{t.readOnly}</p>}
          <ul>
            {history.versions.map(({ version }) => (
              <li key={version}>
                {t.version} {version}
              </li>
            ))}
          </ul>
          {history.editable &&
            history.active &&
            history.sourceId &&
            (history.visibility === "ORGANIZATION" ||
              history.visibility === "TEAM") && (
              <HistoricalMatching
                organizationId={organizationId}
                key={history.id + ":" + history.currentVersion}
                base={base}
                rule={history}
                language={language}
              />
            )}
          <button type="button" onClick={() => setHistory(undefined)}>
            {t.close}
          </button>
        </div>
      )}
      <form onSubmit={submit}>
        <label>
          {t.name}{" "}
          <input
            name="name"
            key={history?.id ?? "new"}
            defaultValue={history?.name}
            maxLength={100}
          />
        </label>
        <label>
          {t.text} <textarea name="text" maxLength={20000} rows={4} />
        </label>
        <label>
          {t.terms} <input name="terms" required maxLength={4000} />
        </label>
        <label>
          {t.operator}{" "}
          <select name="operator">
            <option value="and">{t.and}</option>
            <option value="or">{t.or}</option>
          </select>
        </label>
        <label>
          {t.exclude} <input name="exclude" maxLength={4000} />
        </label>
        <label>
          <input name="exact" type="checkbox" /> {t.exact}
        </label>
        <button type="submit" value="preview" disabled={pending}>
          {t.preview}
        </button>
        {(canManage || managedTeams.length > 0) && (
          <label>
            {t.visibility}
            <select
              value={visibility}
              onChange={(event) => {
                const next = event.target.value;
                setVisibility(
                  next === "TEAM"
                    ? "TEAM"
                    : next === "ORGANIZATION"
                      ? "ORGANIZATION"
                      : "PERSONAL",
                );
                setTeamId("");
                setTopicId("");
                setSources(undefined);
                setSourceError(undefined);
                setSourceId("");
              }}
            >
              <option value="PERSONAL">{t.personal}</option>
              {canManage && <option value="ORGANIZATION">{t.shared}</option>}
              {managedTeams.length > 0 && (
                <option value="TEAM">{t.team}</option>
              )}
            </select>
          </label>
        )}
        {matchingTopics(visibility, teamId).length > 0 && (
          <label>
            {t.topic}
            <select
              value={
                matchingTopics(visibility, teamId).some(
                  ({ id }) => id === topicId,
                )
                  ? topicId
                  : ""
              }
              onChange={(event) => setTopicId(event.target.value)}
            >
              <option value="">{t.noTopic}</option>
              {matchingTopics(visibility, teamId).map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {history?.editable && (
          <label>
            {t.ruleTopicEdit}{" "}
            <select
              key={history.id + ":" + history.currentVersion}
              name="versionTopic"
              defaultValue=""
            >
              <option value="">{t.keepTopic}</option>
              <option value="clear">{t.noTopic}</option>
              {matchingTopics(history.visibility, history.teamId).map(
                ({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ),
              )}
            </select>
          </label>
        )}
        {publishingShared && visibility === "TEAM" && (
          <label>
            {t.teamLabel}
            <select
              value={teamId}
              onChange={(event) => {
                setTeamId(event.target.value);
                setTopicId("");
              }}
            >
              <option value="">{t.chooseTeam}</option>
              {managedTeams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {publishingShared && (
          <>
            <p>{t.scoped}</p>
            {sourceError && <p role="alert">{t[sourceError]}</p>}
            {!sourceError && !sources && <p role="status">{t.loading}</p>}
            {sources?.length === 0 && <p>{t.emptySource}</p>}
            {sources && sources.length > 0 && (
              <label>
                {t.source}
                <select
                  value={sourceId}
                  onChange={(event) => setSourceId(event.target.value)}
                >
                  <option value="">{t.choose}</option>
                  {sources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.identifier}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <button type="submit" value="save" disabled={pending || !readyToSave}>
          {t.save}
        </button>
        {history?.editable && (
          <>
            <label>
              <input
                name="active"
                key={history.id + ":" + history.currentVersion}
                type="checkbox"
                defaultChecked={history.active}
              />{" "}
              {t.activate}
            </label>
            <button type="submit" value="version" disabled={pending}>
              {t.newVersion}
            </button>
          </>
        )}
      </form>
      <p role="status">
        {message
          ? t[message]
          : result
            ? result.matched
              ? t.matched
              : t.notMatched
            : ""}
      </p>
      {excerpts && excerpts.length > 0 && (
        <ul aria-label={t.excerpts}>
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
