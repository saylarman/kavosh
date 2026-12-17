"use client";
import Link from "next/link";
import { archiveLink } from "./archive-link";
import { SourceCollection } from "./source-collection";
import { SourceProfile } from "./source-profile";
import { SourceRecommendations } from "./source-recommendations";
import type { FormEvent } from "react";
import { useEffect, useState } from "react";
import styles from "./source-details.module.css";

const sourceTabs = [
  ["overview", "نمای کلی"],
  ["timeline", "تاریخچهٔ مشاهده‌ها"],
  ["collection", "جمع‌آوری"],
  ["recommendations", "پیشنهادها"],
] as const;

type Detail = {
  identifier: string;
  provider?: string;
  canonicalUrl: string;
  state: string;
  accessState: string;
  accessCheckedAt: string | null;
  visibility: string;
  teamId: string | null;
  canManage: boolean;
  connection: { label: string; state: string };
  history: {
    id: string;
    observedAt: string;
    views: string | null;
    engagement: string | null;
    version: {
      text: string;
      content: { publishedAt: string | null; originalUrl: string | null };
    };
  }[];
};
const time = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const number = new Intl.NumberFormat("fa-IR");
const state: Record<string, string> = {
  ACTIVE: "فعال",
  ARCHIVED: "بایگانی‌شده",
  SUSPENDED: "تعلیق‌شده",
  AUTHORIZED: "دسترسی تأییدشده",
  ACCESS_DENIED: "دسترسی ردشده",
  UNVERIFIED: "دسترسی بررسی‌نشده",
  CONNECTED: "متصل",
  DISCONNECTED: "قطع‌شده",
  PERSONAL: "شخصی",
  TEAM: "تیمی",
  ORGANIZATION: "سازمانی",
};

