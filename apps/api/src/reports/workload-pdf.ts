import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

type WorkloadPdfInput = {
  organization: string;
  createdAt: Date;
  scope: "mine" | "team" | "all";
  days: number;
  active: number;
  completed: number;
  overdue: number;
  locale?: "fa" | "en";
};

const translations = {
  fa: {
    title: "حجم کار بازبینی",
    organization: "سازمان",
    scope: "دامنه",
    scopes: { mine: "شخصی", team: "تیمی", all: "همهٔ موارد مجاز" },
    from: "از",
    to: "تا",
    generated: "زمان تولید",
    metric: "شاخص",
    count: "تعداد",
    metrics: ["وظایف باز", "وظایف تکمیل‌شده", "وظایف سررسید گذشته"],
    empty: "در بازهٔ انتخابی وظیفه‌ای وجود ندارد.",
  },
  en: {
    title: "Review workload",
    organization: "Organization",
    scope: "Scope",
    scopes: { mine: "Personal", team: "Team", all: "All authorized work" },
    from: "From",
    to: "Through",
    generated: "Generated",
    metric: "Metric",
    count: "Count",
    metrics: ["Open tasks", "Completed tasks", "Overdue tasks"],
    empty: "There are no tasks in the selected period.",
  },
};

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function renderWorkloadPdf(
  input: WorkloadPdfInput,
): Promise<Buffer> {
  const locale = input.locale ?? "fa";
  const words = translations[locale];
  const language = locale === "fa" ? "fa-IR" : "en-GB";
  const dates = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const numbers = new Intl.NumberFormat(language);
  const from = new Date(input.createdAt.getTime() - input.days * 86_400_000);
  const counts = [input.active, input.completed, input.overdue];
  return renderReportPdf(
    locale,
    words.title,
    `
      <dl>
        <dt>${words.organization}</dt><dd><bdi>${escapeHtml(input.organization)}</bdi></dd>
        <dt>${words.scope}</dt><dd>${words.scopes[input.scope]}</dd>
        <dt>${words.from}</dt><dd><bdi>${dates.format(from)} UTC</bdi></dd>
        <dt>${words.to}</dt><dd><bdi>${dates.format(input.createdAt)} UTC</bdi></dd>
        <dt>${words.generated}</dt><dd><bdi>${dates.format(input.createdAt)} UTC</bdi></dd>
      </dl>
      <table><thead><tr><th scope="col">${words.metric}</th><th scope="col">${words.count}</th></tr></thead>
      <tbody>${counts.map((count, index) => `<tr><th scope="row">${words.metrics[index]}</th><td>${numbers.format(count)}</td></tr>`).join("")}</tbody></table>
      ${counts.every((count) => count === 0) ? `<p>${words.empty}</p>` : ""}`,
  );
}

export async function casePdf(
  rows: string[][],
  locale: "fa" | "en",
): Promise<Buffer> {
  const title = locale === "fa" ? "گزارش پرونده" : "Case report";
  return renderReportPdf(locale, title, casePdfBody(rows));
}

export function casePdfBody(rows: string[][]): string {
  return `
    <table><tbody>${rows
      .map(
        (row) =>
          `<tr>${row
            .map((value, index) =>
              index === 0
                ? `<th scope="row"><bdi>${escapeHtml(value)}</bdi></th>`
                : `<td><bdi>${escapeHtml(value)}</bdi></td>`,
            )
            .join("")}</tr>`,
      )
      .join("")}</tbody></table>
  `;
}

async function renderReportPdf(
  locale: "fa" | "en",
  title: string,
  body: string,
): Promise<Buffer> {
  const [arabic, latin] = await Promise.all(
    ["arabic", "latin"].map(async (subset) =>
      (
        await readFile(
          require.resolve(
            "@fontsource/vazirmatn/files/vazirmatn-" +
              subset +
              "-400-normal.woff2",
          ),
        )
      ).toString("base64"),
    ),
  );
  const browser = await chromium.launch({
    channel: process.platform === "win32" ? "msedge" : undefined,
    headless: true,
    timeout: 15_000,
  });
  try {
    const page = await browser.newPage({
      javaScriptEnabled: false,
      offline: true,
    });
    await page.route("**/*", (route) => route.abort());
    await page.setContent(
      `<!doctype html>
      <html lang="${locale}" dir="${locale === "fa" ? "rtl" : "ltr"}">
      <meta charset="utf-8"><title>${escapeHtml(title)}</title>
      <style>
        @font-face { font-family: Vazirmatn; src: url(data:font/woff2;base64,${latin}); }
        @font-face { font-family: Vazirmatn; src: url(data:font/woff2;base64,${arabic}); unicode-range: U+0600-06FF,U+0750-077F,U+08A0-08FF,U+200C-200F,U+FB50-FDFF,U+FE70-FEFF; }
        body { font: 13px Vazirmatn,sans-serif; color: #17263d; margin: 0; }
        h1 { font-size: 30px; border-block-end: 2px solid #284578; padding-block-end: 10px; }
        dl { display: grid; grid-template-columns: max-content 1fr; gap: 7px 20px; margin-block-end: 28px; }
        dt { color: #425477; } dd { margin: 0; overflow-wrap: anywhere; }
        table { border-collapse: collapse; width: 100%; }
        thead { display: table-header-group; background: #e9eff8; }
        tr { break-inside: avoid; } th, td { text-align: start; padding: 10px 12px; border-block-end: 1px solid #b7c5d9; overflow-wrap: anywhere; white-space: pre-wrap; }
      </style>
      <body><h1>${escapeHtml(title)}</h1>
      ${body}
      </body></html>`,
      { waitUntil: "load", timeout: 10_000 },
    );
    await page.evaluate(() => document.fonts.ready);
    return await page.pdf({
      format: "A4",
      tagged: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate:
        '<div style="font:10px sans-serif;text-align:center;width:100%"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      margin: { top: "18mm", bottom: "20mm", left: "18mm", right: "18mm" },
    });
  } finally {
    await browser.close();
  }
}
