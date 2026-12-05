"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Connection = {
  id: string;
  label: string;
  provider: string;
  visibility: string;
  state: string;
  credentialExpiresAt?: string | null;
  credentialIssuedAt?: string | null;
  credentialRefreshFailure?: string | null;
  canManage: boolean;
  canConfigureDelivery: boolean;
};
type Source = {
  connectionId: string;
  id: string;
  identifier: string;
  canonicalUrl: string;
  accessState: string;
  state: string;
  canManage: boolean;
};
type Team = { id: string; name: string };
const scopeNames: Record<string, string> = {
  PERSONAL: "شخصی",
  TEAM: "تیمی",
  ORGANIZATION: "سازمانی",
};
const states: Record<string, string> = {
  ACTIVE: "فعال",
  SUSPENDED: "تعلیق‌شده",
  ARCHIVED: "بایگانی‌شده",
};

export function MonitoringRegistry({
  organizationId,
  teams,
}: {
  organizationId: string;
  teams: Team[];
}) {
  const org = "/api/v1/organizations/" + organizationId;
  const [records, setRecords] = useState<{
    connections: Connection[];
    sources: Source[];
  }>();
  const [revision, setRevision] = useState(0);
  const [sourceScope, setSourceScope] = useState("PERSONAL");
  const [scope, setScope] = useState("PERSONAL");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const responses = await Promise.all(
          ["connections", "sources"].map((kind) =>
            fetch(org + "/" + kind, {
              signal: controller.signal,
              cache: "no-store",
            }),
          ),
        );
        if (responses.some((response) => !response.ok)) throw new Error();
        const [connections, sources] = await Promise.all(
          responses.map((response) => response.json()),
        );
        setRecords({ connections, sources });
      } catch {
        if (!controller.signal.aborted)
          setMessage("دریافت منابع پایش ممکن نشد.");
      }
    }
    void load();
    return () => controller.abort();
  }, [org, revision]);

  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (records?.connections.some((item) => "connection-" + item.id === target))
      document.getElementById(target)?.scrollIntoView();
  }, [records]);

  async function mutate(
    path: string,
    method: "POST" | "PATCH" | "DELETE",
    payload?: object,
  ) {
    setPending(true);
    setMessage("");
    try {
      const response = await fetch(org + path, {
        method,
        ...(payload
          ? {
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }
          : {}),
      });
      if (!response.ok) {
        setMessage(
          response.status === 409
            ? "این مورد تکراری است یا تغییر هم‌زمان رخ داده است."
            : response.status === 429
              ? "محدودیت درخواست. کمی صبر کنید."
              : "درخواست انجام نشد. مجوز و اطلاعات را بررسی کنید.",
        );
        return false;
      }
      setMessage("تغییر ثبت شد.");
      setRevision((value) => value + 1);
      return true;
    } catch {
      setMessage("اتصال برقرار نشد.");
      return false;
    } finally {
      setPending(false);
    }
  }
  async function addConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const saved = await mutate("/connections", "POST", {
      provider: "TELEGRAM",
      credential: values.get("credential"),
      visibility: scope,
      ...(scope === "TEAM" ? { teamId: values.get("team") } : {}),
    });
    const password = form.elements.namedItem("credential") as HTMLInputElement;
    password.value = "";
    if (saved) setScope("PERSONAL");
  }
  async function addSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (
      await mutate("/sources", "POST", {
        connectionId: values.get("connection"),
        url: values.get("url"),
        visibility: sourceScope,
        ...(sourceScope === "TEAM" ? { teamId: values.get("sourceTeam") } : {}),
      })
    )
      form.reset();
  }

  async function connectInstagram() {
    setPending(true);
    setMessage("");
    try {
      const response = await fetch(org + "/instagram/oauth", {
        method: "POST",
      });
      if (response.status === 503) {
        setMessage("تنظیمات اتصال اینستاگرام در این نصب فراهم نیست.");
        return;
      }
      if (!response.ok) throw new Error();
      const { authorizationUrl } = await response.json();
      const target = new URL(authorizationUrl);
      if (
        target.origin !== "https://www.instagram.com" ||
        target.pathname !== "/oauth/authorize"
      )
        throw new Error();
      window.location.assign(target.href);
    } catch {
      setMessage("آغاز اتصال اینستاگرام ممکن نشد.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="monitoring-registry">
      <h2 id="monitoring-registry">اتصال‌ها و منابع پایش</h2>
      <p role="status">{message}</p>
      {records && (
        <>
          <button
            type="button"
            disabled={pending}
            onClick={() => void connectInstagram()}
          >
            اتصال یا مجوزدهی دوبارهٔ حساب حرفه‌ای اینستاگرام
          </button>
          <form onSubmit={addConnection}>
            <label>
              توکن ربات تلگرام{" "}
              <input
                type="password"
                name="credential"
                required
                autoComplete="off"
                dir="ltr"
              />
            </label>
            <label>
              دامنه دسترسی اتصال{" "}
              <select
                value={scope}
                onChange={(event) => setScope(event.target.value)}
              >
                {Object.entries(scopeNames).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {scope === "TEAM" && (
              <label>
                تیم اتصال{" "}
                <select name="team" required defaultValue="">
                  <option value="" disabled>
                    تیم را انتخاب کنید
                  </option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="submit" disabled={pending}>
              افزودن اتصال تلگرام
            </button>
          </form>
          {records.connections.length > 0 && (
            <ul>
              {records.connections.map((item) => (
                <li key={item.id} id={"connection-" + item.id}>
                  <bdi>{item.label}</bdi>{" "}
                  <span>
                    {item.provider === "INSTAGRAM" ? "اینستاگرام" : "تلگرام"} ·{" "}
                    {scopeNames[item.visibility]} ·{" "}
                    {item.state === "CONNECTED"
                      ? item.credentialExpiresAt &&
                        Date.parse(item.credentialExpiresAt) <= Date.now()
                        ? "مجوز منقضی"
                        : "متصل"
                      : "قطع‌شده"}
                  </span>
                  {item.credentialRefreshFailure && (
                    <span> · تمدید اخیر مجوز اینستاگرام انجام نشد.</span>
                  )}
                  {item.canConfigureDelivery && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        if (
                          window.confirm(
                            "دریافت پیام کانال فعال شود؟ این کار وب‌هوک فعلی ربات را جایگزین می‌کند.",
                          )
                        )
                          void mutate(
                            "/connections/" + item.id + "/delivery",
                            "POST",
                          );
                      }}
                    >
                      فعال‌سازی دریافت پیام تلگرام
                    </button>
                  )}
                  {item.canManage &&
                    item.provider === "INSTAGRAM" &&
                    item.state === "CONNECTED" &&
                    item.credentialIssuedAt &&
                    item.credentialExpiresAt &&
                    Date.parse(item.credentialIssuedAt) <=
                      Date.now() - 86_400_000 &&
                    Date.parse(item.credentialExpiresAt) > Date.now() && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          void mutate(
                            "/instagram/connections/" + item.id + "/refresh",
                            "POST",
                          )
                        }
                      >
                        تمدید مجوز اینستاگرام
                      </button>
                    )}
                  {item.canManage && (
                    <>
                      {item.state === "CONNECTED" && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            if (window.confirm("اتصال قطع شود؟"))
                              void mutate("/connections/" + item.id, "DELETE");
                          }}
                        >
                          قطع اتصال
                        </button>
                      )}
                      {item.provider === "TELEGRAM" && (
                        <form
                          onSubmit={async (event) => {
                            event.preventDefault();
                            const form = event.currentTarget;
                            await mutate(
                              "/connections/" + item.id + "/credential",
                              "PATCH",
                              {
                                credential: new FormData(form).get(
                                  "credential",
                                ),
                              },
                            );
                            form.reset();
                          }}
                        >
                          <label>
                            توکن جدید{" "}
                            <input
                              name="credential"
                              type="password"
                              required
                              autoComplete="off"
                              dir="ltr"
                            />
                          </label>
                          <button type="submit" disabled={pending}>
                            اتصال دوباره
                          </button>
                        </form>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <h3>منابع پایش</h3>
          {records.connections.some(
            (item) => item.canManage && item.state === "CONNECTED",
          ) ? (
            <form onSubmit={addSource}>
              <label>
                اتصال منبع{" "}
                <select name="connection" required>
                  {records.connections
                    .filter(
                      (item) => item.canManage && item.state === "CONNECTED",
                    )
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                نشانی عمومی منبع{" "}
                <input
                  name="url"
                  type="url"
                  required
                  dir="ltr"
                  placeholder="https://t.me/…"
                />
              </label>
              <label>
                دامنه دسترسی منبع
                <select
                  value={sourceScope}
                  onChange={(event) => setSourceScope(event.target.value)}
                >
                  {Object.entries(scopeNames).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              {sourceScope === "TEAM" && (
                <label>
                  تیم منبع{" "}
                  <select name="sourceTeam" required defaultValue="">
                    <option value="" disabled>
                      تیم را انتخاب کنید
                    </option>
                    {teams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button type="submit" disabled={pending}>
                ثبت منبع پایش
              </button>
            </form>
          ) : (
            <p>
              برای ثبت منبع، ابتدا اتصال فعال متعلق به خودتان را اضافه کنید.
            </p>
          )}
          <ul>
            {records.sources.map((item) => (
              <li key={item.id}>
                <a href={item.canonicalUrl} target="_blank" rel="noreferrer">
                  <bdi>{item.identifier}</bdi>
                </a>
                <Link href={"/sources/" + organizationId + "/" + item.id}>
                  جزئیات منبع
                </Link>
                <span>
                  {states[item.state]} ·{" "}
                  {item.accessState === "UNVERIFIED"
                    ? "دسترسی منبع بررسی نشده"
                    : item.accessState === "AUTHORIZED"
                      ? "دسترسی تأییدشده"
                      : "دسترسی ردشده"}
                </span>
                {item.canManage &&
                  item.state !== "ARCHIVED" &&
                  records.connections.some(
                    ({ id, state }) =>
                      id === item.connectionId && state === "CONNECTED",
                  ) && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        void mutate(
                          "/sources/" + item.id + "/check-access",
                          "POST",
                        )
                      }
                    >
                      بررسی دسترسی منبع
                    </button>
                  )}
                {item.canManage && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void mutate("/sources/" + item.id, "PATCH", {
                        state: new FormData(event.currentTarget).get("state"),
                      });
                    }}
                  >
                    <label>
                      وضعیت منبع{" "}
                      <select
                        name="state"
                        key={item.state}
                        defaultValue={item.state}
                      >
                        {Object.entries(states).map(([key, name]) => (
                          <option key={key} value={key}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="submit" disabled={pending}>
                      ذخیره وضعیت
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
