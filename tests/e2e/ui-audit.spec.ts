import { expect, test } from "@playwright/test";

test("Edge audit captures Persian and English, light and dark, desktop and mobile layouts", async ({
  page,
}, testInfo) => {
  const unexpected: string[] = [];
  page.on("pageerror", (error) => unexpected.push(error.message));
  page.on("console", (message) => {
    if (/hydration|same key|unique "key" prop/iu.test(message.text()))
      unexpected.push(message.text());
  });
  const noHorizontalOverflow = async () => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "کاوش" })).toBeVisible();
  await noHorizontalOverflow();
  await page.screenshot({
    path: testInfo.outputPath("entry-desktop-light.png"),
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  const signInLink = page.getByRole("link", { name: "نشست‌های کاربری" });
  await expect(signInLink).toHaveAttribute("href", "/sessions");
  await page.goto("/sessions");
  await expect(page.getByLabel("ایمیل")).toHaveAttribute("type", "email");
  await page.getByLabel("ایمیل").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("گذرواژه")).toBeFocused();
  await noHorizontalOverflow();
  await page.screenshot({
    path: testInfo.outputPath("signin-mobile-dark.png"),
  });

  await page.route("**/api/v1/organizations/**/dashboard?**", (route) =>
    route.fulfill({
      json: {
        connections: { CONNECTED: 2 },
        activeSources: 2,
        observations: 18,
        matchedObservations: 3,
        collectionRuns: { FAILED: 1, COMPLETED: 5 },
        caseStatuses: { OPEN: 4 },
        workload: { active: 2, completed: 1, overdue: 0 },
        reports: null,
        analysis: 3,
        registeredEvidenceBytes: 1024,
        aiCost: null,
      },
    }),
  );
  await page.route("**/api/v1/sessions/scopes", (route) =>
    route.fulfill({ status: 401, json: {} }),
  );
  await page.goto("/dashboard/00000000-0000-4000-8000-000000000001");
  await expect(page.getByText("منابع فعال", { exact: true })).toBeVisible();
  await noHorizontalOverflow();
  await page.screenshot({
    fullPage: true,
    path: testInfo.outputPath("dashboard-mobile-dark.png"),
  });
  await page.getByLabel("زبان / Language").selectOption("en");
  await expect(page.getByRole("main")).toHaveAttribute("dir", "ltr");
  await expect(page.getByText("Unavailable", { exact: true })).toHaveCount(2);
  const metrics = page.locator("main dl");
  for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await noHorizontalOverflow();
    const columns = await metrics.evaluate(
      (list) => getComputedStyle(list).gridTemplateColumns.split(" ").length,
    );
    if (width <= 430) expect(columns).toBe(1);
    if (width >= 768) expect(columns).toBeGreaterThan(1);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await noHorizontalOverflow();
  await page.screenshot({
    fullPage: true,
    path: testInfo.outputPath("dashboard-grid-desktop-english.png"),
  });
  expect(unexpected).toEqual([]);
});

test("Edge audit captures denied source access and empty report history", async ({
  page,
}, testInfo) => {
  const organizationId = "00000000-0000-4000-8000-000000000001";
  const sourceId = "00000000-0000-4000-8000-000000000002";
  await page.setViewportSize({ width: 768, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/reports"))
      return route.fulfill({
        json: [
          {
            id: "workload",
            scopes: ["mine", "team", "all"],
            days: [7, 30, 90],
          },
        ],
      });
    if (path.includes("/reports/")) return route.fulfill({ json: [] });
    return route.fulfill({ status: 403, json: {} });
  });
  await page.goto("/sources/" + organizationId + "/" + sourceId);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "برای مشاهدهٔ این منبع دسترسی ندارید.",
  );
  await page.screenshot({
    path: testInfo.outputPath("source-denied-tablet-light.png"),
  });
  await page.goto("/reports/" + organizationId);
  await expect(
    page.getByRole("heading", { name: "حجم کار بازبینی" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "درخواست اجرای گزارش" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "تاریخچهٔ اجرای گزارش" }),
  ).toHaveCount(0);
  await expect(page.getByText("هنوز زمان‌بندی‌ای وجود ندارد.")).toBeVisible();
  await page.screenshot({
    fullPage: true,
    path: testInfo.outputPath("reports-empty-tablet-light.png"),
  });
});
