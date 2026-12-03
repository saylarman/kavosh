import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createHmac, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { hashPassword } from "../../apps/api/src/identity/credentials";

test("an authenticated administrator manages teams, organizations and roles in the Persian workspace", async ({
  page,
}) => {
  test.setTimeout(120000);
  const connectionString = process.env.KAVOSH_TEST_DATABASE_URL;
  expect(connectionString).toBeTruthy();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  const id = randomUUID();
  const email = id + "@example.invalid";
  const password = "Synthetic browser test " + id;
  try {
    const passwordHash = await hashPassword(password);
    await db.$transaction(async (transaction) => {
      const org = await transaction.organization.create({
        data: { slug: id, name: "سازمان آزمایشی" },
      });
      const role = await transaction.role.create({
        data: { organizationId: org.id, name: "Manager" },
      });
      const user = await transaction.user.create({
        data: {
          email,
          passwordHash,
          verifiedAt: new Date(),
          platformAdmin: true,
        },
      });
      await transaction.permission.upsert({
        where: { key: "workspace.manage" },
        update: {},
        create: { key: "workspace.manage" },
      });
      await transaction.rolePermission.create({
        data: {
          organizationId: org.id,
          roleId: role.id,
          permissionKey: "workspace.manage",
        },
      });
      await transaction.membership.create({
        data: { organizationId: org.id, userId: user.id, roleId: role.id },
      });
    });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    await page.goto("/management");
    const initialOrganization = await db.organization.findUniqueOrThrow({
      where: { slug: id },
    });
    await page.goto("/reports/" + initialOrganization.id);
    await page.getByRole("button", { name: "نمایش گزارش" }).click();
    await expect(page.getByText("سررسید گذشته", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "ساخت فایل اکسل" }).click();
    await expect(
      page.getByRole("button", { name: "دریافت فایل اکسل" }),
    ).toBeVisible();
    await page.reload();
    const workbookDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "دریافت فایل اکسل" }).click();
    const workbook = await workbookDownload;
    expect(workbook.suggestedFilename()).toBe("workload.xlsx");
    expect((await readFile((await workbook.path())!)).subarray(0, 4)).toEqual(
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    );
    await page
      .getByLabel("نام گزارش", { exact: true })
      .fill("تنظیمات آزمایشی گزارش");
    await page.getByRole("button", { name: "ذخیرهٔ تنظیمات گزارش" }).click();
    await expect(
      page.getByRole("button", { name: "تنظیمات آزمایشی گزارش", exact: true }),
    ).toBeVisible();
    await page.reload();
    await page
      .getByRole("button", { name: "تنظیمات آزمایشی گزارش", exact: true })
      .click();
    await expect(page.getByText("سررسید گذشته", { exact: true })).toBeVisible();
    await page.goto("/storage/" + initialOrganization.id);
    await page.getByRole("button", { name: "اجرای بررسی خواندنی" }).click();
    await expect(
      page.getByText("رکورد فایلی ثبت نشده است.", { exact: true }),
    ).toBeVisible();
    await page.goto("/management");
    const team = "تیم آزمایشی " + id;
    await page.getByLabel("نام تیم").fill(team);
    await page.getByRole("button", { name: "ایجاد تیم" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "تیم ایجاد شد." }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("listitem").filter({ hasText: team }),
    ).toBeVisible();
    expect(
      await db.auditEvent.count({
        where: { action: "team.created", organization: { slug: id } },
      }),
    ).toBe(1);
    const renamedTeam = team + " ویرایش";
    const teamRow = page.getByRole("listitem").filter({ hasText: team });
    await teamRow.getByLabel("ویرایش نام تیم").fill(renamedTeam);
    await teamRow.getByRole("button", { name: "ذخیره نام تیم" }).click();
    await expect(
      page.getByRole("listitem").filter({ hasText: renamedTeam }),
    ).toBeVisible();
    const slug = "browser-" + id;
    await page.getByLabel("نام سازمان جدید").fill("سازمان جدید");
    await page.getByLabel("شناسه لاتین سازمان").fill(slug);
    await page.getByRole("button", { name: "ایجاد سازمان" }).click();
    await expect(page.getByLabel("نام فعلی سازمان")).toHaveValue("سازمان جدید");
    await page.getByLabel("نام فعلی سازمان").fill("سازمان ویرایش‌شده");
    await page.getByRole("button", { name: "ذخیره نام سازمان" }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "نام سازمان به‌روزرسانی شد." }),
    ).toBeVisible();
    await page.getByRole("button", { name: "نمایش اعضای سازمان" }).click();
    await page.getByLabel("نام نقش جدید").fill("نقش سفارشی");
    await page.getByRole("button", { name: "ایجاد نقش" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "نقش سازمانی ایجاد شد." }),
    ).toBeVisible();
    expect(
      await db.auditEvent.count({
        where: { action: "role.created", organization: { slug } },
      }),
    ).toBe(1);

    const reviewerEmail = "reviewer-" + id + "@example.invalid";
    const reviewerPassword = "Synthetic invited reviewer " + id;
    await page.getByLabel("ایمیل شخص دعوت‌شده").fill(reviewerEmail);
    await page.getByLabel("نقش دعوت‌نامه").selectOption({ label: "Reviewer" });
    await page.getByRole("button", { name: "ارسال دعوت‌نامه" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "ارسال انجام شد." }),
    ).toBeVisible();
    const directory = process.env.KAVOSH_TEST_MAIL_CAPTURE!;
    let token = "";
    await expect
      .poll(async () => {
        for (const name of await readdir(directory)) {
          const captured = JSON.parse(
            await readFile(join(directory, name), "utf8"),
          );
          if (
            captured.email === reviewerEmail &&
            captured.page === "invitation"
          )
            token = captured.token;
        }
        return token.length;
      })
      .toBe(43);

    const context = await page
      .context()
      .browser()!
      .newContext({ baseURL: new URL(page.url()).origin });
    try {
      const reviewer = await context.newPage();
      await reviewer.goto("/invitation#" + token);
      await reviewer
        .getByLabel("گذرواژه جدید برای فعال‌سازی یا بازیابی")
        .fill(reviewerPassword);
      await reviewer.getByRole("button", { name: "ادامه" }).click();
      await expect(reviewer.getByRole("status")).toContainText(
        "عملیات انجام شد",
      );
      async function submitLogin() {
        await reviewer.getByLabel("ایمیل").fill(reviewerEmail);
        await reviewer.getByLabel("گذرواژه").fill(reviewerPassword);
        await reviewer
          .getByRole("button", { name: "ورود", exact: true })
          .click();
      }
      await reviewer.getByRole("link", { name: "رفتن به ورود" }).click();
      await submitLogin();
      await reviewer.getByRole("link", { name: "امنیت حساب" }).click();
      await reviewer.getByLabel("گذرواژه فعلی").fill(reviewerPassword);
      await reviewer.getByRole("button", { name: "شروع ثبت عامل دوم" }).click();
      await expect(
        reviewer.getByRole("img", { name: "کد QR ثبت در برنامهٔ رمزساز" }),
      ).toBeVisible();
      const secret = await reviewer.locator("code").first().innerText();
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
      let bits = 0,
        accumulator = 0;
      const decoded = [];
      for (const character of secret) {
        accumulator = (accumulator << 5) | alphabet.indexOf(character);
        bits += 5;
        if (bits >= 8) {
          bits -= 8;
          decoded.push((accumulator >> bits) & 255);
        }
      }
      const block = Buffer.alloc(8);
      block.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
      const mac = createHmac("sha1", Buffer.from(decoded))
        .update(block)
        .digest();
      const code = String(
        (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
      await reviewer.getByLabel("رمز برنامه", { exact: true }).fill(code);
      await reviewer.getByRole("button", { name: "تأیید عامل دوم" }).click();
      const recoveryCodes = reviewer
        .getByRole("heading", { name: "کدهای بازیابی یک‌بارمصرف" })
        .locator("..")
        .locator("code");
      await expect(recoveryCodes).toHaveCount(8);
      const recovery = await recoveryCodes.first().innerText();
      await reviewer.getByRole("link", { name: "نشست‌های کاربری" }).click();
      await reviewer.getByRole("button", { name: "بررسی نشست موجود" }).click();
      reviewer.once("dialog", (dialog) => void dialog.accept());
      await reviewer.getByRole("button", { name: "خروج", exact: true }).click();
      await submitLogin();
      await reviewer.getByLabel("رمز برنامه یا کد بازیابی").fill(recovery);
      await reviewer.getByRole("button", { name: "ورود", exact: true }).click();
      await expect(
        reviewer.getByRole("button", { name: "خروج", exact: true }),
      ).toBeVisible();
      await reviewer.goto("/review");
      await reviewer.getByLabel("متن آزمون").fill("كِتاب‌خانه و #پایش");
      await reviewer
        .getByLabel("عبارت‌ها یا هشتگ‌ها، جداشده با ویرگول")
        .fill("کتاب خانه، #پایش");
      await reviewer.getByRole("button", { name: "آزمون قاعده" }).click();
      await expect(
        reviewer.getByRole("status").filter({ hasText: "قاعده منطبق شد." }),
      ).toBeVisible();
      await expect(
        reviewer.getByRole("list", { name: "عبارت‌های منطبق" }).locator("mark"),
      ).toHaveCount(2);
      await reviewer.getByLabel("نام قاعده").fill("قاعده آزمایشی");
      await reviewer.getByRole("button", { name: "ذخیره قاعدهٔ جدید" }).click();
      await expect(
        reviewer
          .getByRole("status")
          .filter({ hasText: "نسخهٔ قاعده ذخیره شد." }),
      ).toBeVisible();
      await reviewer.reload({ waitUntil: "domcontentloaded" });
      await expect(
        reviewer.getByRole("button", { name: /قاعده آزمایشی.*نسخه 1/u }),
      ).toBeVisible();

      const org = await db.organization.findUniqueOrThrow({ where: { slug } });
      const owner = await db.user.findUniqueOrThrow({ where: { email } });
      const connection = await db.socialConnection.create({
        data: {
          organizationId: org.id,
          ownerId: owner.id,
          provider: "TELEGRAM",
          externalId: "100",
          label: "browser_fixture_bot",
          visibility: "ORGANIZATION",
          encryptedCredential: "synthetic-unused",
        },
      });
      const source = await db.monitoringSource.create({
        data: {
          organizationId: org.id,
          ownerId: owner.id,
          connectionId: connection.id,
          provider: "TELEGRAM",
          identifier: "browser_fixture_channel",
          canonicalUrl: "https://t.me/browser_fixture_channel",
          visibility: "ORGANIZATION",
        },
      });
      const sourcePath = "/sources/" + org.id + "/" + source.id;
      await reviewer.goto(sourcePath);
      await expect(
        reviewer.getByRole("link", { name: "browser_fixture_channel" }),
      ).toBeVisible();
      await page.goto(sourcePath);
      await page.getByRole("button", { name: "تغییر دامنهٔ دسترسی" }).click();
      await page.getByLabel("دامنهٔ جدید").selectOption("PERSONAL");
      page.once("dialog", (dialog) => void dialog.accept());
      await page.getByRole("button", { name: "ذخیرهٔ دامنهٔ دسترسی" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "دامنهٔ دسترسی تغییر کرد." }),
      ).toBeVisible();
      await reviewer.reload({ waitUntil: "domcontentloaded" });
      await expect(reviewer.getByRole("main").getByRole("alert")).toContainText(
        "برای مشاهدهٔ این منبع دسترسی ندارید.",
      );
    } finally {
      await context.close();
    }
  } finally {
    await db.$disconnect();
  }
});

