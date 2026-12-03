"use client";
import { useEffect, useState } from "react";
import { EvidenceFiles } from "./evidence-files";
import type { FormEvent } from "react";

export function CaseResources({
  path,
  organizationId,
  version,
  teamId,
  canManage,
  writable,
  onChange,
}: {
  path: string;
  organizationId: string;
  version: number;
  teamId: string | null;
  canManage: boolean;
  writable: boolean;
  onChange: () => void;
}) {
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [history, setHistory] = useState<{ id: string; reason: string }[]>([]);
  const [evidence, setEvidence] =
    useState<{ id: string; observationId: string }[]>();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function read<T>(suffix: string, receive: (value: T) => void) {
      try {
        const response = await fetch(path + suffix, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const value = await response.json();
        if (!controller.signal.aborted) receive(value);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void read("/evidence", setEvidence);
    if (canManage) {
      void read("/teams", setTeams);
      void read("/team-history", setHistory);
    }
    return () => controller.abort();
  }, [path, canManage, revision]);

  async function change(
    event: FormEvent<HTMLFormElement>,
    assignment: boolean,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setPending(true);
    setError(false);
    try {
      const response = await fetch(
        path + (assignment ? "/team" : "/evidence"),
        {
          method: assignment ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            assignment
              ? {
                  teamId: values.get("team") || null,
                  reason: values.get("reason"),
                  version,
                }
              : { observationId: values.get("observationId") },
          ),
        },
      );
      if (!response.ok) throw new Error();
      form.reset();
    } catch {
      setError(true);
    } finally {
      setPending(false);
      setRevision((value) => value + 1);
      if (assignment) onChange();
    }
  }

  return (
    <section aria-label="تیم و شواهد پرونده">
      {error && <p role="alert">دریافت یا ثبت تغییر ممکن نشد.</p>}
      {canManage && writable && (
        <form onSubmit={(event) => void change(event, true)} key={version}>
          <label>
            تیم پرونده{" "}
            <select key={teams.length} name="team" defaultValue={teamId ?? ""}>
              <option value="">بدون تیم</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            دلیل تخصیص <input name="reason" maxLength={1000} required />
          </label>
          <button disabled={pending}>ثبت تیم پرونده</button>
        </form>
      )}
      {history.length > 0 && (
        <>
          <h3>تاریخچهٔ تخصیص تیم</h3>
          <ul>
            {history.map((item) => (
              <li key={item.id} dir="auto">
                {item.reason}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>شواهد مشاهده</h3>
      {canManage && writable && (
        <form onSubmit={(event) => void change(event, false)}>
          <label>
            شناسهٔ مشاهده{" "}
            <input name="observationId" maxLength={36} required dir="ltr" />
          </label>
          <button disabled={pending}>افزودن مشاهده</button>
        </form>
      )}
      {!evidence && !error && <p role="status">در حال دریافت شواهد…</p>}
      {evidence?.length === 0 && <p>شاهد قابل نمایش وجود ندارد.</p>}
      {evidence && (
        <ul>
          {evidence.map((entry) => (
            <li key={entry.id}>
              <a
                href={
                  "/intelligence/" +
                  organizationId +
                  "/observations/" +
                  entry.observationId
                }
              >
                <bdi>{entry.observationId}</bdi>
              </a>
            </li>
          ))}
        </ul>
      )}
      <EvidenceFiles path={path + "/files"} writable={canManage && writable} />
    </section>
  );
}