export function SourceDetails({
  organizationId,
  sourceId,
}: {
  organizationId: string;
  sourceId: string;
}) {
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState("");
  const [visibility, setVisibility] = useState("");
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<(typeof sourceTabs)[number][0]>("overview");
  const endpoint =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/sources/" +
    encodeURIComponent(sourceId);

  async function editPolicy() {
    if (!detail) return;
    setPending(true);
    setNotice("");
    try {
      const response = await fetch("/api/v1/sessions/scopes", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const scopes = (await response.json()) as {
        organization: { id: string };
        teams: { team: { id: string; name: string } }[];
      }[];
      setTeams(
        scopes
          .find((item) => item.organization.id === organizationId)
          ?.teams.map(({ team }) => team) ?? [],
      );
      setVisibility(detail.visibility);
    } catch {
      setNotice("دریافت تیم‌های مجاز ممکن نشد.");
    } finally {
      setPending(false);
    }
  }
  async function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !window.confirm("دامنهٔ دسترسی این منبع تغییر کند؟")) return;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setNotice("");
    try {
      const response = await fetch(endpoint + "/visibility", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          visibility,
          ...(visibility === "TEAM" ? { teamId: values.get("team") } : {}),
        }),
      });
      if (!response.ok) throw new Error();
      const changed = (await response.json()) as {
        visibility: string;
        teamId: string | null;
      };
      setDetail({ ...detail, ...changed });
      setVisibility("");
      setNotice("دامنهٔ دسترسی تغییر کرد.");
    } catch {
      setNotice("تغییر دامنهٔ دسترسی ممکن نشد.");
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          "/api/v1/organizations/" +
            encodeURIComponent(organizationId) +
            "/sources/" +
            encodeURIComponent(sourceId),
          { signal: controller.signal, cache: "no-store" },
        );
        if (response.status === 401 || response.status === 403) {
          setError("برای مشاهدهٔ این منبع دسترسی ندارید.");
          return;
        }
        if (!response.ok) throw new Error();
        setDetail(await response.json());
      } catch {
        if (!controller.signal.aborted)
          setError("دریافت جزئیات منبع ممکن نشد.");
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, sourceId]);
  return (
    <main className={styles.workspace}>
      <header className={styles.header}>
        <Link href="/review">بازگشت به فضای بررسی</Link>
        <h1>جزئیات منبع پایش</h1>
        {!error && detail && (
          <div className={styles.identity}>
            {detail.provider && (
              <span className={styles.tag}>
                {detail.provider === "TELEGRAM"
                  ? "تلگرام"
                  : detail.provider === "INSTAGRAM"
                    ? "اینستاگرام"
                    : detail.provider}
              </span>
            )}
            <a
              className={styles.identifier}
              href={detail.canonicalUrl}
              target="_blank"
              rel="noreferrer"
            >
              <bdi>{detail.identifier}</bdi>
            </a>
          </div>
        )}
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : !detail ? (
        <p role="status">در حال دریافت…</p>
      ) : (
        <>
          <div
            className={styles.tabs}
            role="tablist"
            aria-label="بخش‌های نمایهٔ منبع"
            dir="rtl"
          >
            {sourceTabs.map(([key, label], index) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={"source-tab-" + key}
                aria-controls={"source-panel-" + key}
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                onClick={() => setTab(key)}
                onKeyDown={(event) => {
                  let next: number;
                  switch (event.key) {
                    case "ArrowLeft":
                      next = (index + 1) % sourceTabs.length;
                      break;
                    case "ArrowRight":
                      next =
                        (index + sourceTabs.length - 1) % sourceTabs.length;
                      break;
                    case "Home":
                      next = 0;
                      break;
                    case "End":
                      next = sourceTabs.length - 1;
                      break;
                    default:
                      return;
                  }
                  event.preventDefault();
                  const target = sourceTabs[next][0];
                  setTab(target);
                  document.getElementById("source-tab-" + target)?.focus();
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <section
            className={styles.panel}
            role="tabpanel"
            id="source-panel-overview"
            aria-labelledby="source-tab-overview"
            hidden={tab !== "overview"}
            tabIndex={0}
          >
            <dl className={styles.metadata}>
              <div>
                <dt>وضعیت</dt>
                <dd>{state[detail.state]}</dd>
              </div>
              <div>
                <dt>دامنه</dt>
                <dd>{state[detail.visibility]}</dd>
              </div>
              <div>
                <dt>اتصال</dt>
                <dd>
                  <bdi>{detail.connection.label}</bdi> ·{" "}
                  {state[detail.connection.state]}
                </dd>
              </div>
              <div>
                <dt>دسترسی</dt>
                <dd>{state[detail.accessState]}</dd>
              </div>
              <div>
                <dt>آخرین بررسی · UTC</dt>
                <dd>
                  {detail.accessCheckedAt
                    ? time.format(new Date(detail.accessCheckedAt))
                    : "ثبت نشده"}
                </dd>
              </div>
            </dl>
            {detail.canManage && !visibility && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void editPolicy()}
              >
                تغییر دامنهٔ دسترسی
              </button>
            )}
            {detail.canManage && visibility && (
              <form onSubmit={savePolicy}>
                <label>
                  دامنهٔ جدید{" "}
                  <select
                    value={visibility}
                    onChange={(event) => setVisibility(event.target.value)}
                  >
                    {["PERSONAL", "TEAM", "ORGANIZATION"].map((item) => (
                      <option key={item} value={item}>
                        {state[item]}
                      </option>
                    ))}
                  </select>
                </label>
                {visibility === "TEAM" && (
                  <label>
                    تیم منبع{" "}
                    <select
                      name="team"
                      required
                      defaultValue={detail.teamId ?? ""}
                    >
                      <option value="" disabled>
                        تیم را انتخاب کنید
                      </option>
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button type="submit" disabled={pending}>
                  ذخیرهٔ دامنهٔ دسترسی
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setVisibility("")}
                >
                  انصراف
                </button>
              </form>
            )}
            <p role="status">{notice}</p>
            <SourceProfile
              key={endpoint}
              endpoint={endpoint}
              organizationId={organizationId}
              sourceId={sourceId}
            />
          </section>
          <section
            className={styles.panel}
            role="tabpanel"
            id="source-panel-collection"
            aria-labelledby="source-tab-collection"
            hidden={tab !== "collection"}
            tabIndex={0}
          >
            <SourceCollection endpoint={endpoint + "/collection"} />
          </section>
          <section
            className={styles.panel}
            role="tabpanel"
            id="source-panel-recommendations"
            aria-labelledby="source-tab-recommendations"
            hidden={tab !== "recommendations"}
            tabIndex={0}
          >
            <SourceRecommendations
              active={tab === "recommendations"}
              endpoint={endpoint}
              organizationId={organizationId}
              sourceId={sourceId}
            />
          </section>
          <section
            className={styles.panel}
            role="tabpanel"
            id="source-panel-timeline"
            aria-labelledby="source-tab-timeline"
            hidden={tab !== "timeline"}
            tabIndex={0}
          >
            <h2>تاریخچهٔ مشاهده‌ها</h2>
            {detail.history.length === 0 ? (
              <p>مشاهدهٔ قابل نمایش وجود ندارد.</p>
            ) : (
              <ol className={styles.timeline}>
                {detail.history.map((item) => (
                  <li key={item.id}>
                    <time dateTime={item.observedAt}>
                      {time.format(new Date(item.observedAt))} UTC
                    </time>
                    <p dir="auto">{item.version.text}</p>
                    <Link
                      href={archiveLink(organizationId, "fa", {
                        source: sourceId,
                        observation: item.id,
                      })}
                    >
                      مشاهدهٔ شواهد در بایگانی
                    </Link>
                    <p>
                      بازدید:{" "}
                      {item.views === null
                        ? "ناموجود"
                        : number.format(BigInt(item.views))}{" "}
                      · تعامل:{" "}
                      {item.engagement === null
                        ? "ناموجود"
                        : number.format(BigInt(item.engagement))}
                    </p>
                    {item.version.content.originalUrl && (
                      <a
                        href={item.version.content.originalUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        پیوند پیام
                      </a>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </main>
  );
}
