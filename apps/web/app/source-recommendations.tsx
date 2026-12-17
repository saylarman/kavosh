"use client";

import Link from "next/link";
import { useState } from "react";
import { archiveLink } from "./archive-link";
import { SourceProposals } from "./source-proposals";

type Decision = "ACCEPTED" | "DISMISSED";

type Suggestions = {
  truncated: boolean;
  suggestions: {
    source: { id: string; identifier: string };
    sharedRuleCount: number;
    evidence: { observationId: string; rule: string }[];
    feedback: Decision | null;
  }[];
};

type TermSuggestion = {
  id: string;
  value: string;
  kind: "KEYWORD" | "HASHTAG";
  distinctPosts: number;
  evidenceObservationIds: string[];
  expired: boolean;
  decision: "USEFUL" | "DISMISSED" | null;
  revision: number;
  applied: boolean;
};

type TermTarget = { id: string; name: string; version: number };
type TargetKind = "rule" | "topic";

type TermSuggestions = {
  truncated?: boolean;
  suggestions: TermSuggestion[];
};

type TermEvent = {
  revision: number;
  decision: TermSuggestion["decision"];
  createdAt: string;
};

const copy = {
  fa: {
    title: "منابع پیشنهادی",
    load: "یافتن منابع مرتبط",
    busy: "در حال بررسی منابع مجاز…",
    empty: "در ۳۰ روز گذشته منبع مجاز دیگری با قواعد مشترک پیدا نشد.",
    message: "دریافت منابع پیشنهادی ممکن نشد.",
    forbidden: "دسترسی به این منبع مجاز نیست.",
    basis:
      "پیشنهادها بر اساس تطبیق محتوای مجاز با قواعد فعال شما در ۳۰ روز گذشته‌اند.",
    truncated: "نتایج بر اساس نمونه‌ای محدود از تازه‌ترین تطبیق‌هاست.",
    shared: "قواعد مشترک",
    accept: "مفید بود",
    dismiss: "رد پیشنهاد",
    undo: "پاک کردن بازخورد",
    showDismissed: "نمایش پیشنهادهای ردشده",
    accepted: "مفید",
    dismissed: "ردشده",
    allHidden: "همهٔ پیشنهادهای موجود رد شده‌اند.",
    feedbackFailed: "ثبت بازخورد ممکن نشد. دوباره تلاش کنید.",
    terms: "عبارت‌ها و هشتگ‌های پیشنهادی",
    loadTerms: "یافتن عبارت‌های مرتبط",
    termHistory: "تاریخچهٔ پیشنهادها",
    reviewHistory: "تاریخچهٔ بازخورد",
    reviewCleared: "بازخورد پاک شد",
    apply: "الزام این عبارت در قاعده",
    applyRule: "قاعدهٔ شخصی فعال",
    applySubmit: "ثبت نسخهٔ جدید قاعده",
    applyBasis: "این عبارت به شرط‌های لازم قاعده افزوده می‌شود.",
    addToTopic: "افزودن عبارت به موضوع",
    applyTopic: "موضوع شخصی فعال",
    createTopicRule: "ساخت قاعدهٔ شخصی برای موضوع",
    topicRuleBasis:
      "برای این عبارت، قاعدهٔ شخصی تازه‌ای در موضوع انتخاب‌شده ساخته می‌شود. قاعده می‌تواند محتوای مجاز شما را در منابع مختلف تطبیق دهد.",
    newRuleName: "نام قاعدهٔ جدید",
    noTopics: "موضوع شخصی فعالی برای انتخاب وجود ندارد.",
    applied: "در قاعده اعمال شد",
    noRules: "قاعدهٔ شخصی فعال و مجازی یافت نشد.",
    applyFailed: "قاعده به‌روز نشد. پیشنهاد و قاعده را دوباره بررسی کنید.",
    expired: "منقضی‌شده",
    termsBasis:
      "عبارت‌ها در دست‌کم دو مطلب متفاوت از این منبع که با قواعد فعال شما منطبق‌اند، تکرار شده‌اند.",
    termsEmpty: "عبارت تکرارشونده‌ای در نمونهٔ مجاز پیدا نشد.",
    termLimited:
      "پیشنهادها از نمونه‌ای محدود از مطالب و متن آن‌ها استخراج شده‌اند.",
    keyword: "عبارت",
    hashtag: "هشتگ",
    distinctPosts: "تعداد مطالب متفاوت",
    evidence: "مشاهدهٔ شاهد",
    archive: "نمایش مشاهده در بایگانی",
  },
  en: {
    title: "Suggested sources",
    load: "Find related sources",
    busy: "Checking authorized sources…",
    empty:
      "No other authorized source matched shared rules in the last 30 days.",
    message: "Suggestions could not be loaded.",
    forbidden: "You do not have access to this source.",
    basis:
      "Suggestions use authorized content matched by your active rules in the last 30 days.",
    truncated: "Results use a limited sample of the most recent matches.",
    shared: "Shared rules",
    accept: "Mark as useful",
    dismiss: "Dismiss suggestion",
    undo: "Clear feedback",
    showDismissed: "Show dismissed suggestions",
    accepted: "Useful",
    dismissed: "Dismissed",
    allHidden: "All current suggestions are dismissed.",
    feedbackFailed: "Feedback could not be saved. Try again.",
    terms: "Suggested keywords and hashtags",
    loadTerms: "Find related terms",
    termHistory: "Recommendation history",
    reviewHistory: "Feedback history",
    reviewCleared: "Feedback cleared",
    apply: "Require this term in a rule",
    applyRule: "Active personal rule",
    applySubmit: "Save new rule version",
    applyBasis:
      "This term will become a required condition in the selected rule.",
    addToTopic: "Add this term to a topic",
    applyTopic: "Active personal topic",
    createTopicRule: "Create personal topic rule",
    topicRuleBasis:
      "This creates a personal rule in the selected topic. The rule can match content you can access across sources.",
    newRuleName: "New rule name",
    noTopics: "No active personal topics are available.",
    applied: "Applied to a rule",
    noRules: "No active personal rules are available.",
    applyFailed:
      "The rule could not be updated. Check the recommendation and rule again.",
    expired: "Expired",
    termsBasis:
      "Each term appears in at least two distinct posts from this source that matched your active rules.",
    termsEmpty: "No recurring terms were found in the authorized sample.",
    termLimited: "Suggestions use a limited sample of posts and their text.",
    keyword: "Keyword",
    hashtag: "Hashtag",
    distinctPosts: "Distinct posts",
    evidence: "Supporting observation",
    archive: "Open observation in archive",
  },
};

