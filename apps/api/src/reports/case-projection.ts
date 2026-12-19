import { createHash } from "node:crypto";
import type { caseProjection } from "../review/cases";
type Detail = Awaited<ReturnType<typeof caseProjection>>;
export function caseDigest(detail: Detail) {
  return createHash("sha256").update(JSON.stringify(detail)).digest("hex");
}
export function caseRows(d: Detail, locale: "fa" | "en") {
  const l = (fa: string, en: string) => (locale === "fa" ? fa : en);
  const rows = [
    [l("عنوان پرونده", "Case title"), d.title],
    [l("شناسه", "ID"), d.id],
    [l("وضعیت", "Status"), d.status],
    [l("نسخه", "Version"), String(d.version)],
    [l("ایجاد", "Created"), d.createdAt.toISOString()],
    [l("تیم", "Team"), d.assignedTeam?.name ?? "—"],
    [l("بازبین", "Reviewer"), d.reviewer ?? "—"],
    [
      l("دامنه", "Coverage"),
      l("حداکثر ۱۰۰ مورد اخیر هر بخش", "Up to 100 latest entries per section"),
    ],
  ];
  function reference(o: NonNullable<Detail["observation"]>) {
    const { source, publishedAt } = o.version.content;
    return [
      source.provider,
      source.identifier,
      o.id,
      l("مشاهده", "Observed"),
      o.observedAt.toISOString(),
      l("انتشار", "Published"),
      publishedAt?.toISOString() ?? "—",
    ].join(" · ");
  }
  if (d.observation)
    rows.push([
      l("مشاهدهٔ اصلی", "Primary observation"),
      reference(d.observation),
    ]);
  for (const e of d.evidence)
    rows.push([
      l("شاهد", "Evidence"),
      reference(e.observation) + " · " + e.createdAt.toISOString(),
    ]);
  for (const t of d.tasks)
    rows.push([
      l("وظیفه", "Task"),
      [
        t.title,
        l("سررسید", "Due"),
        t.dueAt?.toISOString() ?? "—",
        l("انجام", "Completed"),
        t.completedAt?.toISOString() ?? "—",
      ].join(" · "),
    ]);
  for (const x of d.decisions)
    rows.push([
      l("تصمیم", "Decision"),
      [x.toStatus, x.createdAt.toISOString(), x.reason].join(" · "),
    ]);
  for (const a of d.activity)
    rows.push([
      l("فعالیت", "Activity"),
      a.action + " · " + a.occurredAt.toISOString(),
    ]);
  return rows;
}