test("a reviewer creates and moves a case on the Persian board", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  const key = randomUUID();
  const email = key + "@example.invalid";
  const password = "Synthetic reviewer " + key;
  try {
    const passwordHash = await hashPassword(password);
    const organization = await db.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { slug: key, name: "بازبینی آزمایشی" },
      });
      const role = await tx.role.create({
        data: { organizationId: org.id, name: "Reviewer" },
      });
      const user = await tx.user.create({
        data: { email, passwordHash, verifiedAt: new Date() },
      });
      await tx.membership.create({
        data: { organizationId: org.id, userId: user.id, roleId: role.id },
      });
      return org;
    });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    await page.goto("/review/" + organization.id);
    const title = "پروندهٔ آزمایشی";
    await page.getByLabel("عنوان پرونده", { exact: true }).fill(title);
    await page
      .getByRole("button", { name: "ایجاد پرونده", exact: true })
      .click();
    const card = page
      .getByRole("region", { name: "جدید", exact: true })
      .getByRole("listitem")
      .filter({ hasText: title });
    await card.getByRole("button", { name: "اولویت‌بندی‌شده" }).click();
    const triaged = page
      .getByRole("region", { name: "اولویت‌بندی‌شده", exact: true })
      .getByText(title);
    await expect(triaged).toBeVisible();
    await page.reload();
    await expect(triaged).toBeVisible();
    await expect(page.getByText("پرونده‌های قابل دسترسی: ۱")).toBeVisible();
    const triagedCard = page
      .getByRole("region", { name: "اولویت‌بندی‌شده", exact: true })
      .getByRole("listitem")
      .filter({ hasText: title });
    await triagedCard
      .getByRole("button", { name: "وظایف", exact: true })
      .click();
    await triagedCard.getByLabel("عنوان وظیفه").fill("بررسی منبع");
    await triagedCard.getByRole("button", { name: "افزودن وظیفه" }).click();
    await triagedCard
      .getByRole("button", { name: "انجام وظیفه", exact: true })
      .click();
    await expect(triagedCard.getByText("انجام شد")).toBeVisible();
    await page.reload();
    await triagedCard
      .getByRole("button", { name: "وظایف", exact: true })
      .click();
    await expect(triagedCard.getByText("انجام شد")).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});

