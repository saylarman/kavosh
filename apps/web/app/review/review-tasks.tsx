"use client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Task = {
  id: string;
  title: string;
  dueAt: string | null;
  completedAt: string | null;
  assigneeId: string | null;
  version: number;
  canComplete: boolean;
};

export function ReviewTasks({
  path,
  readOnly,
  canManage,
  reviewerId,
  onChange,
}: {
  path: string;
  readOnly: boolean;
  canManage: boolean;
  reviewerId: string | null;
  onChange: () => void;
}) {
  const [tasks, setTasks] = useState<Task[]>();
  const [editing, setEditing] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const items = await response.json();
        if (!controller.signal.aborted) setTasks(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setTasks(undefined);
          setError(true);
        }
      });
    return () => controller.abort();
  }, [path, refresh]);
  async function mutate(url: string, method: string, body?: object) {
    setPending(true);
    setError(false);
    try {
      const response = await fetch(url, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) throw new Error();
      setRefresh((n) => n + 1);
      onChange();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get("taskTitle") ?? "").trim();
    const dueAt = String(data.get("dueAt") ?? "");
    if (title) void mutate(path, "POST", { title, dueAt: dueAt || undefined });
  }
  return (
    <section aria-label="وظایف پرونده">
      {!readOnly && canManage && (
        <form onSubmit={create}>
          <label>
            عنوان وظیفه <input name="taskTitle" maxLength={180} required />
          </label>
          <label>
            تاریخ سررسید <input name="dueAt" type="date" />
          </label>
          <button disabled={pending}>افزودن وظیفه</button>
        </form>
      )}
      {error && <p role="alert">دریافت یا ثبت وظیفه ممکن نشد.</p>}
      {!tasks && !error && <p role="status">در حال بارگیری وظایف…</p>}
      {tasks?.length === 0 && <p>وظیفه‌ای ثبت نشده است.</p>}
      <ul>
        {tasks?.map((task) => (
          <li key={task.id}>
            <bdi>{task.title}</bdi>
            {canManage && !readOnly && !task.completedAt && (
              <button
                type="button"
                onClick={() =>
                  setEditing(editing === task.id ? undefined : task.id)
                }
              >
                ویرایش وظیفه
              </button>
            )}
            {editing === task.id &&
              canManage &&
              !readOnly &&
              !task.completedAt && (
                <form
                  key={task.version}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    void mutate(path + "/" + task.id, "PATCH", {
                      title: String(data.get("title") ?? "").trim(),
                      dueAt: data.get("dueAt") || undefined,
                      version: task.version,
                    });
                    setEditing(undefined);
                  }}
                >
                  <label>
                    عنوان جدید وظیفه{" "}
                    <input
                      name="title"
                      defaultValue={task.title}
                      required
                      maxLength={180}
                    />
                  </label>
                  <label>
                    سررسید جدید{" "}
                    <input
                      name="dueAt"
                      type="date"
                      defaultValue={task.dueAt?.slice(0, 10)}
                    />
                  </label>
                  <button disabled={pending}>ذخیرهٔ وظیفه</button>
                </form>
              )}
            {task.dueAt && (
              <span>
                {" "}
                ·{" "}
                {new Date(task.dueAt).toLocaleDateString("fa-IR", {
                  timeZone: "UTC",
                })}
              </span>
            )}
            {canManage && !readOnly && !task.completedAt && reviewerId && (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  void mutate(path + "/" + task.id + "/assignee", "PATCH", {
                    assigneeId: task.assigneeId ? null : reviewerId,
                    version: task.version,
                  })
                }
              >
                {task.assigneeId
                  ? "برداشتن تخصیص وظیفه"
                  : "تخصیص وظیفه به بازبین پرونده"}
              </button>
            )}
            {task.completedAt ? (
              <span> · انجام شد</span>
            ) : (
              !readOnly &&
              task.canComplete && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    void mutate(path + "/" + task.id + "/complete", "PATCH")
                  }
                >
                  انجام وظیفه
                </button>
              )
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
