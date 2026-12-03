"use client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { CaseResources } from "./case-resources";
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
    void fetch(path + "?scope=" + scope, {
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
    void fetch(path + "/summary?scope=" + scope, {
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
  }, [path, refresh, scope]);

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
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message === "conflict"
          ? "تغییر ثبت نشد. پرونده از قبل وجود دارد یا وضعیت آن تغییر کرده است."
          : "ثبت تغییر ممکن نشد.",
      );
      setRefresh((n) => n + 1);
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
            <section key={status} aria-label={label}>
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
                    <li key={row.id} id={"case-" + row.id}>
                      <p dir="auto">{row.title}</p>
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
                              onClick={() => {
                                if (
                                  target === "COMPLETED" ||
                                  target === "CLOSED" ||
                                  (status === "CLOSED" &&
                                    target === "IN_REVIEW")
                                ) {
                                  setDecision({ id: row.id, target });
                                } else {
                                  void mutate(
                                    path + "/" + row.id + "/status",
                                    "PATCH",
                                    { status: target, version: row.version },
                                  );
                                }
                              }}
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
