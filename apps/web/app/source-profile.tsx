"use client";

import Link from "next/link";
import { archiveLink } from "./archive-link";
import { useEffect, useRef, useState } from "react";
import { ProviderCapabilities, type Capability } from "./provider-capabilities";
import { EvidenceFiles, type FileRecord } from "./review/evidence-files";
import styles from "./source-details.module.css";

type Snapshot = {
  id: string;
  observedAt: string;
  title: string;
  description: string | null;
  memberCount: number | null;
  followerCount?: number | null;
};
type Profile = {
  provider?: string;
  currentImage?: { state: string; file: FileRecord | null } | null;
  capabilities: Capability[];
  metadataHistory: Snapshot[];
  metadataNext: string | null;
  relatedCases: { id: string; title: string }[];
};
const copy = {
  fa: {
    profile: "نمایه و تاریخچهٔ منبع",
    archive: "مشاهدهٔ بایگانی این منبع",
    reload: "به‌روزرسانی نمایه",
    forbidden: "دسترسی به نمایهٔ این منبع مجاز نیست.",
    failed: "دریافت نمایه ممکن نشد.",
    loading: "در حال دریافت نمایه…",
    latest: "آخرین فرادادهٔ ثبت‌شده",
    previous: "نسخهٔ پیشین",
    history: "تاریخچهٔ فراداده",
    older: "فراداده‌های قدیمی‌تر",
    historyFailed: "دریافت تاریخچهٔ قدیمی‌تر ممکن نشد.",
    cases: "پرونده‌های مرتبط مجاز",
    noCases: "پروندهٔ مرتبطی در دسترس نیست.",
    empty: "فراداده‌ای ثبت نشده است.",
    unavailable: "ناموجود",
    title: "عنوان",
    description: "توضیحات",
    members: "تعداد اعضا",
    followers: "تعداد دنبال‌کنندگان",
    compare: "مقایسه با نسخهٔ پیشین",
    imagePending: "در انتظار دریافت تصویر فعلی.",
    imageFailed: "دریافت تصویر فعلی ممکن نشد.",
  },
  en: {
    profile: "Source profile and history",
    archive: "Open source archive",
    reload: "Refresh profile",
    forbidden: "You do not have access to this source profile.",
    failed: "The profile could not be loaded.",
    loading: "Loading profile…",
    latest: "Latest recorded metadata",
    previous: "Previous snapshot",
    history: "Metadata history",
    older: "Older metadata",
    historyFailed: "Older metadata could not be loaded.",
    cases: "Authorized related cases",
    noCases: "No related cases are available.",
    empty: "No metadata has been recorded.",
    unavailable: "Unavailable",
    title: "Title",
    description: "Description",
    members: "Member count",
    followers: "Follower count",
    compare: "Compare with previous snapshot",
    imagePending: "The current image is awaiting collection.",
    imageFailed: "The current image could not be collected.",
  },
};

