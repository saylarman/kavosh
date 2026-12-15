"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./application-shell.module.css";
import { NotificationShortcut } from "./notifications/notification-shortcut";

type Scope = {
  organization: { id: string; name: string };
  role: { permissions: { permissionKey: string }[] };
  teams: { role: { permissions: { permissionKey: string }[] } }[];
};
type Language = "fa" | "en";
type Theme = "system" | "light" | "dark";
const publicPaths = [
  "/",
  "/sessions",
  "/invitation",
  "/account-action",
  "/security",
];
const words = {
  fa: {
    brand: "کاوش",
    skip: "رفتن به محتوای اصلی",
    navigation: "ناوبری کاوش",
    drawer: "باز کردن منو",
    close: "بستن منو",
    organization: "سازمان فعال",
    language: "زبان رابط کاوش",
    theme: "تم کاوش",
    system: "سامانه",
    light: "روشن",
    dark: "تیره",
    workspace: "فضای کار",
    dashboard: "نمای کلی",
    review: "پرونده‌ها",
    monitoring: "پایش و آرشیو",
    intelligence: "تحلیل",
    notifications: "صندوق اعلان",
    unread: "خوانده‌نشده",
    jobs: "مرکز کارها",
    breadcrumbs: "مسیر صفحه",
    reports: "مرکز گزارش",
    account: "حساب کاربری",
    security: "امنیت حساب",
    home: "صفحهٔ آغاز",
    search: "جست‌وجو در آرشیو مجاز",
  },
  en: {
    brand: "Kavosh",
    skip: "Skip to main content",
    navigation: "Kavosh navigation",
    drawer: "Open menu",
    close: "Close menu",
    organization: "Active organization",
    language: "Kavosh interface language",
    theme: "Kavosh appearance",
    system: "System",
    light: "Light",
    dark: "Dark",
    workspace: "Workspace",
    dashboard: "Overview",
    review: "Cases",
    monitoring: "Monitoring and archive",
    intelligence: "Intelligence",
    notifications: "Notification inbox",
    unread: "unread",
    jobs: "Job Center",
    breadcrumbs: "Breadcrumb",
    reports: "Report center",
    account: "Account",
    security: "Account security",
    home: "Home",
    search: "Search authorized archive",
  },
};

function authorizedManagement(scope: Scope) {
  return [scope.role, ...scope.teams.map(({ role }) => role)].some(
    ({ permissions }) =>
      permissions.some(
        ({ permissionKey }) =>
          permissionKey === "workspace.manage" ||
          permissionKey === "membership.manage",
      ),
  );
}

