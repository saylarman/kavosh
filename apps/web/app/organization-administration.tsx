"use client";
import { InvitationManagement } from "./invitation-management";
import { useState } from "react";
import type { FormEvent } from "react";

type Role = { id: string; name: string };
type Member = {
  user: { id: string; email: string; disabledAt: string | null };
  role: Role;
};
type Organization = { id: string; name: string };

export function OrganizationAdministration({
  organization,
  allowCreate,
  allowRename,
  allowMembers,
  permissionKeys,
  onChanged,
}: {
  organization?: Organization;
  allowCreate: boolean;
  allowRename: boolean;
  allowMembers: boolean;
  permissionKeys: string[];
  onChanged: (id: string) => void;
}) {
  const [roster, setRoster] = useState<{
    memberships: Member[];
    actorId: string;
    roles: Role[];
  }>();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const base = "/api/v1/organizations";
  const path = organization ? base + "/" + organization.id : base;

  async function run(operation: () => Promise<void>) {
    setPending(true);
    setMessage("");
    try {
      await operation();
    } catch {
      setMessage("درخواست انجام نشد. مجوز و داده‌های واردشده را بررسی کنید.");
    } finally {
      setPending(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>, create: boolean) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      const response = await fetch(create ? base : path, {
        method: create ? "POST" : "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: values.get("name"),
          ...(create ? { slug: values.get("slug") } : {}),
        }),
      });
      if (!response.ok) throw new Error();
      const saved: Organization = await response.json();
      setMessage(create ? "سازمان ایجاد شد." : "نام سازمان به‌روزرسانی شد.");
      if (create) form.reset();
      onChanged(saved.id);
    });
  }

  async function loadMembers() {
    await run(async () => {
      const response = await fetch(path + "/members", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setRoster(await response.json());
    });
  }

  async function createRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      const response = await fetch(path + "/roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: values.get("name"),
          permissions: values.getAll("permission"),
        }),
      });
      if (!response.ok) throw new Error();
      const role: Role = await response.json();
      setRoster(
        (current) => current && { ...current, roles: [...current.roles, role] },
      );
      form.reset();
      setMessage("نقش سازمانی ایجاد شد.");
    });
  }

  async function assign(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const roleId = new FormData(event.currentTarget).get("role");
    await run(async () => {
      const response = await fetch(path + "/members/" + id + "/role", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ roleId }),
      });
      if (!response.ok) throw new Error();
      const role: Role = await response.json();
      setRoster(
        (current) =>
          current && {
            ...current,
            memberships: current.memberships.map((member) =>
              member.user.id === id ? { ...member, role } : member,
            ),
          },
      );
      setMessage("نقش عضو به‌روزرسانی شد.");
    });
  }

  return (
    <section>
      {allowCreate && (
        <form onSubmit={(event) => void save(event, true)}>
          <label>
            نام سازمان جدید <input name="name" required maxLength={100} />
          </label>
          <label>
            شناسه لاتین سازمان{" "}
            <input
              name="slug"
              dir="ltr"
              required
              maxLength={60}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            />
          </label>
          <button type="submit" disabled={pending}>
            ایجاد سازمان
          </button>
        </form>
      )}
      {organization && allowRename && (
        <form onSubmit={(event) => void save(event, false)}>
          <label>
            نام فعلی سازمان{" "}
            <input
              key={organization.name}
              name="name"
              defaultValue={organization.name}
              required
              maxLength={100}
            />
          </label>
          <button type="submit" disabled={pending}>
            ذخیره نام سازمان
          </button>
        </form>
      )}
      {organization && allowMembers && (
        <>
          <button
            type="button"
            disabled={pending}
            onClick={() => void loadMembers()}
          >
            نمایش اعضای سازمان
          </button>
          {roster && (
            <form onSubmit={(event) => void createRole(event)}>
              <label>
                نام نقش جدید <input name="name" required maxLength={100} />
              </label>
              {permissionKeys
                .filter(
                  (key) =>
                    key === "workspace.manage" || key === "membership.manage",
                )
                .map((key) => (
                  <label key={key}>
                    <input type="checkbox" name="permission" value={key} />
                    {key === "workspace.manage"
                      ? "مدیریت فضای سازمان"
                      : "مدیریت عضویت سازمان"}
                  </label>
                ))}
              <button type="submit" disabled={pending}>
                ایجاد نقش
              </button>
            </form>
          )}
          {roster && (
            <ul>
              {roster.memberships.map((member) => (
                <li key={member.user.id}>
                  <bdi>{member.user.email}</bdi>
                  {member.user.id === roster.actorId ? (
                    <span>{member.role.name}</span>
                  ) : (
                    <form
                      onSubmit={(event) => void assign(event, member.user.id)}
                    >
                      <label>
                        نقش عضو{" "}
                        <select
                          key={member.role.id}
                          name="role"
                          defaultValue={member.role.id}
                        >
                          {roster.roles.map((role) => (
                            <option key={role.id} value={role.id}>
                              {role.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button type="submit" disabled={pending}>
                        ذخیره نقش
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {organization && allowMembers && roster && (
        <InvitationManagement
          organizationId={organization.id}
          roles={roster.roles}
          allowTeams={allowRename}
        />
      )}
      <p role="status">{message}</p>
    </section>
  );
}
