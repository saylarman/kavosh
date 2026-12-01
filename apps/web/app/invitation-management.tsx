"use client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Option = { id: string; name: string };
type Invitation = {
  id: string;
  email: string;
  roleId: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
};

export function InvitationManagement({
  organizationId,
  roles,
  allowTeams,
}: {
  organizationId: string;
  roles: Option[];
  allowTeams: boolean;
}) {
  const [invitations, setInvitations] = useState<Invitation[]>();
  const [teams, setTeams] = useState<Option[]>([]);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [language, setLanguage] = useState("fa");
  const fa = language === "fa";
  const label = (persian: string, english: string) => (fa ? persian : english);
  const org = "/api/v1/organizations/" + organizationId;
  const endpoint = org + "/invitations";
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error();
        setInvitations(await response.json());
        if (allowTeams) {
          const options = await fetch(org + "/teams", {
            signal: controller.signal,
            cache: "no-store",
          });
          if (options.ok) setTeams(await options.json());
        }
      } catch {
        if (!controller.signal.aborted)
          setMessage(
            "دریافت دعوت‌نامه‌ها ممکن نشد. / Could not load invitations.",
          );
      }
    }
    void load();
    return () => controller.abort();
  }, [org, endpoint, allowTeams, reload]);

  async function mutate(url: string, method: "POST" | "DELETE", data?: object) {
    setPending(true);
    setMessage("");
    try {
      const result = await fetch(url, {
        method,
        ...(data
          ? {
              headers: { "content-type": "application/json" },
              body: JSON.stringify(data),
            }
          : {}),
      });
      if (result.status === 503)
        setMessage(
          label(
            "دعوت‌نامه ثبت شد ولی ایمیل ارسال نشد. پس از رفع خطا دوباره ارسال کنید.",
            "Invitation recorded, but email delivery failed. Retry after fixing delivery.",
          ),
        );
      else if (!result.ok) throw new Error();
      else
        setMessage(
          method === "DELETE"
            ? label("دعوت‌نامه لغو شد.", "Invitation revoked.")
            : label("ارسال انجام شد.", "Invitation sent."),
        );
      setReload((value) => value + 1);
      return result.ok;
    } catch {
      setMessage(
        label("درخواست انجام نشد.", "The request could not be completed."),
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const teamId = values.get("team");
    if (
      await mutate(endpoint, "POST", {
        email: values.get("email"),
        roleId: values.get("role"),
        ...(teamId ? { teamId } : {}),
      })
    )
      form.reset();
  }

  return (
    <section dir={fa ? "rtl" : "ltr"} lang={language}>
      <h2>{label("دعوت‌نامه‌ها", "Invitations")}</h2>
      <label>
        {label("زبان دعوت‌نامه‌ها", "Invitation interface language")}{" "}
        <select
          value={language}
          onChange={(event) => setLanguage(event.target.value)}
        >
          <option value="fa">فارسی</option>
          <option value="en">English</option>
        </select>
      </label>
      <p role="status">{message}</p>
      <form onSubmit={issue}>
        <label>
          {label("ایمیل شخص دعوت‌شده", "Invitee email")}{" "}
          <input type="email" name="email" required dir="ltr" />
        </label>
        <label>
          {label("نقش دعوت‌نامه", "Invitation role")}{" "}
          <select name="role" required defaultValue="">
            <option value="" disabled>
              {label("انتخاب نقش", "Choose role")}
            </option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </label>
        {allowTeams && (
          <label>
            {label("تیم دعوت‌نامه", "Invitation team")}{" "}
            <select name="team">
              <option value="">{label("بدون تیم", "No team")}</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" disabled={pending}>
          {label("ارسال دعوت‌نامه", "Send invitation")}
        </button>
      </form>
      {invitations === undefined ? (
        <p>{label("در حال دریافت دعوت‌نامه‌ها…", "Loading invitations…")}</p>
      ) : invitations.length === 0 ? (
        <p>{label("دعوت‌نامه‌ای ثبت نشده است.", "No invitations.")}</p>
      ) : (
        <ul>
          {invitations.map((invite) => (
            <li key={invite.id}>
              <bdi>{invite.email}</bdi>
              <span>
                {invite.acceptedAt
                  ? label("پذیرفته‌شده", "Accepted")
                  : invite.revokedAt
                    ? label("لغوشده", "Revoked")
                    : new Date(invite.expiresAt).getTime() <= Date.now()
                      ? label("منقضی", "Expired")
                      : label("در انتظار پذیرش", "Pending")}
              </span>
              {!invite.acceptedAt && !invite.revokedAt && (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      void mutate(
                        endpoint + "/" + invite.id + "/resend",
                        "POST",
                      )
                    }
                  >
                    {label("ارسال مجدد", "Resend")}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      if (
                        window.confirm(
                          label(
                            "این دعوت‌نامه لغو شود؟",
                            "Revoke this invitation?",
                          ),
                        )
                      )
                        void mutate(endpoint + "/" + invite.id, "DELETE");
                    }}
                  >
                    {label("لغو دعوت‌نامه", "Revoke invitation")}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