test("a reviewer saves deterministic analysis and loses access after source revocation", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  const key = randomUUID();
  const email = key + "@example.invalid";
  const password = "Synthetic analyst " + key;
  try {
    const passwordHash = await hashPassword(password);
    const fixture = await db.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { slug: key, name: "تحلیل آزمایشی" },
      });
      const role = await tx.role.create({
        data: { organizationId: org.id, name: "Reviewer" },
      });
      const user = await tx.user.create({
        data: { email, passwordHash, verifiedAt: new Date() },
      });
      const organizationId = org.id;
      const ownerId = user.id;
      await tx.membership.create({
        data: { organizationId, userId: ownerId, roleId: role.id },
      });
      const connection = await tx.socialConnection.create({
        data: {
          organizationId,
          ownerId,
          provider: "TELEGRAM",
          externalId: key,
          label: "Synthetic source",
          encryptedCredential: "fixture-not-used-by-test",
          visibility: "PERSONAL",
        },
      });
      const source = await tx.monitoringSource.create({
        data: {
          organizationId,
          ownerId,
          connectionId: connection.id,
          provider: "TELEGRAM",
          identifier: "synthetic",
          canonicalUrl: "https://t.me/synthetic",
          accessState: "AUTHORIZED",
        },
      });
      const content = await tx.collectedContent.create({
        data: {
          organizationId,
          sourceId: source.id,
          externalId: "1",
          firstObservedAt: new Date(),
        },
      });
      const version = await tx.contentVersion.create({
        data: {
          organizationId,
          contentId: content.id,
          digest: key,
          text: "کتاب کتاب #مطالعه",
          normalizedText: "کتاب کتاب #مطالعه",
        },
      });
      const observation = await tx.contentObservation.create({
        data: {
          organizationId,
          contentId: content.id,
          versionId: version.id,
          observationKey: key,
          observedAt: new Date(),
        },
      });
      return {
        organizationId,
        sourceId: source.id,
        observationId: observation.id,
      };
    });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    await page.goto(
      "/intelligence/" +
        fixture.organizationId +
        "/observations/" +
        fixture.observationId,
    );
    await page.getByRole("button", { name: "افزودن تحلیل قطعی به صف" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "اجرای صف: در صف" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("status").filter({ hasText: "اجرای صف: در صف" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "لغو اجرای صف" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "اجرای صف: لغو شد" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "ثبت نتیجهٔ تحلیل" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "زمان ثبت" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("status").filter({ hasText: "زمان ثبت" }),
    ).toBeVisible();
    await expect(page.getByText("#مطالعه", { exact: true })).toBeVisible();
    const analysisUrl = page.url();
    await page.goto(
      "/review/" +
        fixture.organizationId +
        "?observation=" +
        fixture.observationId,
    );
    await page
      .getByLabel("عنوان پرونده", { exact: true })
      .fill("پروندهٔ تصویر آزمایشی");
    await page
      .getByRole("button", { name: "ایجاد پرونده برای مشاهده", exact: true })
      .click();
    await page
      .getByRole("button", { name: "تیم و شواهد", exact: true })
      .click();
    await page.getByLabel("شناسهٔ مشاهدهٔ مبنا").fill(fixture.observationId);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=",
      "base64",
    );
    await page.getByLabel("تصویر شاهد", { exact: true }).setInputFiles({
      name: "fixture.png",
      mimeType: "image/png",
      buffer: png,
    });
    await page
      .getByRole("button", { name: "بارگذاری تصویر شاهد", exact: true })
      .click();
    await expect(page.getByText("fixture.png", { exact: true })).toBeVisible();
    await page.reload();
    await page
      .getByRole("button", { name: "تیم و شواهد", exact: true })
      .click();
    await page.getByRole("button", { name: "پیش‌نمایش", exact: true }).click();
    await expect(
      page.getByRole("img", { name: "پیش‌نمایش شاهد" }),
    ).toBeVisible();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "دانلود", exact: true }).click();
    expect((await downloaded).suggestedFilename()).toBe("fixture.png");
    page.once("dialog", (dialog) => void dialog.accept());
    await page
      .getByRole("button", { name: "جداسازی شاهد", exact: true })
      .click();
    await expect(page.getByText("fixture.png", { exact: true })).toHaveCount(0);
    await page.goto(analysisUrl);
    await db.monitoringSource.update({
      where: { id: fixture.sourceId },
      data: { accessState: "ACCESS_DENIED" },
    });
    await page.reload();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "مشاهده در دسترس نیست",
    );
    await expect(page.getByText("#مطالعه", { exact: true })).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

