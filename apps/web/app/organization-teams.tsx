"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Team = { id: string; name: string };

export function OrganizationTeams({
  organizationId,
}: {
  organizationId: string;
}) {
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const endpoint = "/api/v1/organizations/" + organizationId + "/teams";

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error();
        setTeams((await response.json()) as Team[]);
      } catch {
        if (!controller.signal.aborted) setMessage("دریافت تیم‌ها ممکن نشد.");
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint]);

  async function save(event: FormEvent<HTMLFormElement>, teamId?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get("name");
    setPending(true);
    setMessage("");
    try {
      const response = await fetch(
        teamId ? endpoint + "/" + teamId : endpoint,
        {
          method: teamId ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name }),
        },
      );
      if (response.status === 409) {
        setMessage("نام تیم تکراری است یا تغییر همزمان رخ داده است.");
        return;
      }
      if (!response.ok) throw new Error();
      const team = (await response.json()) as Team;
      setTeams((current) =>
        [...(current ?? []).filter(({ id }) => id !== team.id), team].sort(
          (a, b) => a.name.localeCompare(b.name, "fa"),
        ),
      );
      if (!teamId) form.reset();
      setMessage(teamId ? "نام تیم به‌روزرسانی شد." : "تیم ایجاد شد.");
    } catch {
      setMessage("ذخیره تیم ممکن نشد. دسترسی و اتصال را بررسی کنید.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="team-management">
      <h2 id="team-management">مدیریت تیم‌ها</h2>
      <p role="status">{message || (teams === null ? "در حال دریافت…" : "")}</p>
      {teams && (
        <>
          {teams.length ? (
            <ul>
              {teams.map((team) => (
                <li key={team.id}>
                  <span>{team.name}</span>
                  <form onSubmit={(event) => void save(event, team.id)}>
                    <label>
                      ویرایش نام تیم{" "}
                      <input
                        key={team.name}
                        name="name"
                        defaultValue={team.name}
                        maxLength={100}
                        required
                      />
                    </label>
                    <button type="submit" disabled={pending}>
                      ذخیره نام تیم
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p>تیمی ثبت نشده است.</p>
          )}
          <form onSubmit={(event) => void save(event)}>
            <label>
              نام تیم <input name="name" required maxLength={100} />
            </label>
            <button type="submit" disabled={pending}>
              ایجاد تیم
            </button>
          </form>
        </>
      )}
    </section>
  );
}
