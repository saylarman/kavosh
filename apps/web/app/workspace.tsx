"use client";

import Link from "next/link";
import { ObservationMatches } from "./observation-matches";
import { ContentArchive } from "./content-archive";
import { MatchingPreview } from "./matching-preview";
import { MonitoringJobs } from "./monitoring-jobs";
import { MonitoringRegistry } from "./monitoring-registry";
import { OrganizationAdministration } from "./organization-administration";
import { OrganizationTeams } from "./organization-teams";
import { useEffect, useState } from "react";
import { WorkspaceLinks, WorkspaceSection } from "./workspace-sections";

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

function canManageMembers(role: Role) {
  return role.permissions.some(
    ({ permissionKey }) => permissionKey === "membership.manage",
  );
}

export function Workspace({
  management,
  initialOrganizationId = "",
  initialArchiveQuery = "",
  initialArchiveFilters = "",
  initialArchiveLanguage = "fa",
}: {
  management: boolean;
  initialOrganizationId?: string;
  initialArchiveQuery?: string;
  initialArchiveFilters?: string;
  initialArchiveLanguage?: "fa" | "en";
}) {
  const title = management ? "فضای مدیریت" : "فضای بررسی";
  const [view, setView] = useState<View>({ status: "loading" });
  const [organizationId, setOrganizationId] = useState(initialOrganizationId);
  const [teamId, setTeamId] = useState("");

  const [revision, setRevision] = useState(0);
  const [allowCreate, setAllowCreate] = useState(false);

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
        if (management) {
          const permission = await fetch(
            "/api/v1/organizations/creation-access",
            { signal: controller.signal, cache: "no-store" },
          );
          if (permission.ok)
            setAllowCreate((await permission.json()).allowed === true);
        }
      } catch {
        if (!controller.signal.aborted) setView({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [management, revision]);

  const available =
    view.status === "ready"
      ? view.scopes.filter(
          (scope) =>
            !management ||
            canManage(scope.role) ||
            canManageMembers(scope.role) ||
            scope.teams.some(({ role }) => canManage(role)),
        )
      : [];
  const selectedScope = available.find(
    ({ organization }) => organization.id === organizationId,
  );
  const unavailableArchiveScope =
    view.status === "ready" && Boolean(initialArchiveFilters) && !selectedScope;
  const selected =
    selectedScope ?? (unavailableArchiveScope ? undefined : available[0]);
  const teams =
    selected?.teams.filter(
      ({ role }) => !management || canManage(selected.role) || canManage(role),
    ) ?? [];
  const selectedTeam =
    teams.find(({ team }) => team.id === teamId) ??
    (management &&
    selected &&
    !canManage(selected.role) &&
    !canManageMembers(selected.role)
      ? teams[0]
      : undefined);

  const showAdministration =
    management &&
    view.status === "ready" &&
    (allowCreate ||
      Boolean(
        selected &&
        !selectedTeam &&
        (canManage(selected.role) || canManageMembers(selected.role)),
      ));
  const showTeams = Boolean(
    management && selected && canManage(selected.role) && !selectedTeam,
  );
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
      {management && view.status === "ready" && allowCreate && (
        <p>
          <Link href="/operations">داشبورد عملیات سامانه</Link>
        </p>
      )}
      {unavailableArchiveScope && (
        <p
          role="alert"
          lang={initialArchiveLanguage}
          dir={initialArchiveLanguage === "fa" ? "rtl" : "ltr"}
        >
          {initialArchiveLanguage === "fa"
            ? "دسترسی به بایگانی این دامنه ممکن نیست."
            : "This archive scope is unavailable."}{" "}
          <Link href="/review">
            {initialArchiveLanguage === "fa"
              ? "فضای بررسی"
              : "Review workspace"}
          </Link>
        </p>
      )}
      {view.status === "ready" &&
        !selected &&
        !allowCreate &&
        !unavailableArchiveScope && (
          <p>
            {management
              ? "مجوز دسترسی به فضای مدیریت را ندارید."
              : "عضویت سازمانی فعالی ندارید."}
          </p>
        )}
      {(selected || showAdministration) && (
        <WorkspaceLinks
          label="بخش‌های فضای کار"
          items={[
            ...(showAdministration
              ? [{ id: "workspace-organization", label: "مدیریت سازمان" }]
              : []),
            ...(selected
              ? [
                  { id: "workspace-archive", label: "آرشیو" },
                  { id: "workspace-matching", label: "موضوع‌ها و تطبیق" },
                  { id: "workspace-sources", label: "منابع و اتصال‌ها" },
                  { id: "workspace-jobs", label: "فعالیت‌های پایش" },
                ]
              : []),
            ...(showTeams
              ? [{ id: "workspace-teams", label: "مدیریت تیم" }]
              : []),
          ]}
        />
      )}
      {showAdministration && (
        <WorkspaceSection id="workspace-organization">
          <OrganizationAdministration
            key={selected?.organization.id ?? "new"}
            organization={
              selected &&
              !selectedTeam &&
              (canManage(selected.role) || canManageMembers(selected.role))
                ? selected.organization
                : undefined
            }
            allowCreate={allowCreate}
            allowRename={selected ? canManage(selected.role) : false}
            permissionKeys={
              selected?.role.permissions.map(
                ({ permissionKey }) => permissionKey,
              ) ?? []
            }
            allowMembers={
              selected?.role.permissions.some(
                ({ permissionKey }) => permissionKey === "membership.manage",
              ) ?? false
            }
            onChanged={(id) => {
              setOrganizationId(id);
              setTeamId("");
              setRevision((value) => value + 1);
            }}
          />
        </WorkspaceSection>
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
              {(!management ||
                canManage(selected.role) ||
                canManageMembers(selected.role)) && (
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
          <p>
            <a href={"/intelligence/" + selected.organization.id}>
              رتبه‌بندی ارتباط منابع
            </a>
          </p>
          <p>
            <a href={"/review/" + selected.organization.id}>تابلوی بازبینی</a>
          </p>
          {management && (
            <p>
              <a
                href={"/intelligence/" + selected.organization.id + "/provider"}
              >
                تنظیمات ارائه‌دهندهٔ تحلیل
              </a>
            </p>
          )}
          <p>
            <a href={"/notifications/" + selected.organization.id}>اعلان‌ها</a>
          </p>
          {management && (
            <p>
              <a href={"/storage/" + selected.organization.id}>
                بررسی ذخیره‌سازی
              </a>
            </p>
          )}
          <p>
            <a href={"/reports/" + selected.organization.id}>گزارش‌ها</a>
            <a href={"/dashboard/" + selected.organization.id}>داشبورد</a>
          </p>
          <WorkspaceSection id="workspace-jobs">
            <MonitoringJobs
              key={"jobs-" + selected.organization.id}
              organizationId={selected.organization.id}
            />
          </WorkspaceSection>
          <ObservationMatches
            key={"matches-" + selected.organization.id}
            organizationId={selected.organization.id}
          />
          <WorkspaceSection id="workspace-archive">
            <ContentArchive
              key={"archive-" + selected.organization.id}
              organizationId={selected.organization.id}
              initialQuery={
                selected.organization.id === initialOrganizationId
                  ? initialArchiveQuery
                  : ""
              }
              initialFilters={
                selected.organization.id === initialOrganizationId
                  ? initialArchiveFilters
                  : ""
              }
              initialLanguage={initialArchiveLanguage}
            />
          </WorkspaceSection>
          <WorkspaceSection id="workspace-matching">
            <MatchingPreview
              key={"matching-" + selected.organization.id}
              organizationId={selected.organization.id}
              canManage={canManage(selected.role)}
              managedTeams={selected.teams
                .filter(
                  ({ role }) => canManage(selected.role) || canManage(role),
                )
                .map(({ team }) => team)}
            />
          </WorkspaceSection>
          <WorkspaceSection id="workspace-sources">
            <MonitoringRegistry
              key={"registry-" + selected.organization.id}
              organizationId={selected.organization.id}
              teams={selected.teams.map(({ team }) => team)}
            />
          </WorkspaceSection>
          {management && canManage(selected.role) && !selectedTeam && (
            <WorkspaceSection id="workspace-teams">
              <OrganizationTeams
                key={"teams-" + selected.organization.id}
                organizationId={selected.organization.id}
              />
            </WorkspaceSection>
          )}
        </>
      )}
    </main>
  );
}