test("an organization administrator configures the AI provider without exposing its key", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  const key = randomUUID();
  const email = key + "@example.invalid";
  const password = "Synthetic AI administrator " + key;
  try {
    const passwordHash = await hashPassword(password);
    const organization = await db.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { slug: key, name: "تنظیمات آزمایشی" },
      });
      const role = await tx.role.create({
        data: { organizationId: org.id, name: "Manager" },
      });
      const user = await tx.user.create({
        data: { email, passwordHash, verifiedAt: new Date() },
      });
      await tx.permission.upsert({
        where: { key: "workspace.manage" },
        create: { key: "workspace.manage" },
        update: {},
      });
      await tx.rolePermission.create({
        data: {
          organizationId: org.id,
          roleId: role.id,
          permissionKey: "workspace.manage",
        },
      });
      await tx.membership.create({
        data: { organizationId: org.id, roleId: role.id, userId: user.id },
      });
      return org;
    });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    await page.goto("/intelligence/" + organization.id + "/provider");
    await page.getByLabel("شناسهٔ مدل").fill("fixture-model");
    await page.getByLabel("کلید API").fill("browser-fixture-key");
    await page.getByLabel("فعال‌سازی برای سازمان").check();
    await page.getByLabel("گذرواژهٔ حساب کاوش").fill(password);
    await page.getByRole("button", { name: "ذخیرهٔ تنظیمات" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "تنظیمات ذخیره شد" }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("شناسهٔ مدل")).toHaveValue("fixture-model");
    await expect(page.getByLabel("فعال‌سازی برای سازمان")).toBeChecked();
    await expect(page.getByLabel("کلید جدید")).toHaveValue("");
  } finally {
    await db.$disconnect();
  }
});

