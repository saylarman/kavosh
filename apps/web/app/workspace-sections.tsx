import type { ReactNode } from "react";
import styles from "./workspace-sections.module.css";

export function WorkspaceLinks({
  label,
  items,
}: {
  label: string;
  items: readonly { id: string; label: string }[];
}) {
  return (
    <nav className={styles.links} aria-label={label}>
      {items.map(({ id, label }) => (
        <a key={id} href={"#" + id}>
          {label}
        </a>
      ))}
    </nav>
  );
}

export function WorkspaceSection({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <div id={id} tabIndex={-1} className={styles.section}>
      {children}
    </div>
  );
}

export function FieldGroups({ children }: { children: ReactNode }) {
  return <div className={styles.groups}>{children}</div>;
}
