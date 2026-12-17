"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { CaseResources } from "./case-resources";
import { CaseReport } from "./case-report";
import { ReviewTasks } from "./review-tasks";

const columns = [
  ["NEW", "جدید"],
  ["TRIAGED", "اولویت‌بندی‌شده"],
  ["IN_REVIEW", "در حال بررسی"],
  ["NEEDS_INFORMATION", "نیازمند اطلاعات"],
  ["COMPLETED", "تکمیل‌شده"],
  ["CLOSED", "بسته"],
  ["ARCHIVED", "بایگانی‌شده"],
] as const;
type Status = (typeof columns)[number][0];
const moves: Record<Status, Status[]> = {
  NEW: ["TRIAGED"],
  TRIAGED: ["IN_REVIEW"],
  IN_REVIEW: ["NEEDS_INFORMATION", "COMPLETED"],
  NEEDS_INFORMATION: ["IN_REVIEW"],
  COMPLETED: ["CLOSED"],
  CLOSED: ["IN_REVIEW", "ARCHIVED"],
  ARCHIVED: [],
};
type CaseRow = {
  id: string;
  title: string;
  observationId: string | null;
  status: Status;
  version: number;
  canManage: boolean;
  assigneeId: string | null;
  assignedTeamId: string | null;
};
const caseDragType = "application/x-kavosh-review-case";
const activityLabels: Record<string, string> = {
  "review.case_created": "ایجاد پرونده",
  "review.title_updated": "ویرایش عنوان",
  "review.position_updated": "تغییر ترتیب پرونده",
  "review.case_assignment_changed": "تغییر بازبین",
  "review.team_assignment_changed": "تغییر تیم",
  ...Object.fromEntries(
    columns.map(([status, label]) => [
      "review.status_" + status.toLowerCase(),
      "تغییر وضعیت به «" + label + "»",
    ]),
  ),
};