test("an organization administrator saves a token budget in Persian and reads it in English", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  const key = randomUUID();
  const email = key + "@example.invalid";
  const password = "Synthetic budget administrator " + key;
  try {
    const passwordHash = await hashPassword(password);
    const organization = await db.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { slug: key, name: "بودجهٔ آزمایشی" },
      });
      const role = await tx.role.create({
        data: { organizationId: org.id, name: "Manager" },
      });
      const user = await tx.user.create({
        data: { email, passwordHash, verifiedAt: new Date() },
      });
      await tx.permission.upsert({
        where: { key: "workspace.manage" },
        create: { key: "workspace.manage" },
        update: {},
      });
      await tx.rolePermission.create({
        data: {
          organizationId: org.id,
          roleId: role.id,
          permissionKey: "workspace.manage",
        },
      });
      await tx.membership.create({
        data: { organizationId: org.id, roleId: role.id, userId: user.id },
      });
      return org;
    });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    await page.goto("/intelligence/" + organization.id + "/budget");
    await page.getByLabel("سقف روزانهٔ توکن").fill("1000");
    await page.getByLabel("سقف ماهانهٔ توکن").fill("20000");
    await page.getByRole("button", { name: "ذخیره", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "بودجه ذخیره شد" }),
    ).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.getByLabel("Daily token limit")).toHaveValue("1000");
    await expect(page.getByLabel("Monthly token limit")).toHaveValue("20000");
  } finally {
    await db.$disconnect();
  }
});

