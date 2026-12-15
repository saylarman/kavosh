"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "../application-shell.module.css";

export const notificationInboxChanged = "kavosh:notification-inbox-changed";

export function NotificationShortcut({
  organizationId,
  route,
  label,
  unreadLabel,
  locale,
}: {
  organizationId: string;
  route: string;
  label: string;
  unreadLabel: string;
  locale: string;
}) {
  const [unread, setUnread] = useState<number>();
  const href = "/notifications/" + organizationId;
  useEffect(() => {
    let active: AbortController | undefined;
    function refresh() {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      setUnread(undefined);
      void fetch(
        `/api/v1/organizations/${organizationId}/notifications/unread-count`,
        {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10_000),
          ]),
        },
      )
        .then(async (response) => {
          if (!response.ok) return;
          const result: { unread: number } = await response.json();
          if (!controller.signal.aborted) setUnread(result.unread);
        })
        .catch(() => undefined);
    }

    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(notificationInboxChanged, refresh);
    return () => {
      active?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener(notificationInboxChanged, refresh);
    };
  }, [organizationId, route]);

  const count = unread?.toLocaleString(locale);
  return (
    <Link
      href={href}
      className={styles.notification}
      aria-current={route === href ? "page" : undefined}
    >
      {label}
      {count !== undefined && (
        <span className={styles.unread}>
          {count} {unreadLabel}
        </span>
      )}
    </Link>
  );
}