export function ApplicationShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const publicPage = publicPaths.includes(path);
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [language, setLanguage] = useState<Language>("fa");
  const [theme, setTheme] = useState<Theme>("system");
  const drawer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (publicPage) return;
    const controller = new AbortController();
    void fetch("/api/v1/sessions/scopes", {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
    })
      .then(async (response) => {
        if (!response.ok) {
          if (!controller.signal.aborted) setScopes([]);
          return;
        }
        const available: Scope[] = await response.json();
        if (!controller.signal.aborted) setScopes(available);
      })
      .catch(() => {
        if (!controller.signal.aborted) setScopes([]);
      });
    return () => controller.abort();
  }, [path, publicPage]);

  useEffect(() => {
    if (publicPage) return;
    const preference = localStorage.getItem("kavosh.workspace.language");
    const appearance = localStorage.getItem("kavosh.workspace.theme");
    if (preference === "en") setLanguage(preference);
    if (appearance === "light" || appearance === "dark") setTheme(appearance);
  }, [publicPage]);

  useEffect(() => {
    if (publicPage || !scopes.length) return;
    const html = document.documentElement;
    html.lang = language;
    html.dir = language === "fa" ? "rtl" : "ltr";
    if (theme === "system") delete html.dataset.theme;
    else html.dataset.theme = theme;
    return () => {
      html.lang = "fa";
      html.dir = "rtl";
      delete html.dataset.theme;
    };
  }, [language, theme, publicPage, scopes.length]);

  useEffect(() => {
    drawer.current?.close();
  }, [path]);

  if (publicPage) return children;
  const t = words[language];
  const organizationId = path.split("/")[2];
  const selected =
    scopes.find(({ organization }) => organization.id === organizationId) ??
    scopes.find(
      ({ organization }) =>
        organization.id ===
        new URLSearchParams(location.search).get("organization"),
    ) ??
    scopes[0];
  const id = encodeURIComponent(selected?.organization.id ?? "");
  const entries = [
    { href: "/dashboard/" + id, label: t.dashboard, group: "dashboard" },
    { href: "/review/" + id, label: t.review, group: "review" },
    ...(selected && authorizedManagement(selected)
      ? [
          {
            href: "/management?organization=" + id,
            label: t.monitoring,
            group: "management",
          },
        ]
      : []),
    {
      href: "/intelligence/" + id,
      label: t.intelligence,
      group: "intelligence",
    },
    { href: "/reports/" + id, label: t.reports, group: "reports" },
    { href: "/jobs/" + id, label: t.jobs, group: "jobs" },
    {
      href: "/notifications/" + id,
      label: t.notifications,
      group: "notifications",
    },
  ];
  const active = entries.find(({ group }) => path.split("/")[1] === group);
  const navigation = (
    <nav className={styles.navigation} aria-label={t.navigation}>
      {entries.map(({ href, label, group }) => (
        <Link
          key={href}
          href={href}
          onClick={() => drawer.current?.close()}
          aria-current={active?.group === group ? "page" : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );

  return (
    <div
      className={styles.shell}
      data-authenticated={Boolean(selected)}
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      {selected && (
        <a className={styles.skip} href="#kavosh-workspace">
          {t.skip}
        </a>
      )}
      {selected && (
        <aside className={styles.sidebar}>
          <Link className={styles.brand} href="/">
            {t.brand}
          </Link>
          {navigation}
        </aside>
      )}
      <div className={styles.frame}>
        {selected && (
          <header className={styles.toolbar}>
            <button
              type="button"
              className={styles.mobile}
              onClick={() => drawer.current?.showModal()}
            >
              {t.drawer}
            </button>
            <nav className={styles.breadcrumb} aria-label={t.breadcrumbs}>
              <Link href="/">{t.home}</Link>
              <span aria-hidden="true"> / </span>
              <span aria-current="page">{active?.label ?? t.workspace}</span>
            </nav>
            <form action="/review" method="get" className={styles.search}>
              <input
                type="hidden"
                name="organization"
                value={selected.organization.id}
              />
              <input
                name="query"
                type="search"
                aria-label={t.search}
                placeholder={t.search}
                required
                maxLength={200}
              />
              <button type="submit">
                {language === "fa" ? "جست‌وجوی سراسری" : "Search workspace"}
              </button>
            </form>
            <div className={styles.controls}>
              <select
                aria-label={t.organization}
                value={selected.organization.id}
                onChange={(event) =>
                  router.push(
                    "/dashboard/" + encodeURIComponent(event.target.value),
                  )
                }
              >
                {scopes.map(({ organization }) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name}
                  </option>
                ))}
              </select>
              <select
                aria-label={t.language}
                value={language}
                onChange={(event) => {
                  const next = event.target.value === "en" ? "en" : "fa";
                  setLanguage(next);
                  localStorage.setItem("kavosh.workspace.language", next);
                }}
              >
                <option value="fa">فارسی</option>
                <option value="en">English</option>
              </select>
              <select
                aria-label={t.theme}
                value={theme}
                onChange={(event) => {
                  const next = event.target.value;
                  if (next !== "system" && next !== "light" && next !== "dark")
                    return;
                  setTheme(next);
                  localStorage.setItem("kavosh.workspace.theme", next);
                }}
              >
                <option value="system">{t.system}</option>
                <option value="light">{t.light}</option>
                <option value="dark">{t.dark}</option>
              </select>
              <NotificationShortcut
                key={id}
                organizationId={id}
                route={path}
                label={t.notifications}
                unreadLabel={t.unread}
                locale={language === "fa" ? "fa-IR" : "en"}
              />
              <details className={styles.account}>
                <summary>{t.account}</summary>
                <nav>
                  <Link href="/sessions">{t.account}</Link>
                  <Link href="/security">{t.security}</Link>
                </nav>
              </details>
            </div>
          </header>
        )}
        <div className={styles.workspace} id="kavosh-workspace" tabIndex={-1}>
          {children}
        </div>
      </div>
      <dialog ref={drawer} className={styles.drawer} aria-label={t.navigation}>
        <form method="dialog">
          <button>{t.close}</button>
        </form>
        {navigation}
      </dialog>
    </div>
  );
}