export function SourceProfile({
  endpoint,
  organizationId,
  sourceId,
}: {
  endpoint: string;
  organizationId: string;
  sourceId: string;
}) {
  const [language, setLanguage] = useState<"fa" | "en">("fa");
  const [version, setVersion] = useState(0);
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState<"forbidden" | "failed">();
  const [historyStatus, setHistoryStatus] = useState<"loading" | "failed">();
  const paging = useRef<AbortController | null>(null);
  const labels = copy[language];
  useEffect(() => {
    const request = new AbortController();
    void fetch(endpoint + "/profile", {
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
    })
      .then(async (reply) => {
        if (!reply.ok) {
          if (!request.signal.aborted)
            setError(
              reply.status === 401 || reply.status === 403
                ? "forbidden"
                : "failed",
            );
          return;
        }
        const data: Profile = await reply.json();
        if (!request.signal.aborted) setProfile(data);
      })
      .catch(() => {
        if (!request.signal.aborted) setError("failed");
      });
    return () => {
      request.abort();
      paging.current?.abort();
    };
  }, [endpoint, version]);
  function refresh() {
    paging.current?.abort();
    setHistoryStatus(undefined);
    setError(undefined);
    setProfile(undefined);
    setVersion((value) => value + 1);
  }
  async function loadOlder() {
    const cursor = profile?.metadataNext;
    if (!cursor || historyStatus === "loading") return;
    const request = new AbortController();
    paging.current = request;
    setHistoryStatus("loading");
    try {
      const reply = await fetch(
        endpoint +
          "/profile/metadata?" +
          new URLSearchParams({ after: cursor }),
        {
          cache: "no-store",
          signal: AbortSignal.any([
            request.signal,
            AbortSignal.timeout(15_000),
          ]),
        },
      );
      if (request.signal.aborted) return;
      if (reply.status === 401 || reply.status === 403) {
        setProfile(undefined);
        setError("forbidden");
        setHistoryStatus(undefined);
        return;
      }
      if (!reply.ok) throw new Error();
      const { items, next }: { items: Snapshot[]; next: string | null } =
        await reply.json();
      if (request.signal.aborted) return;
      setProfile((current) =>
        current?.metadataNext === cursor
          ? {
              ...current,
              metadataHistory: [...current.metadataHistory, ...items],
              metadataNext: next,
            }
          : current,
      );
      setHistoryStatus(undefined);
    } catch {
      if (!request.signal.aborted) setHistoryStatus("failed");
    } finally {
      if (paging.current === request) paging.current = null;
    }
  }
  const date = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  function fields(row: Snapshot) {
    const instagram = profile?.provider === "INSTAGRAM";
    const count = instagram ? row.followerCount : row.memberCount;
    return (
      <dl className={styles.metadata}>
        <div>
          <dt>{labels.title}</dt>
          <dd dir="auto">{row.title}</dd>
        </div>
        <div>
          <dt>{labels.description}</dt>
          <dd dir="auto">{row.description ?? labels.unavailable}</dd>
        </div>
        <div>
          <dt>{instagram ? labels.followers : labels.members}</dt>
          <dd>{count?.toLocaleString(language) ?? labels.unavailable}</dd>
        </div>
      </dl>
    );
  }
  const [latest, previous] = profile?.metadataHistory ?? [];
  return (
    <section
      aria-label={labels.profile}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <h2>{labels.profile}</h2>
      <select
        aria-label="زبان نمایه / Profile language"
        value={language}
        onChange={(event) =>
          setLanguage(event.target.value === "en" ? "en" : "fa")
        }
      >
        <option value="fa">فارسی</option>
        <option value="en">English</option>
      </select>
      <button type="button" onClick={refresh}>
        {labels.reload}
      </button>
      {error && <p role="alert">{labels[error]}</p>}
      {!profile && !error && <p role="status">{labels.loading}</p>}
      {profile && (
        <>
          <p>
            <Link
              href={archiveLink(organizationId, language, { source: sourceId })}
            >
              {labels.archive}
            </Link>
          </p>
          <ProviderCapabilities
            capabilities={profile.capabilities ?? []}
            language={language}
          />
          {(profile.provider === "TELEGRAM" ||
            profile.provider === "INSTAGRAM") && (
            <>
              {profile.currentImage && !profile.currentImage.file && (
                <p role="status">
                  {profile.currentImage.state === "FAILED"
                    ? labels.imageFailed
                    : labels.imagePending}
                </p>
              )}
              <EvidenceFiles
                path={endpoint + "/profile/files"}
                galleryPath={endpoint + "/profile/images"}
                currentFile={profile.currentImage?.file ?? undefined}
                writable={false}
                language={language}
              />
            </>
          )}
          <h3>{labels.latest}</h3>
          {latest ? fields(latest) : <p>{labels.empty}</p>}
          {previous && (
            <details>
              <summary>{labels.compare}</summary>
              <h4>{labels.previous}</h4>
              {fields(previous)}
            </details>
          )}
          {profile.metadataHistory.length > 0 && (
            <details>
              <summary>{labels.history}</summary>
              <ol>
                {profile.metadataHistory.map((row) => (
                  <li key={row.id}>
                    <time dateTime={row.observedAt}>
                      {date.format(new Date(row.observedAt))} UTC
                    </time>
                    {fields(row)}
                  </li>
                ))}
              </ol>
              {historyStatus === "failed" && (
                <p role="alert">{labels.historyFailed}</p>
              )}
              {profile.metadataNext && (
                <button
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={historyStatus === "loading"}
                >
                  {historyStatus === "loading" ? labels.loading : labels.older}
                </button>
              )}
            </details>
          )}
          <h3>{labels.cases}</h3>
          {profile.relatedCases.length ? (
            <ul>
              {profile.relatedCases.map((row) => (
                <li key={row.id}>
                  <Link href={"/review/" + organizationId + "#case-" + row.id}>
                    {row.title}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>{labels.noCases}</p>
          )}
        </>
      )}
    </section>
  );
}