test("a reviewer receives and archives a case assignment notification", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  const key = randomUUID();
  const ownerEmail = "owner-" + key + "@example.invalid";
  const reviewerEmail = "reviewer-" + key + "@example.invalid";
  const password = "Synthetic notification account " + key;
  try {
    const passwordHash = await hashPassword(password);
    const organization = await db.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { slug: key, name: "اعلان آزمایشی" },
      });
      const role = await tx.role.create({
        data: { organizationId: org.id, name: "Reviewer" },
      });
      const users = await tx.user.createManyAndReturn({
        data: [ownerEmail, reviewerEmail].map((email) => ({
          email,
          passwordHash,
          verifiedAt: new Date(),
        })),
      });
      await tx.membership.createMany({
        data: users.map((user) => ({
          organizationId: org.id,
          roleId: role.id,
          userId: user.id,
        })),
      });
      return org;
    });
    async function signIn(email: string) {
      await page.goto("/sessions");
      await page.getByLabel("ایمیل").fill(email);
      await page.getByLabel("گذرواژه").fill(password);
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "خروج", exact: true }),
      ).toBeVisible();
    }
    await signIn(ownerEmail);
    await page.goto("/review/" + organization.id);
    await page.getByLabel("عنوان پرونده", { exact: true }).fill("پروندهٔ اعلان");
    await page
      .getByRole("button", { name: "ایجاد پرونده", exact: true })
      .click();
    await page
      .getByRole("button", { name: "تخصیص بازبین", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "بازبین", exact: true })
      .selectOption({ label: reviewerEmail });
    const assigned = page.waitForResponse(
      (response) =>
        response.url().endsWith("/assignee") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "ثبت تخصیص", exact: true }).click();
    expect((await assigned).ok()).toBe(true);
    await page.context().clearCookies();
    await signIn(reviewerEmail);
    await page.goto("/notifications/" + organization.id);
    await expect(page.getByText("خوانده‌نشده: ۱")).toBeVisible();
    await page
      .getByRole("button", { name: "علامت خوانده‌شده", exact: true })
      .click();
    await expect(page.getByText("خوانده‌نشده: ۰")).toBeVisible();
    await page.getByRole("button", { name: "بایگانی", exact: true }).click();
    await expect(page.getByText("اعلانی وجود ندارد.")).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});

test("an owner assigns a team from the Persian review board and sees the assignment after reload", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  const key = randomUUID();
  const email = key + "@example.invalid";
  const password = "Synthetic team reviewer " + key;
  try {
    const passwordHash = await hashPassword(password);
    const organization = await db.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { slug: key, name: "فضای بازبینی تیمی" },
      });
      const role = await tx.role.create({
        data: { organizationId: org.id, name: "Reviewer" },
      });
      const user = await tx.user.create({
        data: { email, passwordHash, verifiedAt: new Date() },
      });
      await tx.membership.create({
        data: { organizationId: org.id, roleId: role.id, userId: user.id },
      });
      const team = await tx.team.create({
        data: { organizationId: org.id, name: "تیم بازبینی" },
      });
      await tx.teamMembership.create({
        data: {
          organizationId: org.id,
          teamId: team.id,
          roleId: role.id,
          userId: user.id,
        },
      });
      return org;
    });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    await page.goto("/review/" + organization.id);
    await page
      .getByLabel("عنوان پرونده", { exact: true })
      .fill("پروندهٔ بررسی تیمی");
    await page
      .getByRole("button", { name: "ایجاد پرونده", exact: true })
      .click();
    await page
      .getByRole("button", { name: "ویرایش عنوان", exact: true })
      .click();
    await page
      .getByLabel("عنوان جدید پرونده", { exact: true })
      .fill("پروندهٔ مشترک تیم");
    await page
      .getByRole("button", { name: "ذخیرهٔ عنوان", exact: true })
      .click();
    await expect(
      page.getByText("پروندهٔ مشترک تیم", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "تیم و شواهد", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "تیم پرونده", exact: true })
      .selectOption({ label: "تیم بازبینی" });
    await page.getByLabel("دلیل تخصیص").fill("این تیم پرونده را بررسی می‌کند");
    await page
      .getByRole("button", { name: "ثبت تیم پرونده", exact: true })
      .click();
    await expect(
      page.getByText("این تیم پرونده را بررسی می‌کند", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("پروندهٔ مشترک تیم", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "تیم و شواهد", exact: true })
      .click();
    await expect(
      page.getByText("این تیم پرونده را بررسی می‌کند", { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("combobox", { name: "تیم پرونده", exact: true })
        .locator("option:checked"),
    ).toHaveText("تیم بازبینی");
    const search = page.getByRole("searchbox", {
      name: "جست‌وجو در عنوان پرونده",
    });
    const submit = page.getByRole("button", { name: "جست‌وجو", exact: true });
    await search.fill("عبارت ناموجود");
    await submit.click();
    await expect(page.getByText("پرونده‌ای یافت نشد.")).toBeVisible();
    await search.fill("مشترک");
    await submit.click();
    await expect(
      page.getByText("پروندهٔ مشترک تیم", { exact: true }),
    ).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});
