import { expect, test } from "@playwright/test";

test("the public entry point uses Persian and right-to-left layout", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "fa");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "کاوش" })).toBeVisible();
});

test("the public entry links to both workspaces and the session form", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "فضای مدیریت" })).toHaveAttribute(
    "href",
    "/management",
  );
  await expect(page.getByRole("link", { name: "فضای بررسی" })).toHaveAttribute(
    "href",
    "/review",
  );
  await page.getByRole("link", { name: "نشست‌های کاربری" }).click();
  await expect(
    page.getByRole("heading", { name: "ورود به کاوش" }),
  ).toBeVisible();
  await expect(page.getByLabel("ایمیل")).toHaveAttribute("type", "email");
  await expect(page.getByLabel("گذرواژه")).toHaveAttribute("type", "password");
});

test("the sign-in screen changes its language, theme and password visibility", async ({
  page,
}, testInfo) => {
  await page.goto("/sessions");
  await page
    .getByRole("combobox", { name: "زبان / Language" })
    .selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Sign in to Kavosh" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  if (process.env.KAVOSH_CAPTURE_UI_AUDIT === "1") {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("signin-enterprise-mobile-en-dark.png"),
    });
  }
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("synthetic-browser-only");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("synthetic-browser-only");
});
