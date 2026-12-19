import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../apps/api/src/identity/credentials";

test("queued Persian and English aggregate and case reports download through the protected route", async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  const connectionString = process.env.KAVOSH_TEST_DATABASE_URL;
  expect(connectionString).toBeTruthy();
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
  const key = randomUUID();
  const email = key + "@example.invalid";
  const password = "Synthetic report browser " + key;
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (
      /Encountered two children with the same key|Each child in a list should have a unique|Hydration failed/u.test(
        message.text(),
      )
    )
      browserErrors.push(message.text());
  });
  try {
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await hashPassword(password),
        verifiedAt: new Date(),
      },
    });
    const org = await prisma.organization.create({
      data: { slug: key, name: "فضای گزارش مرورگر" },
    });
    const role = await prisma.role.create({
      data: { organizationId: org.id, name: "Reviewer" },
    });
    await prisma.membership.create({
      data: { organizationId: org.id, userId: user.id, roleId: role.id },
    });
    const team = await prisma.team.create({
      data: { organizationId: org.id, name: "تیم گزارش" },
    });
    await prisma.teamMembership.create({
      data: {
        organizationId: org.id,
        teamId: team.id,
        roleId: role.id,
        userId: user.id,
      },
    });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await page.goto("/review/" + org.id);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    const title = "پروندهٔ بررسی گزارش";
    await page.getByLabel("عنوان پرونده", { exact: true }).fill(title);
    await click("ایجاد پرونده");
    await click("تیم و شواهد");
    await page
      .getByRole("combobox", { name: "تیم پرونده", exact: true })
      .selectOption(team.id);
    await page.getByLabel("دلیل تخصیص").fill("بازبینی برای گزارش تیمی");
    await click("ثبت تیم پرونده");
    await expect(
      page.getByText("بازبینی برای گزارش تیمی", { exact: true }),
    ).toBeVisible();
    await click("اولویت‌بندی‌شده");
    await click("در حال بررسی");
    await expect(
      page
        .getByRole("region", { name: "در حال بررسی", exact: true })
        .getByText(title),
    ).toBeVisible();
    await click("وظایف");
    await expect(
      page.getByText("وظیفه‌ای ثبت نشده است.", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("عنوان وظیفه").fill("بررسی مستندات");
    const [createdTask] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith("/tasks"),
      ),
      click("افزودن وظیفه"),
    ]);
    expect(createdTask.ok()).toBeTruthy();
    await expect(
      page.getByText("بررسی مستندات", { exact: true }),
    ).toBeVisible();
    await click("انجام وظیفه");
    await expect(page.getByText("· انجام شد", { exact: true })).toBeVisible();
    for (const [status, reason] of [
      ["تکمیل‌شده", "مستندات بررسی شد"],
      ["بسته", "بررسی پایان یافت"],
    ]) {
      await click(status);
      await page.getByLabel("دلیل تصمیم").fill(reason);
      await click("ثبت تصمیم");
      await expect(
        page
          .getByRole("region", { name: status, exact: true })
          .getByText(title),
      ).toBeVisible();
    }
    await page.reload();
    await page.getByLabel("محدودهٔ بازبینی").selectOption("team");
    await expect(
      page.getByRole("region", { name: "بسته", exact: true }).getByText(title),
    ).toBeVisible();
    await click("گزارش همین پرونده");
    const detail = page.getByRole("region", { name: "گزارش اختصاصی پرونده" });
    await expect(
      detail.getByText("بررسی مستندات", { exact: true }),
    ).toBeVisible();
    await expect(
      detail.getByText("بررسی پایان یافت", { exact: true }),
    ).toBeVisible();
    if (process.env.KAVOSH_CAPTURE_UI_AUDIT === "1")
      await detail.screenshot({
        path: testInfo.outputPath("case-report-fa.png"),
      });
    await click("بستن گزارش پرونده");
    await page.getByLabel("بازهٔ ایجاد وظیفه").selectOption("90");
    await page
      .getByRole("link", { name: "گزارش وظایف همین محدوده و بازه" })
      .click();
    await expect(page.locator("select[name=scope]")).toHaveValue("team");
    await expect(page.locator("select[name=days]")).toHaveValue("90");
    await page
      .getByRole("button", { name: "نمایش گزارش", exact: true })
      .click();
    await expect(page.getByText("سررسید گذشته", { exact: true })).toBeVisible();
    await expect(page.getByLabel("نتیجهٔ گزارش").locator("dd")).toHaveText([
      "۰",
      "۱",
      "۰",
    ]);
    const reportSections = page.getByRole("navigation", {
      name: "بخش‌های گزارش",
    });
    await reportSections
      .getByRole("link", { name: "پیکربندی و پیش‌نمایش" })
      .click();
    await expect(page).toHaveURL(/#report-config$/u);
    await expect(
      page.getByRole("group", { name: "خروجی و اجرا" }),
    ).toBeVisible();

    const {
      runWorkloadExecution,
    } = require("../../dist/apps/api/src/reports/workload-execution.js");
    for (const locale of ["fa", "en"]) {
      await page.getByLabel("زبان فایل").selectOption(locale);
      await page.getByLabel("قالب اجرای پس‌زمینه").selectOption("pdf");
      await page.getByRole("button", { name: "درخواست اجرای گزارش" }).click();
      const history = page
        .getByRole("heading", { name: "تاریخچهٔ اجرای گزارش" })
        .locator("..");
      await expect(history.getByText("در صف", { exact: false })).toBeVisible();
      if (locale === "fa" && process.env.KAVOSH_CAPTURE_UI_AUDIT === "1")
        await page.screenshot({
          fullPage: true,
          path: testInfo.outputPath("reports-enterprise-queued-fa.png"),
        });
      const job = await prisma.workloadExecution.findFirstOrThrow({
        where: {
          organizationId: org.id,
          ownerId: user.id,
          format: "pdf",
          locale,
        },
      });
      await runWorkloadExecution(prisma, job.id, job.generation);
      await page.reload();
      await expect(history.getByText("آماده", { exact: false })).toHaveCount(
        locale === "fa" ? 1 : 2,
      );
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "دریافت فایل PDF" }).first().click(),
      ]);
      expect(download.suggestedFilename()).toBe("workload.pdf");
      const file = await download.path();
      expect(
        Buffer.from(await readFile(file!))
          .subarray(0, 5)
          .toString(),
      ).toBe("%PDF-");
    }
    const inbox = "/notifications/" + org.id;
    await page.goto(inbox);
    await expect(
      page.getByRole("link", { name: "گزارش حجم کار شما آماده است" }),
    ).toHaveCount(2);
    await page
      .getByRole("combobox", { name: "زبان", exact: true })
      .selectOption("en");
    const completion = page.getByRole("link", {
      name: "Your workload report is ready",
    });
    await expect(completion).toHaveCount(2);
    await completion.first().click();
    await expect(
      page.getByRole("heading", { name: "گزارش‌ها", exact: true }),
    ).toBeVisible();
    await prisma.workloadExport.updateMany({
      where: { organizationId: org.id, ownerId: user.id },
      data: { createdAt: new Date(Date.now() - 2 * 86_400_000) },
    });
    await page.goto(inbox);
    await expect(
      page.getByText("اعلانی وجود ندارد.", { exact: true }),
    ).toBeVisible();
    await page.goto("/review/" + org.id);
    await page.getByLabel("محدودهٔ بازبینی").selectOption("team");
    await expect(
      page.getByRole("region", { name: "بسته", exact: true }).getByText(title),
    ).toBeVisible();
    await click("گزارش همین پرونده");
    const caseRecord = await prisma.reviewCase.findFirstOrThrow({
      where: { organizationId: org.id, title },
    });
    for (const locale of ["fa", "en"]) {
      for (const format of ["pdf", "xlsx"]) {
        await detail
          .getByLabel("زبان خروجی پرونده / Case export language")
          .selectOption(locale);
        await detail
          .getByLabel("قالب خروجی پرونده / Case export format")
          .selectOption(format);
        const [created] = await Promise.all([
          page.waitForResponse(
            (response) =>
              response.request().method() === "POST" &&
              new URL(response.url()).pathname.endsWith("/reports/executions"),
          ),
          detail
            .getByRole("button", { name: "درخواست خروجی پرونده", exact: true })
            .click(),
        ]);
        expect(created.ok()).toBeTruthy();
        const { id } = await created.json();
        const job = await prisma.workloadExecution.findUniqueOrThrow({
          where: { id },
        });
        expect(job).toMatchObject({
          caseId: caseRecord.id,
          organizationId: org.id,
          ownerId: user.id,
          format,
          locale,
        });
        await runWorkloadExecution(prisma, job.id, job.generation);
        const ready = detail.getByRole("button", {
          name: "دریافت خروجی پرونده",
          exact: true,
        });
        await expect(ready).toBeVisible({ timeout: 15_000 });
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          ready.click(),
        ]);
        expect(download.suggestedFilename()).toBe("case." + format);
        const bytes = await readFile((await download.path())!);
        if (format === "pdf")
          expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
        else
          expect(bytes.subarray(0, 4)).toEqual(
            Buffer.from([0x50, 0x4b, 0x03, 0x04]),
          );
      }
    }
    expect(browserErrors).toEqual([]);
  } finally {
    await prisma.$disconnect();
  }
});
