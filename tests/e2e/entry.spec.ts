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
    page.getByRole("heading", { name: "نشست‌های کاربری" }),
  ).toBeVisible();
  await expect(page.getByLabel("ایمیل")).toHaveAttribute("type", "email");
  await expect(page.getByLabel("گذرواژه")).toHaveAttribute("type", "password");
});