export function SourceRecommendations({
  active,
  endpoint,
  organizationId,
  sourceId,
}: {
  active: boolean;
  endpoint: string;
  organizationId: string;
  sourceId: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [status, setStatus] = useState<"busy" | "forbidden" | "message">();
  const [result, setResult] = useState<Suggestions>();
  const [includeDismissed, setIncludeDismissed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedbackError, setFeedbackError] = useState(false);
  const words = copy[language];
  const visible =
    result?.suggestions.filter(
      ({ feedback }) => includeDismissed || feedback !== "DISMISSED",
    ) ?? [];
  async function save(sourceId: string, decision: Decision | "CLEAR") {
    setSaving(true);
    setFeedbackError(false);
    try {
      const response = await fetch(
        endpoint + "/recommendations/" + sourceId + "/feedback",
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ decision }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 404
      ) {
        await load();
        return;
      }
      if (!response.ok) throw new Error();
      const saved: { decision: Decision | null } = await response.json();
      setResult(
        (current) =>
          current && {
            ...current,
            suggestions: current.suggestions.map((row) =>
              row.source.id === sourceId
                ? { ...row, feedback: saved.decision }
                : row,
            ),
          },
      );
    } catch {
      setFeedbackError(true);
    } finally {
      setSaving(false);
    }
  }
  const [terms, setTerms] = useState<TermSuggestions>();
  const [target, setTarget] = useState<{
    termId: string;
    kind: TargetKind;
    options: TermTarget[];
  }>();
  const [targetId, setTargetId] = useState("");
  const [ruleName, setRuleName] = useState("");
  const [applyError, setApplyError] = useState(false);
  const [termEvents, setTermEvents] = useState<{
    id: string;
    events?: TermEvent[];
  }>();
  const [termsStatus, setTermsStatus] = useState<
    "busy" | "forbidden" | "message"
  >();

  async function loadTerms(history = false) {
    setTerms(undefined);
    setTarget(undefined);
    setApplyError(false);
    setTermEvents(undefined);
    setTermsStatus("busy");
    try {
      const response = await fetch(
        endpoint + "/recommendations/terms" + (history ? "/history" : ""),
        {
          method: history ? "GET" : "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 404
      ) {
        setTermsStatus("forbidden");
        return;
      }
      if (!response.ok) throw new Error();
      const result: TermSuggestions = await response.json();
      setTerms(result);
      setTermsStatus(undefined);
    } catch {
      setTermsStatus("message");
    }
  }

  async function pickTarget(termId: string, kind: TargetKind) {
    setTarget(undefined);
    setTargetId("");
    setRuleName("");
    setApplyError(false);
    setSaving(true);
    try {
      const response = await fetch(
        endpoint +
          "/recommendations/terms/" +
          (kind === "topic" ? "topics" : "rules"),
        {
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        },
      );
      if ([401, 403, 404].includes(response.status)) {
        await loadTerms(true);
        return;
      }
      if (!response.ok) throw new Error();
      const rows: (TermTarget & { currentVersion?: number })[] =
        await response.json();
      const options = rows.map(({ id, name, version, currentVersion }) => ({
        id,
        name,
        version: currentVersion ?? version,
      }));
      setTarget({ termId, kind, options });
    } catch {
      setApplyError(true);
    } finally {
      setSaving(false);
    }
  }

  async function applyTerm(term: TermSuggestion) {
    const option = target?.options.find(({ id }) => id === targetId);
    if (!target || !option) return;
    const topic = target.kind === "topic";
    setSaving(true);
    setApplyError(false);
    try {
      const response = await fetch(
        endpoint +
          "/recommendations/terms/" +
          term.id +
          (topic ? "/accept-topic" : "/accept"),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...(topic
              ? {
                  topicId: option.id,
                  topicVersion: option.version,
                  ruleName: ruleName.trim(),
                }
              : { ruleId: option.id, ruleVersion: option.version }),
            revision: term.revision,
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if ([401, 403, 404, 409].includes(response.status)) {
        await loadTerms(true);
        if (response.status === 409) setApplyError(true);
        return;
      }
      if (!response.ok) throw new Error();
      await loadTerms(true);
    } catch {
      setApplyError(true);
    } finally {
      setSaving(false);
    }
  }

  async function loadTermEvents(id: string) {
    setTermEvents(undefined);
    setSaving(true);
    setFeedbackError(false);
    try {
      const response = await fetch(
        endpoint + "/recommendations/terms/" + id + "/events",
        {
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        },
      );
      if ([401, 403, 404].includes(response.status)) {
        await loadTerms(true);
        return;
      }
      if (!response.ok) throw new Error();
      const { events }: { events: TermEvent[] } = await response.json();
      setTermEvents({ id, events });
    } catch {
      setFeedbackError(true);
    } finally {
      setSaving(false);
    }
  }

  async function saveTerm(
    term: TermSuggestion,
    decision: "USEFUL" | "DISMISSED" | "CLEAR",
  ) {
    setSaving(true);
    setTermEvents(undefined);
    setFeedbackError(false);
    try {
      const response = await fetch(
        endpoint + "/recommendations/terms/" + term.id + "/feedback",
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ decision, revision: term.revision }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if ([401, 403, 404, 409].includes(response.status)) {
        await loadTerms(true);
        if (response.status === 409) setFeedbackError(true);
        return;
      }
      if (!response.ok) throw new Error();
      const saved: TermSuggestion = await response.json();
      setTerms(
        (current) =>
          current && {
            ...current,
            suggestions: current.suggestions.map((row) =>
              row.id === saved.id ? saved : row,
            ),
          },
      );
    } catch {
      setFeedbackError(true);
    } finally {
      setSaving(false);
    }
  }

  async function load() {
    setResult(undefined);
    setStatus("busy");
    setFeedbackError(false);
    try {
      const response = await fetch(endpoint + "/recommendations", {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 401 || response.status === 403) {
        setStatus("forbidden");
        return;
      }
      if (!response.ok) throw new Error();
      setResult(await response.json());
      setStatus(undefined);
    } catch {
      setStatus("message");
    }
  }
  return (
    <section
      aria-label={words.title}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2>{words.title}</h2>
      <select
        aria-label="زبان پیشنهادها / Suggestions language"
        value={language}
        onChange={(event) =>
          setLanguage(event.target.value === "en" ? "en" : "fa")
        }
      >
        <option value="fa">فارسی</option>
        <option value="en">English</option>
      </select>
      {active && (
        <SourceProposals
          key={endpoint}
          endpoint={endpoint + "/proposals"}
          organizationId={organizationId}
          sourceId={sourceId}
          language={language}
        />
      )}
      <p>{words.basis}</p>
      <button
        type="button"
        disabled={status === "busy" || saving}
        onClick={() => void load()}
      >
        {words.load}
      </button>
      {status && (
        <p role={status === "busy" ? "status" : "alert"}>{words[status]}</p>
      )}
      {result?.truncated && <p>{words.truncated}</p>}
      {result && result.suggestions.length === 0 && <p>{words.empty}</p>}
      {result?.suggestions.some(({ feedback }) => feedback === "DISMISSED") && (
        <label>
          <input
            type="checkbox"
            checked={includeDismissed}
            onChange={(event) => setIncludeDismissed(event.target.checked)}
          />{" "}
          {words.showDismissed}
        </label>
      )}
      {feedbackError && <p role="alert">{words.feedbackFailed}</p>}
      {!!result?.suggestions.length && !visible.length && (
        <p role="status">{words.allHidden}</p>
      )}
      {!!visible.length && (
        <ol>
          {visible.map(({ source, sharedRuleCount, evidence, feedback }) => (
            <li key={source.id}>
              <Link
                dir="auto"
                href={"/sources/" + organizationId + "/" + source.id}
              >
                {source.identifier}
              </Link>
              <p>
                {words.shared} {sharedRuleCount.toLocaleString(language)}
              </p>
              <ul>
                {evidence.map(({ observationId, rule }) => (
                  <li key={rule}>
                    <Link
                      dir="auto"
                      href={
                        "/intelligence/" +
                        organizationId +
                        "/observations/" +
                        observationId
                      }
                    >
                      {rule}
                    </Link>
                    {" · "}
                    <Link
                      href={archiveLink(organizationId, language, {
                        observation: observationId,
                        source: source.id,
                      })}
                    >
                      {words.archive}
                    </Link>
                  </li>
                ))}
              </ul>
              {feedback && (
                <p role="status">
                  {feedback === "ACCEPTED" ? words.accepted : words.dismissed}
                </p>
              )}
              {feedback !== "ACCEPTED" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(source.id, "ACCEPTED")}
                >
                  {words.accept}
                </button>
              )}
              {feedback !== "DISMISSED" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(source.id, "DISMISSED")}
                >
                  {words.dismiss}
                </button>
              )}
              {feedback && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(source.id, "CLEAR")}
                >
                  {words.undo}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <section aria-label={words.terms}>
        <h3>{words.terms}</h3>
        <p>{words.termsBasis}</p>
        <button
          type="button"
          disabled={termsStatus === "busy" || saving}
          onClick={() => void loadTerms()}
        >
          {words.loadTerms}
        </button>
        <button
          type="button"
          disabled={termsStatus === "busy" || saving}
          onClick={() => void loadTerms(true)}
        >
          {words.termHistory}
        </button>
        {termsStatus && (
          <p role={termsStatus === "busy" ? "status" : "alert"}>
            {words[termsStatus]}
          </p>
        )}
        {terms?.truncated && <p>{words.termLimited}</p>}
        {applyError && <p role="alert">{words.applyFailed}</p>}
        {terms?.suggestions.length === 0 && <p>{words.termsEmpty}</p>}
        {terms && terms.suggestions.length > 0 && (
          <ol>
            {terms.suggestions.map((term) => (
              <li key={term.id}>
                <p>
                  <bdi>{term.value}</bdi> ·{" "}
                  {term.kind === "HASHTAG" ? words.hashtag : words.keyword} ·{" "}
                  {words.distinctPosts}{" "}
                  {term.distinctPosts.toLocaleString(language)}
                </p>
                <ul>
                  {term.evidenceObservationIds.map((id, index) => (
                    <li key={id}>
                      <Link
                        href={
                          "/intelligence/" +
                          organizationId +
                          "/observations/" +
                          id
                        }
                      >
                        {words.evidence} {(index + 1).toLocaleString(language)}
                      </Link>
                      {" · "}
                      <Link
                        href={archiveLink(organizationId, language, {
                          observation: id,
                          source: sourceId,
                        })}
                      >
                        {words.archive}
                      </Link>
                    </li>
                  ))}
                </ul>
                {term.expired && <p>{words.expired}</p>}
                {term.applied && <p role="status">{words.applied}</p>}
                {term.decision && (
                  <p role="status">
                    {term.decision === "USEFUL"
                      ? words.accepted
                      : words.dismissed}
                  </p>
                )}
                {term.revision > Number(term.applied) && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void loadTermEvents(term.id)}
                  >
                    {words.reviewHistory}
                  </button>
                )}
                {termEvents?.id === term.id && (
                  <ol aria-label={words.reviewHistory}>
                    {termEvents.events?.map(
                      ({ revision, decision, createdAt }) => (
                        <li key={revision}>
                          <time dateTime={createdAt}>
                            {new Date(createdAt).toLocaleString(
                              language === "fa" ? "fa-IR" : "en",
                              { dateStyle: "medium", timeStyle: "short" },
                            )}
                          </time>
                          {" · "}
                          {decision === "USEFUL"
                            ? words.accepted
                            : decision === "DISMISSED"
                              ? words.dismissed
                              : words.reviewCleared}
                        </li>
                      ),
                    )}
                  </ol>
                )}
                {!term.expired && !term.applied && (
                  <div>
                    {term.decision !== "DISMISSED" && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void pickTarget(term.id, "rule")}
                      >
                        {words.apply}
                      </button>
                    )}
                    {term.decision !== "DISMISSED" && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void pickTarget(term.id, "topic")}
                      >
                        {words.addToTopic}
                      </button>
                    )}
                    {term.decision !== "USEFUL" && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void saveTerm(term, "USEFUL")}
                      >
                        {words.accept}
                      </button>
                    )}
                    {term.decision !== "DISMISSED" && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void saveTerm(term, "DISMISSED")}
                      >
                        {words.dismiss}
                      </button>
                    )}
                    {term.decision && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void saveTerm(term, "CLEAR")}
                      >
                        {words.undo}
                      </button>
                    )}
                  </div>
                )}
                {target?.termId === term.id &&
                  !term.applied &&
                  !term.expired &&
                  term.decision !== "DISMISSED" &&
                  (target.options.length ? (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void applyTerm(term);
                      }}
                    >
                      <p>
                        {target.kind === "topic"
                          ? words.topicRuleBasis
                          : words.applyBasis}
                      </p>
                      <label>
                        {target.kind === "topic"
                          ? words.applyTopic
                          : words.applyRule}
                        <select
                          required
                          disabled={saving}
                          value={targetId}
                          onChange={(event) => setTargetId(event.target.value)}
                        >
                          <option value="">
                            {target.kind === "topic"
                              ? words.applyTopic
                              : words.applyRule}
                          </option>
                          {target.options.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {target.kind === "topic" && (
                        <label>
                          {words.newRuleName}
                          <input
                            maxLength={100}
                            required
                            disabled={saving}
                            value={ruleName}
                            onChange={(event) =>
                              setRuleName(event.target.value)
                            }
                          />
                        </label>
                      )}
                      <button
                        type="submit"
                        disabled={
                          !targetId ||
                          saving ||
                          (target.kind === "topic" && !ruleName.trim())
                        }
                      >
                        {target.kind === "topic"
                          ? words.createTopicRule
                          : words.applySubmit}
                      </button>
                    </form>
                  ) : (
                    <p role="status">
                      {target.kind === "topic" ? words.noTopics : words.noRules}
                    </p>
                  ))}
              </li>
            ))}
          </ol>
        )}
      </section>
    </section>
  );
}
