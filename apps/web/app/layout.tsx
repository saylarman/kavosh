import type { ReactNode } from "react";
import "./globals.css";
import { ApplicationShell } from "./application-shell";

export const metadata = { title: "کاوش" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body>
        <ApplicationShell>{children}</ApplicationShell>
      </body>
    </html>
  );
}