function CaseActivity({ path, refresh }: { path: string; refresh: number }) {
  const [rows, setRows] =
    useState<{ id: string; action: string; occurredAt: string }[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const events = await response.json();
        if (!controller.signal.aborted) {
          setRows(events);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [path, refresh]);
  if (error) return <p role="alert">دریافت تاریخچهٔ فعالیت ممکن نشد.</p>;
  if (!rows) return <p role="status">در حال بارگیری فعالیت‌ها…</p>;
  if (!rows.length) return <p>فعالیتی ثبت نشده است.</p>;
  return (
    <ol>
      {rows.map((event) => (
        <li key={event.id}>
          {activityLabels[event.action] ?? "تغییر پرونده"}{" "}
          <time dateTime={event.occurredAt}>
            {new Date(event.occurredAt).toLocaleString("fa-IR")}
          </time>
        </li>
      ))}
    </ol>
  );
}

export function ReviewBoard({
  organizationId,
  observationId,
}: {
  organizationId: string;
  observationId?: string;
}) {
  const path =
    "/api/v1/organizations/" +
    encodeURIComponent(organizationId) +
    "/review-cases";
  const [rows, setRows] = useState<CaseRow[]>();
  const [draggedCase, setDraggedCase] = useState<CaseRow>();
  const [titleEdit, setTitleEdit] = useState<{ id: string; version: number }>();
  const [activityCaseId, setActivityCaseId] = useState<string>();
  const [taskCaseId, setTaskCaseId] = useState<string>();
  const [resourceCaseId, setResourceCaseId] = useState<string>();
  const [decision, setDecision] = useState<{ id: string; target: Status }>();
  const [history, setHistory] = useState<{
    id: string;
    rows: { id: string; reason: string; toStatus: Status }[];
  }>();

  async function loadDecisions(id: string) {
    setError("");
    setHistory(undefined);
    try {
      const response = await fetch(path + "/" + id + "/decisions", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      setHistory({ id, rows: await response.json() });
    } catch {
      setError("دریافت تاریخچهٔ تصمیم‌ها ممکن نشد.");
    }
  }
  const [assignment, setAssignment] = useState<{
    id: string;
    members: { id: string; email: string }[];
  }>();

  async function loadAssignees(id: string) {
    setError("");
    setAssignment(undefined);
    try {
      const response = await fetch(path + "/" + id + "/assignees", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      setAssignment({ id, members: await response.json() });
    } catch {
      setError("دریافت بازبین‌های مجاز ممکن نشد.");
    }
  }
  const [summary, setSummary] = useState<{
    byStatus: Record<string, number>;
    total: number;
  }>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [scope, setScope] = useState("all");
  const [query, setQuery] = useState("");
  const [days, setDays] = useState("30");
  const [workload, setWorkload] = useState<{
    active: number;
    completed: number;
    overdue: number;
  }>();
  const [workloadError, setWorkloadError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path + "/workload?" + new URLSearchParams({ scope, days }), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const value = await response.json();
        if (!controller.signal.aborted) {
          setWorkload(value);
          setWorkloadError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setWorkload(undefined);
          setWorkloadError(true);
        }
      });
    return () => controller.abort();
  }, [path, scope, days, refresh]);
  useEffect(() => {
    const controller = new AbortController();
    const filters = new URLSearchParams({ scope });
    if (query) filters.set("q", query);
    void fetch(path + "?" + filters, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const items = await response.json();
        if (!controller.signal.aborted) setRows(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("دریافت پرونده‌ها ممکن نشد.");
      });
    void fetch(path + "/summary?" + filters, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const totals = await response.json();
        if (!controller.signal.aborted) setSummary(totals);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSummary(undefined);
      });
    return () => controller.abort();
  }, [path, query, refresh, scope]);

  async function mutate(url: string, method: "POST" | "PATCH", body: object) {
    setPending(true);
    setError("");
    try {
      const response = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok)
        throw new Error(response.status === 409 ? "conflict" : "");
      setRefresh((n) => n + 1);
      return true;
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message === "conflict"
          ? "تغییر ثبت نشد. پرونده از قبل وجود دارد یا وضعیت آن تغییر کرده است."
          : "ثبت تغییر ممکن نشد.",
      );
      setRefresh((n) => n + 1);
      return false;
    } finally {
      setPending(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title") ?? "").trim();
    if (title) void mutate(path, "POST", { title, observationId });
  }

  async function moveCase(row: CaseRow, target: Status) {
    if (pending || !row.canManage || !moves[row.status].includes(target))
      return;
    if (
      target === "COMPLETED" ||
      target === "CLOSED" ||
      (row.status === "CLOSED" && target === "IN_REVIEW")
    ) {
      setDecision({ id: row.id, target });
      return;
    }
    const optimistic = { ...row, status: target, version: row.version + 1 };
    setRows((current) =>
      current?.map((item) => (item === row ? optimistic : item)),
    );
    const persisted = await mutate(path + "/" + row.id + "/status", "PATCH", {
      status: target,
      version: row.version,
    });
    if (!persisted) {
      setRows((current) =>
        current?.map((item) => (item === optimistic ? row : item)),
      );
    }
  }

  function canReorder(row: CaseRow, anchor: CaseRow) {
    return (
      row.id !== anchor.id &&
      row.canManage &&
      anchor.canManage &&
      row.status === anchor.status
    );
  }

  async function reorderCase(row: CaseRow, anchor: CaseRow) {
    if (pending || !canReorder(row, anchor)) return;
    const optimisticRow = { ...row, version: row.version + 1 };
    const optimisticAnchor = { ...anchor, version: anchor.version + 1 };
    setRows((current) =>
      current?.map((item) =>
        item === row
          ? optimisticAnchor
          : item === anchor
            ? optimisticRow
            : item,
      ),
    );
    const persisted = await mutate(path + "/" + row.id + "/position", "PATCH", {
      anchorId: anchor.id,
      version: row.version,
      anchorVersion: anchor.version,
    });
    if (!persisted) {
      setRows((current) =>
        current?.map((item) =>
          item === optimisticAnchor
            ? row
            : item === optimisticRow
              ? anchor
              : item,
        ),
      );
    }
  }

  function startCaseDrag(event: DragEvent, row: CaseRow) {
    if (pending || !row.canManage) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(caseDragType, row.id);
    setDraggedCase(row);
  }

  function canDrop(event: DragEvent, target: Status) {
    return (
      !pending &&
      !!draggedCase &&
      moves[draggedCase.status].includes(target) &&
      event.dataTransfer.types.includes(caseDragType)
    );
  }

  const neighbors = new Map<string, { before?: CaseRow; after?: CaseRow }>();
  const lastOwned = new Map<Status, CaseRow>();
  for (const row of rows ?? []) {
    if (!row.canManage) continue;
    const before = lastOwned.get(row.status);
    if (before) neighbors.get(before.id)!.after = row;
    neighbors.set(row.id, { before });
    lastOwned.set(row.status, row);
  }

  function moveNeighbor(row: CaseRow, direction: "before" | "after") {
    const anchor = neighbors.get(row.id)?.[direction];
    if (anchor) void reorderCase(row, anchor);
  }

  return (
    <main>
      <h1>تابلوی بازبینی من</h1>
      <section aria-label="کارهای قابل دسترسی">
        <h2>وضعیت وظایف</h2>
        <label>
          بازهٔ ایجاد وظیفه{" "}
          <select
            value={days}
            onChange={(event) => {
              setWorkload(undefined);
              setDays(event.target.value);
            }}
          >
            <option value="7">۷ روز</option>
            <option value="30">۳۰ روز</option>
            <option value="90">۹۰ روز</option>
          </select>
        </label>
        {workload && (
          <Link
            href={
              "/reports/" +
              encodeURIComponent(organizationId) +
              "?" +
              new URLSearchParams({ scope, days }) +
              "#report-config"
            }
          >
            گزارش وظایف همین محدوده و بازه
          </Link>
        )}
        {workloadError && <p role="alert">دریافت وضعیت وظایف ممکن نشد.</p>}
        {workload && (
          <dl>
            <dt>باز</dt>
            <dd>{workload.active.toLocaleString("fa-IR")}</dd>
            <dt>انجام‌شده</dt>
            <dd>{workload.completed.toLocaleString("fa-IR")}</dd>
            <dt>سررسید گذشته</dt>
            <dd>{workload.overdue.toLocaleString("fa-IR")}</dd>
          </dl>
        )}
      </section>
      <label>
        محدودهٔ بازبینی{" "}
        <select
          value={scope}
          onChange={(event) => {
            setRows(undefined);
            setSummary(undefined);
            setScope(event.target.value);
          }}
        >
          <option value="all">همهٔ پرونده‌های مجاز</option>
          <option value="mine">پرونده‌های شخصی و تخصیص‌یافته</option>
          <option value="team">پرونده‌های تیمی</option>
        </select>
      </label>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const value = String(
            new FormData(event.currentTarget).get("query") ?? "",
          ).trim();
          if (query !== value) {
            setRows(undefined);
            setSummary(undefined);
            setError("");
            setQuery(value);
          }
        }}
      >
        <label>
          جست‌وجو در عنوان پرونده
          <input type="search" name="query" maxLength={180} dir="auto" />
        </label>
        <button>جست‌وجو</button>
      </form>
      {summary && (
        <p>پرونده‌های قابل دسترسی: {summary.total.toLocaleString("fa-IR")}</p>
      )}
      <form onSubmit={create}>
        <label>
          عنوان پرونده <input name="title" maxLength={180} required />
        </label>
        <button disabled={pending}>
          ایجاد پرونده{observationId ? " برای مشاهده" : ""}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {!rows && !error && <p role="status">در حال بارگیری پرونده‌ها…</p>}
      {rows?.length === 0 && query && <p role="status">پرونده‌ای یافت نشد.</p>}
      {rows && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns:
              "repeat(auto-fit, minmax(min(100%, 14rem), 1fr))",
            gap: "1rem",
          }}
        >
          {columns.map(([status, label]) => (
            <section
              key={status}
              aria-label={label}
              onDragOver={(event) => {
                if (!canDrop(event, status)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                if (!draggedCase || !canDrop(event, status)) return;
                event.preventDefault();
                if (event.dataTransfer.getData(caseDragType) === draggedCase.id)
                  void moveCase(draggedCase, status);
                setDraggedCase(undefined);
              }}
              style={
                draggedCase && moves[draggedCase.status].includes(status)
                  ? { outline: "2px dashed currentColor", outlineOffset: 4 }
                  : undefined
              }
            >
              <h2>
                {label}
                {summary
                  ? " · " +
                    (summary.byStatus[status] ?? 0).toLocaleString("fa-IR")
                  : ""}
              </h2>
              <ul>
                {rows
                  .filter((row) => row.status === status)
                  .map((row) => (
                    <li
                      key={row.id}
                      id={"case-" + row.id}
                      onDragOver={(event) => {
                        if (
                          pending ||
                          !draggedCase ||
                          !canReorder(draggedCase, row) ||
                          !event.dataTransfer.types.includes(caseDragType)
                        )
                          return;
                        event.preventDefault();
                        event.stopPropagation();
                        event.dataTransfer.dropEffect = "move";
                      }}
                      onDrop={(event) => {
                        if (
                          pending ||
                          !draggedCase ||
                          !canReorder(draggedCase, row) ||
                          event.dataTransfer.getData(caseDragType) !==
                            draggedCase.id
                        )
                          return;
                        event.preventDefault();
                        event.stopPropagation();
                        void reorderCase(draggedCase, row);
                        setDraggedCase(undefined);
                      }}
                    >
                      <p dir="auto">{row.title}</p>
                      {row.canManage &&
                        (moves[row.status].length > 0 ||
                          neighbors.get(row.id)?.before ||
                          neighbors.get(row.id)?.after) && (
                          <span
                            aria-hidden="true"
                            title="دستگیرهٔ جابه‌جایی پرونده"
                            draggable={!pending}
                            onDragStart={(event) => startCaseDrag(event, row)}
                            onDragEnd={() => setDraggedCase(undefined)}
                            style={{ cursor: pending ? "default" : "grab" }}
                          >
                            ⠿
                          </span>
                        )}
                      {neighbors.get(row.id)?.before && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => moveNeighbor(row, "before")}
                        >
                          انتقال به بالا
                        </button>
                      )}
                      {neighbors.get(row.id)?.after && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => moveNeighbor(row, "after")}
                        >
                          انتقال به پایین
                        </button>
                      )}
                      {row.canManage && (
                        <>
                          <button
                            type="button"
                            aria-expanded={activityCaseId === row.id}
                            onClick={() =>
                              setActivityCaseId(
                                activityCaseId === row.id ? undefined : row.id,
                              )
                            }
                          >
                            تاریخچهٔ فعالیت
                          </button>
                          {activityCaseId === row.id && (
                            <CaseActivity
                              path={path + "/" + row.id + "/activity"}
                              refresh={refresh}
                            />
                          )}
                        </>
                      )}
                      {row.canManage &&
                        !["CLOSED", "ARCHIVED"].includes(row.status) &&
                        (titleEdit?.id === row.id ? (
                          <form
                            onSubmit={async (event) => {
                              event.preventDefault();
                              const title = new FormData(
                                event.currentTarget,
                              ).get("title");
                              if (
                                await mutate(
                                  path + "/" + row.id + "/title",
                                  "PATCH",
                                  {
                                    title,
                                    version: titleEdit.version,
                                  },
                                )
                              )
                                setTitleEdit(undefined);
                            }}
                          >
                            <label>
                              عنوان جدید پرونده
                              <input
                                name="title"
                                defaultValue={row.title}
                                required
                                maxLength={180}
                                dir="auto"
                              />
                            </label>
                            <button disabled={pending}>ذخیرهٔ عنوان</button>
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => setTitleEdit(undefined)}
                            >
                              انصراف
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() =>
                              setTitleEdit({
                                id: row.id,
                                version: row.version,
                              })
                            }
                          >
                            ویرایش عنوان
                          </button>
                        ))}
                      {row.canManage && row.status !== "ARCHIVED" && (
                        <button
                          type="button"
                          onClick={() => void loadAssignees(row.id)}
                        >
                          تخصیص بازبین
                        </button>
                      )}
                      {row.canManage && assignment?.id === row.id && (
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            const assigneeId =
                              new FormData(event.currentTarget).get(
                                "assignee",
                              ) || null;
                            void mutate(
                              path + "/" + row.id + "/assignee",
                              "PATCH",
                              { assigneeId, version: row.version },
                            );
                            setAssignment(undefined);
                          }}
                        >
                          <label>
                            بازبین{" "}
                            <select
                              name="assignee"
                              defaultValue={row.assigneeId ?? ""}
                            >
                              <option value="">بدون تخصیص</option>
                              {assignment.members.map((member) => (
                                <option key={member.id} value={member.id}>
                                  {member.email}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button disabled={pending}>ثبت تخصیص</button>
                        </form>
                      )}
                      <button
                        type="button"

                        aria-expanded={taskCaseId === row.id}
                        onClick={() =>
                          setTaskCaseId(
                            taskCaseId === row.id ? undefined : row.id,
                          )
                        }
                      >
                        وظایف
                      </button>
                      {row.canManage && (
                        <CaseReport
                          key={row.id + "-" + row.version}
                          path={path + "/" + row.id}
                          organizationId={organizationId}
                          statuses={Object.fromEntries(columns)}
                          actions={activityLabels}
                        />
                      )}
                      {taskCaseId === row.id && (
                        <ReviewTasks
                          path={path + "/" + row.id + "/tasks"}
                          canManage={row.canManage}
                          reviewerId={row.assigneeId}
                          onChange={() => setRefresh((n) => n + 1)}
                          readOnly={["CLOSED", "ARCHIVED"].includes(row.status)}
                        />
                      )}
                      <button
                        type="button"
                        aria-expanded={resourceCaseId === row.id}
                        onClick={() =>
                          setResourceCaseId(
                            resourceCaseId === row.id ? undefined : row.id,
                          )
                        }
                      >
                        تیم و شواهد
                      </button>
                      {resourceCaseId === row.id && (
                        <CaseResources
                          path={path + "/" + row.id}
                          organizationId={organizationId}
                          version={row.version}
                          teamId={row.assignedTeamId}
                          canManage={row.canManage}
                          writable={
                            !["ARCHIVED", "CLOSED"].includes(row.status)
                          }
                          onChange={() => setRefresh((n) => n + 1)}
                        />
                      )}
                      {row.observationId && (
                        <a
                          href={
                            "/intelligence/" +
                            organizationId +
                            "/observations/" +
                            row.observationId
                          }
                        >
                          مشاهدهٔ مرتبط
                        </a>
                      )}
                      <div>
                        {row.canManage &&
                          moves[status].map((target) => (
                            <button
                              key={target}
                              type="button"
                              disabled={pending}
                              onClick={() => void moveCase(row, target)}
                            >
                              {columns.find(([key]) => key === target)?.[1]}
                            </button>
                          ))}
                      </div>
                      {decision?.id === row.id && row.canManage && (
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            const reason = new FormData(
                              event.currentTarget,
                            ).get("reason");
                            void mutate(
                              path + "/" + row.id + "/status",
                              "PATCH",
                              {
                                status: decision.target,
                                version: row.version,
                                reason,
                              },
                            );
                            setDecision(undefined);
                            setHistory(undefined);
                          }}
                        >
                          <label>
                            دلیل تصمیم{" "}
                            <textarea name="reason" maxLength={1000} required />
                          </label>
                          <button disabled={pending}>ثبت تصمیم</button>
                          <button
                            type="button"
                            onClick={() => setDecision(undefined)}
                          >
                            انصراف
                          </button>
                        </form>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          history?.id === row.id
                            ? setHistory(undefined)
                            : void loadDecisions(row.id)
                        }
                      >
                        تاریخچهٔ تصمیم‌ها
                      </button>
                      {history?.id === row.id &&
                        (history.rows.length ? (
                          <ul>
                            {history.rows.map((item) => (
                              <li key={item.id}>
                                <span>
                                  {
                                    columns.find(
                                      ([key]) => key === item.toStatus,
                                    )?.[1]
                                  }
                                </span>{" "}
                                · <bdi>{item.reason}</bdi>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p>تصمیمی ثبت نشده است.</p>
                        ))}
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
