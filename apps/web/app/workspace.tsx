"use client";

import Link from "next/link";
import { OrganizationTeams } from "./organization-teams";
import { useEffect, useState } from "react";

type Role = { name: string; permissions: { permissionKey: string }[] };
type Team = { team: { id: string; name: string }; role: Role };
type Scope = {
  organization: { id: string; name: string };
  role: Role;
  teams: Team[];
};
type View =
  | { status: "loading" | "signedOut" | "error" }
  | { status: "ready"; scopes: Scope[] };

function canManage(role: Role) {
  return role.permissions.some(
    ({ permissionKey }) => permissionKey === "workspace.manage",
  );
}

export function Workspace({ management }: { management: boolean }) {
  const title = management ? "فضای مدیریت" : "فضای بررسی";
  const [view, setView] = useState<View>({ status: "loading" });
  const [organizationId, setOrganizationId] = useState("");
  const [teamId, setTeamId] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/v1/sessions/scopes", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (response.status === 401) {
          setView({ status: "signedOut" });
          return;
        }
        if (!response.ok) throw new Error("Scope lookup failed");
        const scopes: Scope[] = await response.json();
        setView({ status: "ready", scopes });
      } catch {
        if (!controller.signal.aborted) setView({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  const available =
    view.status === "ready"
      ? view.scopes.filter(
          (scope) =>
            !management ||
            canManage(scope.role) ||
            scope.teams.some(({ role }) => canManage(role)),
        )
      : [];
  const selected =
    available.find(({ organization }) => organization.id === organizationId) ??
    available[0];
  const teams =
    selected?.teams.filter(
      ({ role }) => !management || canManage(selected.role) || canManage(role),
    ) ?? [];
  const selectedTeam =
    teams.find(({ team }) => team.id === teamId) ??
    (management && selected && !canManage(selected.role)
      ? teams[0]
      : undefined);

  return (
    <main>
      <Link href="/">کاوش</Link>
      <h1>{title}</h1>
      {view.status === "loading" && (
        <p role="status">در حال دریافت دسترسی‌ها…</p>
      )}
      {view.status === "signedOut" && (
        <Link href="/sessions">برای ادامه وارد شوید</Link>
      )}
      {view.status === "error" && (
        <p role="alert">دریافت دسترسی‌ها ممکن نشد.</p>
      )}
      {view.status === "ready" && !selected && (
        <p>
          {management
            ? "مجوز دسترسی به فضای مدیریت را ندارید."
            : "عضویت سازمانی فعالی ندارید."}
        </p>
      )}
      {selected && (
        <>
          <label>
            سازمان
            <select
              value={selected.organization.id}
              onChange={(event) => {
                setOrganizationId(event.target.value);
                setTeamId("");
              }}
            >
              {available.map(({ organization }) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            تیم
            <select
              value={selectedTeam?.team.id ?? ""}
              onChange={(event) => setTeamId(event.target.value)}
            >
              {(!management || canManage(selected.role)) && (
                <option value="">دامنه سازمان</option>
              )}
              {teams.map(({ team }) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
          <dl>
            <dt>نقش در دامنه انتخاب‌شده</dt>
            <dd>{selectedTeam?.role.name ?? selected.role.name}</dd>
            <dt>تیم‌های در دسترس</dt>
            <dd>{new Intl.NumberFormat("fa-IR").format(teams.length)}</dd>
          </dl>
          {management && canManage(selected.role) && !selectedTeam && (
            <OrganizationTeams
              key={selected.organization.id}
              organizationId={selected.organization.id}
            />
          )}
        </>
      )}
    </main>
  );
}
