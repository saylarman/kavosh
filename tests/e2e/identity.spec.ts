import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createHmac, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { hashPassword } from "../../apps/api/src/identity/credentials";
import { FilesystemStorage } from "../../packages/storage/filesystem";

const browserDiagnostics = new WeakMap<object, string[]>();

test.beforeEach(({ page }) => {
  const issues: string[] = [];
  browserDiagnostics.set(page, issues);
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (message) => {
    if (
      /Encountered two children with the same key|Each child in a list should have a unique|Hydration failed|Maximum update depth/u.test(
        message.text(),
      )
    ) {
      issues.push(message.text());
    }
  });
});

test.afterEach(({ page }) => {
  expect(
    browserDiagnostics.get(page),
    "Unexpected browser diagnostics",
  ).toEqual([]);
});

test("account recovery removes the fragment and redeems a one-time email link", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  const email = "reset-" + randomUUID() + "@example.invalid";
  const previous = "Previous synthetic browser password";
  const replacement = "Replacement synthetic browser password";
  try {
    await db.user.create({
      data: {
        email,
        passwordHash: await hashPassword(previous),
        verifiedAt: new Date(),
      },
    });
    await page.goto("/account-action#invalid");
    const account = page.getByRole("main");
    await expect(account.getByRole("alert")).toHaveText(
      "ساختار پیوند معتبر نیست.",
    );
    await expect(page).toHaveURL(/\/account-action$/u);
    await page.getByLabel("زبان", { exact: true }).selectOption("en");
    await expect(account.getByRole("alert")).toHaveText(
      "The link format is invalid.",
    );
    await expect(page.getByRole("main")).toHaveAttribute("dir", "ltr");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText(
      "If eligible, the account will receive an email.",
    );
    const directory = process.env.KAVOSH_TEST_MAIL_CAPTURE!;
    let token = "";
    await expect
      .poll(async () => {
        for (const name of await readdir(directory)) {
          const message = JSON.parse(
            await readFile(join(directory, name), "utf8"),
          );
          if (message.email === email && message.page === "account-action")
            token = message.token;
        }
        return token.length;
      })
      .toBe(43);

    await page.goto("/account-action#" + token);
    await expect(page).toHaveURL(/\/account-action$/u);
    await page
      .getByLabel("New password for activation or reset")
      .fill(replacement);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Action completed");
    await page.goto("/sessions");
    await page.goto("/account-action#" + token);
    await page
      .getByLabel("گذرواژه جدید برای فعال‌سازی یا بازیابی")
      .fill(replacement);
    await page.getByRole("button", { name: "ادامه", exact: true }).click();
    await expect(account.getByRole("alert")).toContainText("درخواست انجام نشد");
    await page.getByRole("link", { name: "رفتن به ورود" }).click();
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(replacement);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});

test("a reviewer persists and pauses a report schedule across reload", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId } = await signInStorageManager(db, page);
    const schedulesApi = "**/reports/schedules";
    await page.route(schedulesApi, (route) =>
      route.fulfill({ status: 503, body: "" }),
    );
    await page.goto("/reports/" + organizationId);
    const schedules = page.getByRole("region", { name: "زمان‌بندی گزارش‌ها" });
    await expect(schedules.getByRole("alert")).toBeVisible();
    await page.unroute(schedulesApi);
    await schedules.getByRole("button", { name: "بارگیری دوباره" }).click();
    await schedules.getByRole("button", { name: "افزودن زمان‌بندی" }).click();
    await schedules
      .getByLabel("نام", { exact: true })
      .fill("زمان‌بندی آزمایشی");
    await schedules.getByLabel("منطقهٔ زمانی IANA").fill("Asia/Tehran");
    await schedules.getByLabel("ساعت محلی").fill("08:00");
    await schedules.getByRole("button", { name: "ذخیرهٔ زمان‌بندی" }).click();
    const schedule = schedules
      .getByRole("listitem")
      .filter({ hasText: "زمان‌بندی آزمایشی" });
    await expect(schedule).toBeVisible();
    await page.reload();
    await schedule.getByRole("button", { name: "توقف موقت" }).click();
    await expect(
      schedule.getByRole("button", { name: "فعال‌سازی", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      schedule.getByRole("button", { name: "فعال‌سازی", exact: true }),
    ).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});

test("a report recipient consents privately and observes schedule-owner revocation", async ({
  page,
  browser,
  baseURL,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  const recipientContext = await browser.newContext({ baseURL });
  try {
    const { organizationId } = await signInStorageManager(db, page);
    const identity = randomUUID();
    const email = identity + "@example.invalid";
    const password = "Synthetic report recipient " + identity;
    const role = await db.role.create({
      data: { organizationId, name: "Report recipient" },
    });
    const recipient = await db.user.create({
      data: {
        email,
        passwordHash: await hashPassword(password),
        verifiedAt: new Date(),
      },
    });
    await db.membership.create({
      data: { organizationId, roleId: role.id, userId: recipient.id },
    });
    const reportPath = "/reports/" + organizationId;
    const privateName = "زمان‌بندی خصوصی مالک";
    await page.goto(reportPath);
    const schedules = page.getByRole("region", { name: "زمان‌بندی گزارش‌ها" });
    await schedules.getByRole("button", { name: "افزودن زمان‌بندی" }).click();
    await schedules.getByLabel("نام", { exact: true }).fill(privateName);
    await schedules.getByLabel("منطقهٔ زمانی IANA").fill("Asia/Tehran");
    await schedules.getByLabel("ساعت محلی").fill("08:00");
    await schedules.getByRole("button", { name: "ذخیرهٔ زمان‌بندی" }).click();
    const ownerOffers = page.getByRole("region", {
      name: "گیرندگان گزارش زمان‌بندی‌شده",
    });
    await ownerOffers.getByLabel("ایمیل عضو").fill(email);
    await ownerOffers.getByRole("button", { name: "پیشنهاد دسترسی" }).click();
    await expect(ownerOffers.getByText("در انتظار پذیرش")).toBeVisible();

    const recipientPage = await recipientContext.newPage();
    await recipientPage.goto("/sessions");
    await recipientPage.getByLabel("ایمیل").fill(email);
    await recipientPage.getByLabel("گذرواژه").fill(password);
    await recipientPage
      .getByRole("button", { name: "ورود", exact: true })
      .click();
    await expect(
      recipientPage.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    await recipientPage.goto(reportPath);
    const incoming = recipientPage.getByRole("region", {
      name: "گیرندگان گزارش زمان‌بندی‌شده",
    });
    await incoming.getByRole("button", { name: "پذیرش", exact: true }).click();
    await expect(incoming.getByText("پذیرفته‌شده")).toBeVisible();
    await expect(recipientPage.getByText(privateName)).toHaveCount(0);

    await page.reload();
    await expect(ownerOffers.getByText("پذیرفته‌شده")).toBeVisible();
    await ownerOffers.getByRole("button", { name: "لغو دسترسی" }).click();
    await expect(ownerOffers.getByText("لغوشده")).toBeVisible();
    await recipientPage.reload();
    await expect(incoming.getByText("لغوشده")).toBeVisible();
    await expect(incoming.getByRole("button", { name: "پذیرش" })).toHaveCount(
      0,
    );
  } finally {
    await recipientContext.close();
    await db.$disconnect();
  }
});

test("a reviewer applies saved terms and inspects scoped automatic analysis", async ({
  page,
}, testInfo) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const connection = await db.socialConnection.create({
      data: {
        organizationId,
        ownerId,
        provider: "TELEGRAM",
        label: "Synthetic recommendations",
        visibility: "PERSONAL",
        externalId: randomUUID(),
        encryptedCredential: "synthetic-envelope",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        organizationId,
        ownerId,
        connectionId: connection.id,
        provider: "TELEGRAM",
        identifier: "recommendation_fixture",
        externalSourceId: "-10023456",
        canonicalUrl: "https://t.me/recommendation_fixture",
        accessState: "AUTHORIZED",
      },
    });
    const editorPath =
      "/api/v1/organizations/" + organizationId + "/saved-rules";
    const ruleResponse = await page.request.post(editorPath, {
      headers: { origin: new URL(page.url()).origin },
      data: {
        name: "Synthetic personal rule",
        rule: { kind: "term", value: "رصد", exact: true },
      },
    });
    expect(ruleResponse.ok()).toBe(true);
    const rule = await ruleResponse.json();
    const topicResponse = await page.request.post(editorPath + "/topics", {
      headers: { origin: new URL(page.url()).origin },
      data: { name: "Synthetic personal topic", visibility: "PERSONAL" },
    });
    expect(topicResponse.ok()).toBe(true);
    const topic = await topicResponse.json();
    const now = new Date();
    for (const index of [1, 2]) {
      const content = await db.collectedContent.create({
        data: {
          organizationId,
          sourceId: source.id,
          externalId: "recommendation-fixture-" + index,
          firstObservedAt: now,
        },
      });
      const version = await db.contentVersion.create({
        data: {
          organizationId,
          contentId: content.id,
          digest: randomUUID(),
          text: "رصد فراگیر #پیگیری",
          normalizedText: "رصد فراگیر #پیگیری",
        },
      });
      const observation = await db.contentObservation.create({
        data: {
          organizationId,
          contentId: content.id,
          versionId: version.id,
          observedAt: now,
          observationKey: randomUUID(),
        },
      });
      await db.observationMatch.create({
        data: {
          organizationId,
          observationId: observation.id,
          ruleId: rule.id,
          version: 1,
          spans: [],
        },
      });
    }

    await page.goto("/sources/" + organizationId + "/" + source.id);
    await page.getByRole("tab", { name: "پیشنهادها" }).click();
    const terms = page.getByRole("region", {
      name: "عبارت‌ها و هشتگ‌های پیشنهادی",
    });
    await terms.getByRole("button", { name: "یافتن عبارت‌های مرتبط" }).click();
    const suggestion = terms.getByRole("listitem").filter({
      has: page.getByText("فراگیر", { exact: true }),
    });
    await suggestion
      .getByRole("button", { name: "الزام این عبارت در قاعده" })
      .click();
    await suggestion.getByRole("combobox").selectOption(rule.id);
    await suggestion
      .getByRole("button", { name: "ثبت نسخهٔ جدید قاعده" })
      .click();
    await expect(suggestion.getByText("در قاعده اعمال شد")).toBeVisible();
    expect(
      await db.matchingRuleVersion.count({ where: { ruleId: rule.id } }),
    ).toBe(2);
    const topicSuggestion = terms.getByRole("listitem").filter({
      has: page.getByText(/^#?پیگیری$/u),
    });
    await topicSuggestion
      .getByRole("button", { name: "افزودن عبارت به موضوع" })
      .click();
    await topicSuggestion.getByRole("combobox").selectOption(topic.id);
    await topicSuggestion
      .getByLabel("نام قاعدهٔ جدید")
      .fill("Synthetic suggested topic rule");
    await topicSuggestion
      .getByRole("button", { name: "ساخت قاعدهٔ شخصی برای موضوع" })
      .click();
    await expect(topicSuggestion.getByText("در قاعده اعمال شد")).toBeVisible();
    expect(
      await db.matchingRule.findFirst({
        where: { organizationId, name: "Synthetic suggested topic rule" },
        select: { topicId: true, currentVersion: true },
      }),
    ).toEqual({ topicId: topic.id, currentVersion: 1 });
    await page.reload();
    await page.getByRole("tab", { name: "پیشنهادها" }).click();
    await terms.getByRole("button", { name: "تاریخچهٔ پیشنهادها" }).click();
    await expect(suggestion.getByText("در قاعده اعمال شد")).toBeVisible();
    await expect(topicSuggestion.getByText("در قاعده اعمال شد")).toBeVisible();

    const observation = await db.contentObservation.findFirstOrThrow({
      where: { organizationId, version: { content: { sourceId: source.id } } },
      select: { id: true },
    });
    await db.analysisRun.create({
      data: {
        organizationId,
        observationId: observation.id,
        actorId: ownerId,
        automaticPolicyVersion: 1,
      },
    });
    await page.goto("/intelligence/" + organizationId);
    const activity = page.getByRole("region", {
      name: "فعالیت تحلیل خودکار من در ۳۰ روز گذشته",
    });
    const loadActivity = activity.getByRole("button", {
      name: "دریافت فعالیت",
    });
    await loadActivity.click();
    await expect(
      activity.getByRole("row", { name: /قطعی محلی.*در صف/u }),
    ).toBeVisible();
    await expect(
      activity.getByRole("link", { name: "باز کردن مشاهده" }),
    ).toHaveAttribute(
      "href",
      "/intelligence/" + organizationId + "/observations/" + observation.id,
    );
    if (process.env.KAVOSH_CAPTURE_UI_EVIDENCE === "1")
      await activity.screenshot({
        path: testInfo.outputPath("automatic-analysis-activity-fa.png"),
      });
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "UNVERIFIED" },
    });
    await loadActivity.click();
    await expect(
      activity.getByText("اجرای خودکار مجازی در این بازه ثبت نشده است."),
    ).toBeVisible();
    await expect(
      activity.getByRole("link", { name: "باز کردن مشاهده" }),
    ).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

test("an organization manager binds a Persian topic to a source rule", async ({
  page,
}, testInfo) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const connection = await db.socialConnection.create({
      data: {
        organizationId,
        ownerId,
        provider: "TELEGRAM",
        label: "Topic fixture",
        visibility: "PERSONAL",
        externalId: randomUUID(),
        encryptedCredential: "synthetic-envelope",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        organizationId,
        ownerId,
        connectionId: connection.id,
        provider: "TELEGRAM",
        identifier: "topic_fixture",
        externalSourceId: "-10012345",
        canonicalUrl: "https://t.me/topic_fixture",
        accessState: "AUTHORIZED",
      },
    });
    await page.goto("/management");
    const editor = page.getByRole("region", { name: "آزمون قاعدهٔ تطبیق" });
    await editor.getByText("موضوع‌ها", { exact: true }).click();
    await editor.getByLabel("نام موضوع جدید").fill("موضوع آزمایشی");
    await editor.getByRole("button", { name: "ایجاد موضوع" }).click();
    await expect(editor.getByText("موضوع ایجاد شد.")).toBeVisible();
    await editor
      .getByRole("button", { name: "آمار موضوع", exact: true })
      .click();
    const topicStatistics = editor.getByRole("region", { name: "آمار موضوع" });
    const trend = editor.getByRole("region", { name: "روند موضوع" });
    const firstBound = trend.locator("time").first();
    const currentStart = await firstBound.getAttribute("datetime");
    await trend.getByRole("checkbox", { name: "نمایش دورهٔ قبلی" }).check();
    await expect(firstBound).not.toHaveAttribute("datetime", currentStart!);
    const filteredTrend = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/trend") &&
        new URL(response.url()).searchParams.get("network") === "TELEGRAM",
    );
    await trend.getByLabel("شبکهٔ روند").selectOption("TELEGRAM");
    expect((await filteredTrend).ok()).toBe(true);
    await expect(
      editor.getByRole("region", { name: "رتبه‌بندی موضوع" }),
    ).toBeVisible();
    await expect(
      editor.getByRole("heading", { name: "فراوانی موضوع", exact: true }),
    ).toBeVisible();
    await expect(
      editor.getByRole("region", { name: "روند موضوع" }),
    ).toBeVisible();
    await expect(
      topicStatistics.getByText("مشاهده‌های منطبق", { exact: true }),
    ).toBeVisible();
    await expect(
      topicStatistics.getByRole("definition").filter({ hasText: "۰" }),
    ).toHaveCount(2);
    await editor
      .getByRole("combobox", { name: "دامنهٔ قاعدهٔ جدید" })
      .selectOption("ORGANIZATION");
    await editor
      .getByRole("combobox", { name: "منبع قاعدهٔ مشترک" })
      .selectOption(source.id);
    await editor
      .getByRole("combobox", { name: "موضوع", exact: true })
      .selectOption({ label: "موضوع آزمایشی" });
    await editor
      .getByLabel("نام قاعده", { exact: true })
      .fill("قاعده آزمایشی موضوع");
    await editor
      .getByLabel("عبارت‌ها یا هشتگ‌ها، جداشده با ویرگول")
      .fill("کاوش");
    await editor.getByRole("button", { name: "ذخیره قاعدهٔ جدید" }).click();
    await expect(editor.getByText("نسخهٔ قاعده ذخیره شد.")).toBeVisible();
    const rankedRule = await db.matchingRule.findFirstOrThrow({
      where: { organizationId, name: "قاعده آزمایشی موضوع" },
    });
    const observedAt = new Date(Date.now() - 86_400_000);
    const rankedContent = await db.collectedContent.create({
      data: {
        organizationId,
        sourceId: source.id,
        externalId: randomUUID(),
        firstObservedAt: observedAt,
      },
    });
    const rankedVersion = await db.contentVersion.create({
      data: {
        organizationId,
        contentId: rankedContent.id,
        digest: randomUUID(),
        text: "کاوش آزمایشی",
        normalizedText: "کاوش آزمایشی",
      },
    });
    const rankedObservation = await db.contentObservation.create({
      data: {
        organizationId,
        contentId: rankedContent.id,
        versionId: rankedVersion.id,
        observedAt,
        observationKey: randomUUID(),
        views: 0n,
      },
    });
    await db.observationMatch.create({
      data: {
        organizationId,
        observationId: rankedObservation.id,
        ruleId: rankedRule.id,
        version: rankedRule.currentVersion,
        spans: [],
      },
    });
    await page.reload();
    await expect(
      editor.getByRole("listitem").filter({ hasText: "قاعده آزمایشی موضوع" }),
    ).toContainText("موضوع آزمایشی");
    await editor.getByText("موضوع‌ها", { exact: true }).click();
    await editor
      .getByRole("button", { name: "آمار موضوع", exact: true })
      .click();
    const frequencyPanel = editor.getByRole("region", {
      name: "فراوانی موضوع",
    });
    const dayOfEvidence = observedAt.toISOString().slice(0, 10);
    await frequencyPanel
      .getByLabel("مشاهده از (UTC)", { exact: true })
      .fill(dayOfEvidence);
    await frequencyPanel
      .getByLabel("مشاهده تا (UTC)", { exact: true })
      .fill(dayOfEvidence);
    await frequencyPanel
      .getByRole("button", { name: /اعمال (تاریخ‌ها|فیلترها)/u })
      .click();
    await frequencyPanel
      .getByRole("button", { name: "کاوش · شواهد عبارت", exact: true })
      .click();
    const expressionEvidence = frequencyPanel.getByRole("region", {
      name: "شواهد عبارت",
    });
    await expect(
      expressionEvidence.getByText("کاوش آزمایشی", { exact: true }),
    ).toBeVisible();
    await expect(
      expressionEvidence.getByText("تاریخ انتشار ناموجود"),
    ).toBeVisible();
    const drillDown = await expressionEvidence
      .getByRole("link", { name: "نمایش مشاهده در بایگانی" })
      .getAttribute("href");
    const rankedEvidence = await expressionEvidence
      .getByRole("link", { name: "نمایش شواهد رتبه‌بندی در بایگانی" })
      .getAttribute("href");
    const archivePage = await page.context().newPage();
    try {
      await archivePage.setViewportSize({ width: 390, height: 844 });
      await archivePage.goto(rankedEvidence!);
      const analyticalArchive = archivePage.getByRole("region", {
        name: "مشاهده‌های اخیر",
      });
      await expect(analyticalArchive).toHaveAttribute("dir", "rtl");
      await expect(
        analyticalArchive.getByText("کاوش آزمایشی", { exact: true }),
      ).toBeVisible();
      await expect(
        analyticalArchive.getByText("محدودهٔ شواهد تحلیلی اعمال شده است."),
      ).toBeVisible();
      expect(new URL(archivePage.url()).searchParams.has("observation")).toBe(
        false,
      );
      await analyticalArchive
        .getByLabel("نام جست‌وجو", { exact: true })
        .fill("جست‌وجوی رتبه‌بندی آزمایشی");
      await analyticalArchive
        .getByRole("button", { name: "ذخیرهٔ جست‌وجوی فعلی" })
        .click();
      const savedRanking = analyticalArchive.getByRole("button", {
        name: "جست‌وجوی رتبه‌بندی آزمایشی",
        exact: true,
      });
      await expect(savedRanking).toBeVisible();
      await archivePage.goto("/review?organization=" + organizationId);
      await savedRanking.click();
      await expect(
        analyticalArchive.getByText("محدودهٔ شواهد تحلیلی اعمال شده است."),
      ).toBeVisible();
      await expect(
        analyticalArchive.getByText("کاوش آزمایشی", { exact: true }),
      ).toBeVisible();
      await archivePage.goto(drillDown!);
      await expect(
        analyticalArchive.getByText("کاوش آزمایشی", { exact: true }),
      ).toBeVisible();
      const filters = analyticalArchive.getByRole("group", {
        name: "فیلترهای بایگانی",
      });
      expect(await archivePage.evaluate(() => innerWidth)).toBe(390);
      expect(
        await filters.evaluate(
          (element) => element.getBoundingClientRect().width,
        ),
      ).toBeLessThanOrEqual(390);
      const filterPositions = () =>
        filters.locator("label").evaluateAll((fields) =>
          fields.slice(0, 2).map((field) => {
            const { x, y } = field.getBoundingClientRect();
            return { x, y };
          }),
        );
      await expect
        .poll(async () => {
          const [sourceFilter, topicFilter] = await filterPositions();
          return (
            sourceFilter.x === topicFilter.x && sourceFilter.y < topicFilter.y
          );
        })
        .toBe(true);
      await archivePage.setViewportSize({ width: 1280, height: 720 });
      await expect
        .poll(async () => {
          const [sourceFilter, topicFilter] = await filterPositions();
          return (
            sourceFilter.x !== topicFilter.x && sourceFilter.y === topicFilter.y
          );
        })
        .toBe(true);
      if (process.env.KAVOSH_CAPTURE_UI_EVIDENCE === "1")
        await analyticalArchive.screenshot({
          path: testInfo.outputPath("topic-evidence-archive-fa.png"),
        });
      const englishLink = new URL(drillDown!, page.url());
      englishLink.searchParams.set("language", "en");
      await archivePage.goto(englishLink.toString());
      const englishArchive = archivePage.getByRole("region", {
        name: "Recent observations",
      });
      await expect(englishArchive).toHaveAttribute("dir", "ltr");
      await expect(
        englishArchive.getByText("کاوش آزمایشی", { exact: true }),
      ).toBeVisible();
      if (process.env.KAVOSH_CAPTURE_UI_EVIDENCE === "1")
        await englishArchive.screenshot({
          path: testInfo.outputPath("topic-evidence-archive-en.png"),
        });
    } finally {
      await archivePage.close();
    }

    await expect(
      frequencyPanel.getByRole("columnheader", { name: "تکرار در دورهٔ قبلی" }),
    ).toBeVisible();
    await frequencyPanel
      .getByRole("checkbox", { name: "نمایش رتبه‌های دورهٔ قبلی" })
      .check();
    await expect(
      frequencyPanel.getByText(
        "کلیدواژه‌ها · عبارتی در این بازه ثبت نشده است.",
      ),
    ).toBeVisible();
    const topicRanking = editor.getByRole("region", {
      name: "رتبه‌بندی موضوع",
    });
    await topicRanking
      .getByText("محبوبیت بر اساس آخرین مشاهدهٔ هر مطلب", { exact: true })
      .click();
    await expect(
      topicRanking.getByText("۰ · ۱ مطلب دارای سنجه", { exact: true }),
    ).toBeVisible();
    await expect(
      topicRanking.getByText("ناموجود", { exact: true }),
    ).toBeVisible();
    await topicRanking
      .getByText("سیاست رتبه‌بندی موضوع", { exact: true })
      .click();
    await topicRanking
      .getByLabel("وزن · مطالب یکتا", { exact: true })
      .last()
      .fill("5");
    const publishedPolicy = page.waitForResponse(
      (response) =>
        response.url().endsWith("/ranking-policies") &&
        response.request().method() === "POST",
    );
    await topicRanking
      .getByRole("button", { name: "انتشار نسخهٔ جدید" })
      .click();
    const policyResponse = await publishedPolicy;
    expect(policyResponse.status()).toBe(201);
    const policy = await db.rankingPolicyVersion.findFirstOrThrow({
      where: { organizationId, topicId: { not: null }, posts: 5 },
      select: { version: true, topicId: true },
    });
    const evaluationIds: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const saved = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith("/ranking-evaluations") &&
          new URL(response.url()).searchParams.has("topicId") &&
          response.request().method() === "POST",
      );
      await topicRanking
        .getByRole("button", { name: "محاسبه و ذخیرهٔ رتبه‌بندی" })
        .click();
      expect((await saved).status()).toBe(201);
      const evaluation = await db.rankingEvaluation.findFirstOrThrow({
        where: {
          organizationId,
          topicId: policy.topicId,
          id: { notIn: evaluationIds },
        },
        select: { id: true, result: true },
      });
      expect(evaluation.result).toMatchObject({
        policyVersion: policy.version,
      });
      evaluationIds.push(evaluation.id);
    }
    await page.reload();
    await editor.getByText("موضوع‌ها", { exact: true }).click();
    await editor
      .getByRole("button", { name: "آمار موضوع", exact: true })
      .click();
    await topicRanking
      .getByText("تاریخچهٔ رتبه‌بندی من", { exact: true })
      .click();
    const compare = topicRanking.getByRole("region", {
      name: "مقایسهٔ رتبه‌بندی‌های ذخیره‌شده",
    });
    await compare.getByLabel("مبنای مقایسه").selectOption(evaluationIds[0]);
    await compare.getByLabel("رتبه‌بندی دوم").selectOption(evaluationIds[1]);
    const comparisonOptions = await compare
      .getByLabel("مبنای مقایسه")
      .getByRole("option")
      .allTextContents();
    expect(comparisonOptions.slice(1)).toHaveLength(2);
    expect(new Set(comparisonOptions.slice(1)).size).toBe(2);
    await compare
      .getByRole("button", { name: "مقایسهٔ رتبه‌بندی‌های ذخیره‌شده" })
      .click();
    await expect(
      compare.getByRole("table", { name: "بازهٔ ارزیابی" }),
    ).toBeVisible();
    if (process.env.KAVOSH_CAPTURE_UI_EVIDENCE === "1")
      await topicRanking.screenshot({
        path: testInfo.outputPath("topic-ranking-comparison-fa.png"),
      });

    const archive = page.getByRole("region", { name: "مشاهده‌های اخیر" });
    await archive
      .getByRole("combobox", { name: "موضوع", exact: true })
      .selectOption({ label: "موضوع آزمایشی" });
    const searched = page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.has("topicId") &&
        new URL(response.url()).pathname.endsWith("/content"),
    );
    await archive.getByRole("button", { name: "جست‌وجو", exact: true }).click();
    expect((await searched).ok()).toBe(true);

    await editor.getByRole("button", { name: /قاعده آزمایشی موضوع/u }).click();
    const history = editor.getByRole("group", {
      name: "بازپردازش مشاهده‌های پیشین",
    });
    const day = new Date().toISOString().slice(0, 10);
    await history.getByLabel("از تاریخ").fill(day);
    await history.getByLabel("تا تاریخ").fill(day);
    const reprocessed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/historical") &&
        response.request().method() === "POST",
    );
    await history
      .getByRole("button", { name: "بازپردازش", exact: true })
      .click();
    expect(await (await reprocessed).json()).toEqual({
      evaluated: 0,
      matched: 0,
      inserted: 0,
    });
    await expect(
      editor.getByText("انطباق جدید", { exact: true }),
    ).toBeVisible();
    const executionHistory = editor.getByRole("region", {
      name: "سابقهٔ بازپردازش",
    });
    await expect(executionHistory.getByRole("listitem")).toHaveCount(1);
    const storedRule = await db.matchingRule.findFirstOrThrow({
      where: { organizationId, name: "قاعده آزمایشی موضوع" },
      select: { id: true },
    });
    const earlier = new Date("2025-01-01T00:00:00Z");
    await db.historicalMatchingRun.createMany({
      data: Array.from({ length: 20 }, () => ({
        organizationId,
        ruleId: storedRule.id,
        version: 1,
        from: earlier,
        through: earlier,
        createdAt: earlier,
        evaluated: 0,
        matched: 0,
        inserted: 0,
      })),
    });
    await page.reload();
    const ruleButton = editor.getByRole("button", {
      name: /قاعده آزمایشی موضوع/u,
    });
    await ruleButton.click();
    await expect(executionHistory.getByRole("listitem")).toHaveCount(20);
    await executionHistory
      .getByRole("button", { name: "اجراهای قدیمی‌تر" })
      .click();
    await expect(executionHistory.getByRole("listitem")).toHaveCount(21);
    const queuedReplay = editor.getByRole("region", {
      name: "بازپردازش تاریخچه",
    });
    await queuedReplay
      .getByText("سهمیهٔ بازپردازش سازمان", { exact: true })
      .click();
    await queuedReplay
      .getByLabel("کارهای فعال شامل در صف و در حال اجرا")
      .fill("5");
    await queuedReplay
      .getByLabel("کارهای در حال اجرا", { exact: true })
      .fill("1");
    await queuedReplay.getByLabel("حداکثر مشاهده در هر بازپردازش").fill("2000");
    await queuedReplay.getByLabel("سقف مشاهده‌های رزروشدهٔ سازمان").fill("4000");
    await queuedReplay.getByRole("button", { name: "ذخیرهٔ سهمیه" }).click();
    await expect
      .poll(
        async () =>
          await db.historicalMatchingAdmission.findUnique({
            where: { organizationId },
          }),
      )
      .toMatchObject({
        activeLimit: 5,
        selectedPerJobLimit: 2000,
        selectedActiveLimit: 4000,
      });
    if (process.env.KAVOSH_CAPTURE_UI_EVIDENCE === "1")
      await queuedReplay.screenshot({
        path: testInfo.outputPath("historical-replay-quota-fa.png"),
      });
    await queuedReplay.getByLabel("از (UTC)").fill(day);
    await queuedReplay.getByLabel("تا (UTC)").fill(day);
    await queuedReplay
      .getByRole("button", { name: "درخواست بازپردازش" })
      .click();
    await expect(
      queuedReplay.getByRole("listitem").filter({ hasText: "در صف" }),
    ).toBeVisible();
    await queuedReplay.getByRole("button", { name: "لغو اجرا" }).click();
    const cancelled = queuedReplay
      .getByRole("listitem")
      .filter({ hasText: "لغوشده" });
    await expect(cancelled).toBeVisible();
    await cancelled.getByRole("button", { name: "تلاش دوباره" }).click();
    await expect(
      queuedReplay.getByRole("listitem").filter({ hasText: "در صف" }),
    ).toHaveCount(1);
    await page.reload();
    const jobs = page.getByRole("region", { name: "مرکز کارهای پایش" });
    await jobs
      .getByRole("combobox", { name: "نوع", exact: true })
      .selectOption("HISTORICAL_MATCHING");
    const filteredJobs = page.waitForResponse((response) => {
      const { pathname, searchParams } = new URL(response.url());
      return (
        pathname.endsWith("/monitoring-jobs") &&
        searchParams.get("kind") === "HISTORICAL_MATCHING"
      );
    });
    await jobs.getByRole("button", { name: "اعمال فیلترها" }).click();
    expect((await filteredJobs).ok()).toBe(true);
    const queuedJob = jobs.getByRole("listitem").filter({ hasText: "در صف" });
    await expect(queuedJob).toContainText("تطبیق تاریخی");
    await expect(
      queuedJob.getByRole("button", { name: "لغو کار" }),
    ).toBeVisible();
    const jobsLink = page
      .getByRole("navigation", { name: "ناوبری کاوش" })
      .getByRole("link", { name: "مرکز کارها", exact: true });
    await expect(jobsLink).toHaveAttribute("href", "/jobs/" + organizationId);
    const jobPage = await page.context().newPage();
    try {
      await jobPage.goto("/jobs/" + organizationId);
      await expect(
        jobPage.getByRole("heading", { name: "مرکز کارهای پایش", level: 1 }),
      ).toBeVisible();
      await expect(
        jobPage
          .getByRole("main")
          .getByRole("listitem")
          .filter({ hasText: "در صف" }),
      ).toContainText("تطبیق تاریخی");
      await expect(
        jobPage
          .getByRole("navigation", { name: "مسیر صفحه" })
          .locator("[aria-current=page]"),
      ).toHaveText("مرکز کارها");
      await jobPage
        .getByRole("combobox", { name: "مسئول کار" })
        .selectOption("others");
      await jobPage.getByRole("button", { name: "اعمال فیلترها" }).click();
      await expect(jobPage.getByRole("main").getByRole("listitem")).toHaveCount(
        0,
      );
      await jobPage
        .getByRole("combobox", { name: "مسئول کار" })
        .selectOption("mine");
      await jobPage.getByRole("button", { name: "اعمال فیلترها" }).click();
      await expect(
        jobPage
          .getByRole("main")
          .getByRole("listitem")
          .filter({ hasText: "در صف" }),
      ).toContainText("تطبیق تاریخی");
      if (process.env.KAVOSH_CAPTURE_UI_EVIDENCE === "1")
        await jobPage.screenshot({
          path: testInfo.outputPath("job-center-workspace-fa.png"),
        });
    } finally {
      await jobPage.close();
    }
    if (process.env.KAVOSH_CAPTURE_UI_EVIDENCE === "1")
      await jobs.screenshot({
        path: testInfo.outputPath("job-center-fa.png"),
      });
    const endpoint = (await reprocessed).url();
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "UNVERIFIED" },
    });
    expect((await page.request.get(endpoint)).status()).toBe(403);
    await page.reload();
    await expect(ruleButton).toHaveCount(0);
    await expect(jobs.getByText("کاری یافت نشد.")).toBeVisible();
    await expect(
      jobs.getByRole("listitem").filter({ hasText: "تطبیق تاریخی" }),
    ).toHaveCount(0);
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "AUTHORIZED" },
    });
    expect((await page.request.get(endpoint)).ok()).toBe(true);
    await db.socialConnection.update({
      where: { id: connection.id },
      data: { state: "DISCONNECTED", encryptedCredential: null },
    });
    expect((await page.request.get(endpoint)).status()).toBe(403);
    await page.reload();
    await expect(ruleButton).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

test("the dashboard replaces a stalled request with a retry and actual metrics", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId } = await signInStorageManager(db, page);
    const dashboard = "/api/v1/organizations/" + organizationId + "/dashboard";
    await page.route(
      (url) => url.pathname === dashboard,
      () => undefined,
      {
        times: 1,
      },
    );
    await page.goto("/dashboard/" + organizationId);
    await expect(
      page.getByRole("alert").filter({ hasText: "دریافت داده‌ها ممکن نشد." }),
    ).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "تلاش دوباره" }).click();
    await expect(
      page.getByRole("term").filter({ hasText: "منابع فعال" }),
    ).toBeVisible();
    await expect(
      page.getByText("در دسترس نیست", { exact: true }),
    ).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});

test("the source profile explains provider limits in Persian and English and fences revoked access", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const cookie = (await page.context().cookies()).find(
      ({ name }) => name === "__Host-kavosh-session",
    );
    expect(cookie?.httpOnly).toBe(true);
    const storedValues = await page.evaluate(() => Object.values(localStorage));
    expect(
      storedValues.some((value) => value.includes(cookie?.value ?? "")),
    ).toBe(false);
    const connection = await db.socialConnection.create({
      data: {
        organizationId,
        ownerId,
        externalId: randomUUID(),
        label: "Controlled Telegram bot",
        provider: "TELEGRAM",
        visibility: "PERSONAL",
        encryptedCredential: "synthetic-envelope-for-profile-test",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        organizationId,
        ownerId,
        connectionId: connection.id,
        provider: "TELEGRAM",
        identifier: "controlled_channel",
        canonicalUrl: "https://t.me/controlled_channel",
        accessState: "AUTHORIZED",
      },
    });
    const observed = new Date();
    await db.collectionRun.createMany({
      data: Array.from({ length: 31 }, (_, index) => ({
        organizationId,
        sourceId: source.id,
        actorId: ownerId,
        key: "history-fixture-" + index,
        trigger: "MANUAL",
        status: "COMPLETED",
        availableAt: observed,
        finishedAt: new Date(observed.getTime() - index),
        metadata: { title: "Synthetic metadata " + index },
      })),
    });
    await page.goto("/sources/" + organizationId + "/" + source.id);
    const shellLanguage = page.getByLabel("زبان رابط کاوش", { exact: true });
    await expect(shellLanguage).toBeVisible();
    await shellLanguage.selectOption("en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await page.getByLabel("Kavosh interface language").selectOption("fa");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.setViewportSize({ width: 390, height: 844 });
    const opener = page.getByRole("button", { name: "باز کردن منو" });
    await opener.click();
    await expect(
      page.getByRole("dialog", { name: "ناوبری کاوش" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 720 });
    const profile = page.getByRole("region", { name: "نمایه و تاریخچهٔ منبع" });
    await profile.getByText("قابلیت‌های ارائه‌دهنده", { exact: true }).click();
    await expect(
      profile.getByText("محتوای تاریخی", { exact: true }),
    ).toBeVisible();
    await profile
      .getByLabel("زبان نمایه / Profile language")
      .selectOption("en");
    const english = page.getByRole("region", {
      name: "Source profile and history",
    });
    await expect(
      english.getByText("Historical content", { exact: true }),
    ).toBeVisible();
    await english.getByText("Metadata history", { exact: true }).click();
    await expect(
      english.getByText("Synthetic metadata 30", { exact: true }),
    ).toHaveCount(0);
    await english
      .getByRole("button", { name: "Older metadata", exact: true })
      .click();
    await expect(
      english.getByText("Synthetic metadata 30", { exact: true }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "پیشنهادها" }).click();
    const suggestions = page.getByRole("region", { name: "منابع پیشنهادی" });
    await suggestions
      .getByRole("button", { name: "یافتن منابع مرتبط" })
      .click();
    await expect(suggestions.getByText(/منبع مجاز دیگری/)).toBeVisible();
    await suggestions
      .getByLabel("زبان پیشنهادها / Suggestions language")
      .selectOption("en");
    await expect(
      page.getByText(/No other authorized source matched/),
    ).toBeVisible();
    const candidate = await db.monitoringSource.create({
      data: {
        organizationId,
        ownerId,
        connectionId: connection.id,
        provider: "TELEGRAM",
        identifier: "related_channel",
        canonicalUrl: "https://t.me/related_channel",
        accessState: "AUTHORIZED",
      },
    });
    const rule = await db.matchingRule.create({
      data: { organizationId, ownerId, name: "Synthetic common rule" },
    });
    await db.matchingRuleVersion.create({
      data: { organizationId, ruleId: rule.id, version: 1, definition: {} },
    });
    for (const sourceId of [source.id, candidate.id]) {
      const content = await db.collectedContent.create({
        data: {
          organizationId,
          sourceId,
          externalId: "synthetic-message",
          firstObservedAt: observed,
        },
      });
      const version = await db.contentVersion.create({
        data: {
          organizationId,
          contentId: content.id,
          digest: "synthetic-repeat",
          text: "Synthetic common text",
          normalizedText: "synthetic common text",
        },
      });
      const hit = await db.contentObservation.create({
        data: {
          organizationId,
          contentId: content.id,
          versionId: version.id,
          observationKey: "synthetic-observation",
          observedAt: observed,
        },
      });
      await db.observationMatch.create({
        data: {
          organizationId,
          observationId: hit.id,
          ruleId: rule.id,
          version: 1,
          spans: [],
        },
      });
    }
    const englishSuggestions = page.getByRole("region", {
      name: "Suggested sources",
    });
    await englishSuggestions
      .getByRole("button", { name: "Find related sources" })
      .click();
    await expect(
      englishSuggestions.getByRole("link", { name: "related_channel" }),
    ).toBeVisible();
    await englishSuggestions
      .getByRole("button", { name: "Dismiss suggestion" })
      .click();
    await expect(
      englishSuggestions.getByText("All current suggestions are dismissed."),
    ).toBeVisible();
    await englishSuggestions
      .getByRole("button", { name: "Find related sources" })
      .click();
    await englishSuggestions
      .getByRole("checkbox", { name: "Show dismissed suggestions" })
      .check();
    await expect(
      englishSuggestions.getByText("Dismissed", { exact: true }),
    ).toBeVisible();
    await englishSuggestions
      .getByRole("button", { name: "Mark as useful" })
      .click();
    await expect(
      englishSuggestions.getByText("Useful", { exact: true }),
    ).toBeVisible();
    await db.socialConnection.update({
      where: { id: connection.id },
      data: { state: "DISCONNECTED", encryptedCredential: null },
    });
    await page.getByRole("tab", { name: "نمای کلی" }).click();
    await english.getByRole("button", { name: "Refresh profile" }).click();
    await expect(english.getByRole("alert")).toContainText(
      "do not have access",
    );
    await expect(
      english.getByText("Historical content", { exact: true }),
    ).toHaveCount(0);
    await expect(
      english.getByRole("link", { name: "Open source archive" }),
    ).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

test("the Instagram source owner can restart a stalled page traversal", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const connection = await db.socialConnection.create({
      data: {
        organizationId,
        ownerId,
        externalId: "123456",
        label: "Controlled Instagram connection",
        provider: "INSTAGRAM",
        visibility: "PERSONAL",
        encryptedCredential: "synthetic-envelope-for-cursor-test",
        credentialExpiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        organizationId,
        ownerId,
        connectionId: connection.id,
        provider: "INSTAGRAM",
        identifier: "controlled_profile",
        canonicalUrl: "https://www.instagram.com/controlled_profile/",
        accessState: "AUTHORIZED",
        collectionCursor: "fixture-stalled-cursor",
      },
    });
    const snapshotTime = new Date(Date.now() - 3_600_000);
    await db.collectionRun.create({
      data: {
        organizationId,
        sourceId: source.id,
        actorId: ownerId,
        key: "instagram-owned-profile-fixture",
        trigger: "MANUAL",
        status: "COMPLETED",
        createdAt: snapshotTime,
        availableAt: snapshotTime,
        finishedAt: snapshotTime,
        metadata: { title: "حساب حرفه‌ای آزمایشی", followerCount: 0 },
      },
    });
    const failed = await db.collectionRun.create({
      data: {
        organizationId,
        sourceId: source.id,
        actorId: ownerId,
        key: "cursor-test-attempt",
        trigger: "MANUAL",
        status: "FAILED",
        failureCode: "PROVIDER_CURSOR_STALLED",
        availableAt: new Date(),
        finishedAt: new Date(),
      },
    });
    await page.goto("/sources/" + organizationId + "/" + source.id);
    const profile = page.getByRole("region", { name: "نمایه و تاریخچهٔ منبع" });
    await expect(
      profile.getByRole("term").filter({ hasText: "تعداد دنبال‌کنندگان" }),
    ).toBeVisible();
    await expect(
      profile.getByRole("definition").filter({ hasText: /^۰$/u }),
    ).toBeVisible();
    await profile
      .getByLabel("زبان نمایه / Profile language")
      .selectOption("en");
    const englishProfile = page.getByRole("region", {
      name: "Source profile and history",
    });
    await expect(
      englishProfile.getByRole("term").filter({ hasText: "Follower count" }),
    ).toBeVisible();
    await expect(
      englishProfile.getByRole("definition").filter({ hasText: /^0$/u }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "جمع‌آوری" }).click();
    const restart = page.getByRole("button", {
      name: /Restart from the first page/,
    });
    await restart.click();
    await expect(restart).toHaveCount(0);
    const stored = await db.collectionRun.findFirstOrThrow({
      where: {
        organizationId,
        sourceId: source.id,
        key: "restart-" + failed.id,
      },
    });
    expect(stored.status).toBe("QUEUED");
    await page.reload();
    await page.getByRole("tab", { name: "جمع‌آوری" }).click();
    await expect(
      page.getByText("PROVIDER_CURSOR_STALLED", { exact: true }),
    ).toBeVisible();
    await expect(restart).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

test("the storage workspace displays physical deletion history after reload", async ({
  page,
}) => {
  const fileId = randomUUID();
  const organizationId = randomUUID();
  const detachedAt = "2026-01-01T10:00:00.000Z";
  await page.route("**/storage/reconciliation", (route) =>
    route.fulfill({
      json: {
        files: [
          {
            id: fileId,
            state: "DELETED",
            detached: true,
            detachedAt,
            retention: {
              state: "PERIOD_ELAPSED",
              policyVersion: 1,
              retainUntil: detachedAt,
            },
          },
        ],
        inventory: null,
        next: null,
      },
    }),
  );
  await page.route("**/evidence/" + fileId + "/deletion", (route) =>
    route.fulfill({
      json: {
        id: randomUUID(),
        state: "DELETED",
        attempts: 2,
        completedAt: detachedAt,
      },
    }),
  );
  const seeHistory = async () => {
    await page.getByRole("button", { name: "اجرای بررسی خواندنی" }).click();
    await page.getByRole("button", { name: "تاریخچهٔ حذف فیزیکی" }).click();
    const panel = page.getByRole("region", { name: "حذف فیزیکی فایل" });
    await panel.getByRole("button", { name: "مشاهدهٔ عملیات حذف" }).click();
    await expect(panel.getByRole("status")).toHaveText("حذف فیزیکی تأیید شد");
    await expect(
      panel.getByRole("button", { name: "درخواست حذف فیزیکی" }),
    ).toHaveCount(0);
    await panel.getByRole("combobox").selectOption("en");
    await expect(panel).toBeHidden();
    await expect(
      page
        .getByRole("region", { name: "Physical file deletion" })
        .getByRole("status"),
    ).toHaveText("Physical deletion confirmed");
  };
  await page.goto("/storage/" + organizationId);
  await seeHistory();
  await page.reload();
  await seeHistory();
});

async function signInStorageManager(
  db: PrismaClient,
  page: import("@playwright/test").Page,
) {
  const id = randomUUID();
  const email = id + "@example.invalid";
  const password = "Synthetic storage manager " + id;
  const organization = await db.organization.create({
    data: { slug: id, name: "فضای ذخیره‌سازی آزمایشی" },
  });
  const user = await db.user.create({
    data: {
      email,
      passwordHash: await hashPassword(password),
      verifiedAt: new Date(),
    },
  });
  const role = await db.role.create({
    data: { organizationId: organization.id, name: "Storage Manager" },
  });
  await db.permission.upsert({
    where: { key: "workspace.manage" },
    update: {},
    create: { key: "workspace.manage" },
  });
  await db.rolePermission.create({
    data: {
      organizationId: organization.id,
      roleId: role.id,
      permissionKey: "workspace.manage",
    },
  });
  await db.membership.create({
    data: { organizationId: organization.id, roleId: role.id, userId: user.id },
  });
  await page.goto("/sessions");
  await page.getByLabel("ایمیل").fill(email);
  await page.getByLabel("گذرواژه").fill(password);
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "خروج", exact: true }),
  ).toBeVisible();
  return { organizationId: organization.id, ownerId: user.id, password };
}

test("the archive filters recorded media and removes version access after revocation", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const connection = await db.socialConnection.create({
      data: {
        organizationId,
        ownerId,
        externalId: randomUUID(),
        label: "Synthetic Meta archive",
        provider: "INSTAGRAM",
        visibility: "PERSONAL",
        encryptedCredential: "synthetic-envelope-for-archive-test",
        credentialExpiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        organizationId,
        ownerId,
        connectionId: connection.id,
        provider: "INSTAGRAM",
        identifier: "archive_fixture",
        canonicalUrl: "https://www.instagram.com/archive_fixture/",
        accessState: "AUTHORIZED",
      },
    });
    const content = await db.collectedContent.create({
      data: {
        organizationId,
        sourceId: source.id,
        externalId: "100100",
        mediaType: "IMAGE",
        firstObservedAt: new Date(),
      },
    });
    const texts = ["نسخهٔ نخست تصویر", "نسخهٔ تازهٔ تصویر"];
    for (const [index, text] of texts.entries()) {
      const version = await db.contentVersion.create({
        data: {
          organizationId,
          contentId: content.id,
          digest: randomUUID(),
          text,
          normalizedText: text,
        },
      });
      const observation = await db.contentObservation.create({
        data: {
          organizationId,
          contentId: content.id,
          versionId: version.id,
          observationKey: "archive-ui-" + index,
          observedAt: new Date(),
        },
      });
      if (index === 0) {
        const image = await page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 2;
          return canvas.toDataURL("image/jpeg").split(",")[1];
        });
        const storageRoot = process.env.KAVOSH_STORAGE_ROOT;
        if (!storageRoot) throw new Error("Missing browser test storage");
        const storage = await FilesystemStorage.create(
          storageRoot,
          5 * 1024 * 1024,
        );
        const stored = await storage.put(
          organizationId,
          "image/jpeg",
          Buffer.from(image, "base64"),
        );
        const file = await db.protectedFile.create({
          data: {
            organizationId,
            observationId: observation.id,
            creatorId: ownerId,
            filename: "instagram-media.jpeg",
            storageKey: stored.key,
            checksum: stored.checksum,
            bytes: stored.bytes,
            mime: "image/jpeg",
          },
        });
        await db.telegramMediaCollection.create({
          data: {
            organizationId,
            observationId: observation.id,
            actorId: ownerId,
            provider: "INSTAGRAM",
            reference: content.externalId,
            providerUniqueId: content.externalId,
            state: "READY",
            mime: "image/jpeg",
            fileId: file.id,
          },
        });
      }
    }
    const album = await db.collectedContent.create({
      data: {
        organizationId,
        sourceId: source.id,
        externalId: "100200",
        mediaType: "CAROUSEL_ALBUM",
        firstObservedAt: new Date(),
      },
    });
    const albumVersion = await db.contentVersion.create({
      data: {
        organizationId,
        contentId: album.id,
        digest: randomUUID(),
        text: "آلبوم آزمایشی",
        normalizedText: "آلبوم آزمایشی",
      },
    });
    const albumObservation = await db.contentObservation.create({
      data: {
        organizationId,
        contentId: album.id,
        versionId: albumVersion.id,
        observationKey: "archive-album-ui",
        observedAt: new Date(),
      },
    });
    await db.telegramMediaCollection.create({
      data: {
        organizationId,
        observationId: albumObservation.id,
        actorId: ownerId,
        provider: "INSTAGRAM",
        reference: album.externalId,
        providerUniqueId: album.externalId,
        kind: "CAROUSEL",
        state: "READY",
        failure: "PROVIDER_CHILDREN_INCOMPLETE",
      },
    });
    const sourcePath = "/sources/" + organizationId + "/" + source.id;
    await page.goto(sourcePath);
    await expect(
      page.getByRole("link", { name: "مشاهدهٔ بایگانی این منبع" }),
    ).toBeVisible();
    await page.getByLabel("زبان نمایه / Profile language").selectOption("en");
    await page.getByRole("link", { name: "Open source archive" }).click();
    const sourceArchive = page.getByRole("region", {
      name: "Recent observations",
    });
    await expect(sourceArchive.locator('select[name="source"]')).toHaveValue(
      source.id,
    );
    await expect(
      sourceArchive.getByText(texts[0], { exact: true }),
    ).toBeVisible();
    await expect(
      sourceArchive.getByText("آلبوم آزمایشی", { exact: true }),
    ).toBeVisible();
    await page.goto(sourcePath);
    await page.getByRole("tab", { name: "تاریخچهٔ مشاهده‌ها" }).click();
    await page
      .getByRole("listitem")
      .filter({ hasText: "آلبوم آزمایشی" })
      .getByRole("link", { name: "مشاهدهٔ شواهد در بایگانی" })
      .click();
    await expect(page).toHaveURL(
      new RegExp("observation=" + albumObservation.id),
    );
    const evidenceUrl = page.url();
    const evidence = page.locator("#workspace-archive");
    await expect(evidence.locator('select[name="source"]')).toHaveValue(
      source.id,
    );
    await expect(
      evidence.getByText("آلبوم آزمایشی", { exact: true }),
    ).toBeVisible();
    await expect(evidence.getByText(texts[0], { exact: true })).toHaveCount(0);
    await page.goto("/review");
    await page
      .getByRole("searchbox", { name: "جست‌وجو در آرشیو مجاز" })
      .fill("آلبوم آزمایشی");
    const searched = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname.endsWith("/content") &&
        url.searchParams.get("query") === "آلبوم آزمایشی"
      );
    });
    await page.getByRole("button", { name: "جست‌وجوی سراسری" }).click();
    expect((await searched).status()).toBe(200);
    await expect(
      page
        .getByRole("region", { name: "مشاهده‌های اخیر" })
        .getByText("آلبوم آزمایشی", { exact: true }),
    ).toBeVisible();
    await page.goto("/review");
    const archive = page.getByRole("region", { name: "مشاهده‌های اخیر" });
    await archive
      .getByRole("combobox", { name: "نوع رسانه", exact: true })
      .selectOption("VIDEO");
    await archive.getByRole("button", { name: "جست‌وجو", exact: true }).click();
    await expect(
      archive.getByText("مشاهدهٔ قابل نمایش وجود ندارد."),
    ).toBeVisible();
    await archive
      .getByRole("combobox", { name: "نوع رسانه", exact: true })
      .selectOption("IMAGE");
    await archive.getByRole("button", { name: "جست‌وجو", exact: true }).click();
    const item = archive.getByRole("listitem").filter({ hasText: texts[1] });
    const open = item.getByRole("button", {
      name: "تاریخچهٔ نسخه‌های محتوا",
      exact: true,
    });
    await open.click();
    const history = item.getByRole("region", {
      name: "تاریخچهٔ نسخه‌های محتوا",
    });
    await expect(history.getByText(texts[0], { exact: true })).toBeVisible();
    const older = history.getByRole("listitem").filter({ hasText: texts[0] });
    await older.getByRole("button", { name: "رسانه", exact: true }).click();
    await older.getByRole("button", { name: "پیش‌نمایش", exact: true }).click();
    await expect(
      older.getByRole("img", { name: "پیش‌نمایش", exact: true }),
    ).toHaveJSProperty("naturalWidth", 2);
    await open.click();
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "ACCESS_DENIED" },
    });
    await open.click();
    await expect(history.getByRole("alert")).toContainText("دسترسی به تاریخچه");
    await expect(history.getByText(texts[0], { exact: true })).toHaveCount(0);
    await page.goto(evidenceUrl);
    await expect(
      evidence.getByText("مشاهدهٔ قابل نمایش وجود ندارد.", { exact: true }),
    ).toBeVisible();
    await expect(
      evidence.getByText("آلبوم آزمایشی", { exact: true }),
    ).toHaveCount(0);
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "AUTHORIZED" },
    });
    await page.goto("/review");
    await archive
      .getByRole("combobox", { name: "نوع رسانه", exact: true })
      .selectOption("CAROUSEL_ALBUM");
    await archive.getByRole("button", { name: "جست‌وجو", exact: true }).click();
    const albumEntry = archive
      .getByRole("listitem")
      .filter({ hasText: "آلبوم آزمایشی" });
    await albumEntry
      .getByRole("button", { name: "رسانه", exact: true })
      .click();
    await expect(
      albumEntry.getByText("فهرست رسانه‌های آلبوم کامل نیست."),
    ).toBeVisible();
    await db.socialConnection.update({
      where: { id: connection.id },
      data: { state: "DISCONNECTED", encryptedCredential: null },
    });
    await page.goto(evidenceUrl);
    await expect(
      evidence.getByText("مشاهدهٔ قابل نمایش وجود ندارد.", { exact: true }),
    ).toBeVisible();
    await expect(
      evidence.getByText("آلبوم آزمایشی", { exact: true }),
    ).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

test("Kanban column ordering survives reload using buttons and same-column drops", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const older = await db.reviewCase.create({
      data: { organizationId, ownerId, title: "پروندهٔ نخست" },
    });
    const newer = await db.reviewCase.create({
      data: { organizationId, ownerId, title: "پروندهٔ دوم" },
    });
    await page.goto("/review/" + organizationId);
    const column = page.getByRole("region", { name: "جدید", exact: true });
    const cards = column.getByRole("listitem");
    const card = (id: string) => column.locator("#case-" + id);
    await expect(cards.first()).toHaveAttribute("id", "case-" + newer.id);
    await card(older.id)
      .getByRole("button", { name: "انتقال به بالا" })
      .click();
    await expect(cards.first()).toHaveAttribute("id", "case-" + older.id);
    await expect
      .poll(
        async () =>
          (await db.reviewCase.findUnique({ where: { id: older.id } }))
            ?.version,
      )
      .toBe(2);
    await page.reload();
    await expect(cards.first()).toHaveAttribute("id", "case-" + older.id);

    const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
    await card(newer.id)
      .getByTitle("دستگیرهٔ جابه‌جایی پرونده")
      .dispatchEvent("dragstart", { dataTransfer });
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        new URL(response.url()).pathname.endsWith("/" + newer.id + "/position"),
    );
    await card(older.id).dispatchEvent("dragover", { dataTransfer });
    await card(older.id).dispatchEvent("drop", { dataTransfer });
    expect((await saved).status()).toBe(200);
    await dataTransfer.dispose();
    await page.reload();
    await expect(cards.first()).toHaveAttribute("id", "case-" + newer.id);
  } finally {
    await db.$disconnect();
  }
});

test("Kanban drag-and-drop persists allowed transitions and recovers from a stale card", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const row = await db.reviewCase.create({
      data: { organizationId, ownerId, title: "پروندهٔ جابه‌جایی آزمایشی" },
    });
    const otherOwner = await db.user.create({
      data: { email: randomUUID() + "@example.invalid" },
    });
    const readOnly = await db.reviewCase.create({
      data: {
        organizationId,
        ownerId: otherOwner.id,
        assigneeId: ownerId,
        title: "پروندهٔ تخصیص‌یافتهٔ آزمایشی",
      },
    });
    const column = (name: string) =>
      page.getByRole("region", { name, exact: true });
    const grip = (name: string, title: string) =>
      column(name)
        .getByRole("listitem")
        .filter({ hasText: title })
        .getByTitle("دستگیرهٔ جابه‌جایی پرونده");
    async function drag(from: string, to: string) {
      const handle = grip(from, row.title);
      const heading = column(to).getByRole("heading");
      await handle.scrollIntoViewIfNeeded();
      await heading.scrollIntoViewIfNeeded();
      const source = (await handle.boundingBox())!;
      const target = (await heading.boundingBox())!;
      const startX = source.x + source.width / 2;
      const startY = source.y + source.height / 2;
      const endX = target.x + target.width / 2;
      const endY = target.y + target.height / 2;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(endX, endY, { steps: 12 });
      await page.mouse.move(endX + 1, endY);
      await page.mouse.up();
    }
    const boardPath = "/review/" + organizationId;
    await page.goto(boardPath);
    const assigned = column("جدید")
      .getByRole("listitem")
      .filter({ hasText: readOnly.title });
    await expect(assigned).toBeVisible();
    await expect(grip("جدید", readOnly.title)).toHaveCount(0);

    await drag("جدید", "تکمیل‌شده");
    await expect(column("جدید").getByText(row.title)).toBeVisible();
    expect(
      await db.reviewCase.findUnique({ where: { id: row.id } }),
    ).toMatchObject({
      status: "NEW",
      version: 1,
    });

    const statusResponse = () =>
      page.waitForResponse(
        (response) =>
          response.request().method() === "PATCH" &&
          new URL(response.url()).pathname.endsWith("/" + row.id + "/status"),
      );
    const persisted = statusResponse();
    await drag("جدید", "اولویت‌بندی‌شده");
    expect((await persisted).ok()).toBe(true);
    await expect(column("اولویت‌بندی‌شده").getByText(row.title)).toBeVisible();
    await page.reload();
    await expect(grip("اولویت‌بندی‌شده", row.title)).toBeVisible();
    const currentTitle = "عنوان ثبت‌شده در نشست دیگر";
    await db.reviewCase.update({
      where: { id: row.id },
      data: { title: currentTitle, version: { increment: 1 } },
    });
    const conflict = statusResponse();
    const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
    const target = column("در حال بررسی");
    await grip("اولویت‌بندی‌شده", row.title).dispatchEvent("dragstart", {
      dataTransfer,
    });
    await expect(target).toHaveCSS("outline-style", "dashed");
    await target.dispatchEvent("dragover", { dataTransfer });
    await target.dispatchEvent("drop", { dataTransfer });
    await dataTransfer.dispose();
    expect((await conflict).status()).toBe(409);
    await expect(
      page
        .getByRole("main")
        .getByRole("alert")
        .filter({ hasText: "تغییر ثبت نشد." }),
    ).toBeVisible();
    await expect(
      column("اولویت‌بندی‌شده").getByText(currentTitle),
    ).toBeVisible();
    await expect(column("در حال بررسی").getByText(currentTitle)).toHaveCount(0);
    expect(
      await db.reviewCase.findUnique({ where: { id: row.id } }),
    ).toMatchObject({
      status: "TRIAGED",
      version: 3,
    });
    expect(
      await db.auditEvent.count({
        where: {
          organizationId,
          objectId: row.id,
          action: "review.status_triaged",
        },
      }),
    ).toBe(1);
  } finally {
    await db.$disconnect();
  }
});

test("a storage manager creates and releases an evidence preservation hold across reloads", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId, password } = await signInStorageManager(
      db,
      page,
    );
    const sourceIdentity = { organizationId, ownerId, provider: "TELEGRAM" };
    const connection = await db.socialConnection.create({
      data: {
        ...sourceIdentity,
        externalId: randomUUID(),
        label: "Fixture",
        encryptedCredential: "fixture-not-used-by-test",
        visibility: "PERSONAL",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        ...sourceIdentity,
        connectionId: connection.id,
        identifier: "fixture",
        canonicalUrl: "https://t.me/fixture",
        accessState: "AUTHORIZED",
      },
    });
    const content = await db.collectedContent.create({
      data: {
        organizationId,
        sourceId: source.id,
        externalId: "fixture",
        firstObservedAt: new Date(),
      },
    });
    const version = await db.contentVersion.create({
      data: {
        organizationId,
        contentId: content.id,
        digest: "fixture",
        text: "Synthetic evidence",
        normalizedText: "synthetic evidence",
      },
    });
    const observation = await db.contentObservation.create({
      data: {
        organizationId,
        contentId: content.id,
        versionId: version.id,
        observationKey: "fixture",
        observedAt: new Date(),
      },
    });
    const review = await db.reviewCase.create({
      data: { organizationId, ownerId, title: "شاهد آزمایشی" },
    });
    await db.protectedFile.create({
      data: {
        organizationId,
        caseId: review.id,
        observationId: observation.id,
        filename: "fixture.png",
        storageKey: randomUUID(),
        mime: "image/png",
        bytes: 42,
        checksum: "a".repeat(64),
        detachedAt: new Date(),
      },
    });
    const reason = "نگهداری سند آزمایشی";
    await page.goto("/storage/" + organizationId);
    async function openHistory() {
      await page.getByRole("button", { name: "اجرای بررسی خواندنی" }).click();
      await page.getByRole("button", { name: "مدیریت حفاظت" }).click();
      const panel = page.getByRole("region", { name: "حفاظت از فایل" });
      await panel.getByRole("button", { name: "نمایش تاریخچهٔ حفاظت" }).click();
      return panel;
    }
    let panel = await openHistory();
    await panel.getByLabel("دلیل", { exact: true }).fill(reason);
    await panel.getByLabel("گذرواژهٔ فعلی", { exact: true }).fill(password);
    await panel.getByRole("button", { name: "ثبت دستور حفاظت" }).click();
    await expect(panel.getByRole("status")).toHaveText("تغییر ثبت شد.");
    await page.reload();
    panel = await openHistory();
    const hold = panel.getByRole("listitem").filter({ hasText: reason });
    await hold.getByRole("button", { name: "رفع حفاظت" }).click();
    const releaseReason = "رفع حفاظت آزمایشی";
    await panel.getByLabel("دلیل", { exact: true }).fill(releaseReason);
    await panel.getByLabel("گذرواژهٔ فعلی", { exact: true }).fill(password);
    await panel
      .locator("form")
      .getByRole("button", { name: "رفع حفاظت" })
      .click();
    await expect(panel.getByRole("status")).toHaveText("تغییر ثبت شد.");
    await page.reload();
    panel = await openHistory();
    await expect(panel.getByText(reason, { exact: true })).toBeVisible();
    await expect(panel.getByText(releaseReason, { exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "رفع حفاظت" })).toHaveCount(
      0,
    );
    await panel.getByRole("combobox").selectOption("en");
    await expect(
      page.getByRole("region", { name: "File preservation" }),
    ).toContainText("Released");
  } finally {
    await db.$disconnect();
  }
});

test("storage inspection and retention retain distinct React identities after reload", async ({
  page,
}) => {
  const organizationId = randomUUID();
  await page.route("**/storage/reconciliation", (route) =>
    route.fulfill({ json: { files: [], inventory: null, next: null } }),
  );
  await page.route("**/storage/retention", (route) =>
    route.fulfill({ json: { policies: [], next: null } }),
  );
  await page.goto("/storage/" + organizationId);
  for (let visit = 0; visit < 2; visit += 1) {
    await expect(
      page.getByRole("heading", { name: "بررسی ذخیره‌سازی" }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("heading", { name: "نگهداری شواهد جداشده" }),
    ).toHaveCount(1);
    await page.getByRole("button", { name: "اجرای بررسی خواندنی" }).click();
    await page.getByRole("button", { name: "مشاهدهٔ سیاست و تاریخچه" }).click();
    await expect(page.getByText("رکورد فایلی ثبت نشده است.")).toBeVisible();
    await expect(page.getByText("هنوز سیاستی ثبت نشده است.")).toBeVisible();
    if (visit === 0) await page.reload();
  }
});

test("expired workload exports remain visible after reload without a download action", async ({
  page,
}) => {
  const connectionString = process.env.KAVOSH_TEST_DATABASE_URL;
  expect(connectionString).toBeTruthy();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  const id = randomUUID();
  const email = id + "@example.invalid";
  const password = "Synthetic export expiry " + id;
  try {
    const org = await db.organization.create({
      data: { slug: id, name: "سازمان گزارش آزمایشی" },
    });
    const role = await db.role.create({
      data: { organizationId: org.id, name: "Reviewer" },
    });
    const user = await db.user.create({
      data: {
        email,
        passwordHash: await hashPassword(password),
        verifiedAt: new Date(),
      },
    });
    await db.membership.create({
      data: { organizationId: org.id, userId: user.id, roleId: role.id },
    });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    const catalogPath = "**/review-cases/reports";
    await page.route(catalogPath, (route) =>
      route.fulfill({ status: 503, body: "" }),
    );
    await page.goto("/reports/" + org.id);
    await expect(
      page.getByText("دریافت فهرست گزارش‌ها ممکن نشد."),
    ).toBeVisible();
    await page.unroute(catalogPath);
    await page
      .getByRole("button", { name: "بارگیری دوبارهٔ فهرست گزارش‌ها" })
      .click();
    await page.getByRole("button", { name: "ساخت فایل اکسل" }).click();
    const download = page.getByRole("button", { name: "دریافت فایل اکسل" });
    await expect(download).toBeVisible();
    const report = await db.workloadExport.findFirstOrThrow({
      where: { organizationId: org.id, ownerId: user.id },
    });
    await db.workloadExport.update({
      where: { id: report.id },
      data: { createdAt: new Date(Date.now() - 86_400_000) },
    });
    await download.click();
    const expired = page.getByText("مهلت دریافت پایان یافته است.", {
      exact: true,
    });
    await expect(expired).toBeVisible();
    await page.reload();
    await expect(expired).toBeVisible();
    await expect(download).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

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
    const sections = page.getByRole("navigation", { name: "بخش‌های فضای کار" });
    await expect(sections.getByRole("link", { name: "آرشیو" })).toHaveAttribute(
      "href",
      "#workspace-archive",
    );

    const initialOrganization = await db.organization.findUniqueOrThrow({
      where: { slug: id },
    });
    await page.goto("/dashboard/" + initialOrganization.id);
    await expect(page.getByText("منابع فعال", { exact: true })).toBeVisible();
    await page.getByLabel("دامنه", { exact: true }).selectOption("team");
    await expect(page.getByText("در دسترس نیست", { exact: true })).toHaveCount(
      2,
    );
    await page.getByLabel("زبان / Language").selectOption("en");
    await expect(page.getByRole("main")).toHaveAttribute("dir", "ltr");
    await expect(
      page.getByText("Active sources", { exact: true }),
    ).toBeVisible();
    await page.goto("/operations");
    await expect(
      page.getByRole("heading", { name: "داشبورد عملیات سامانه" }),
    ).toBeVisible();
    await expect(page.getByText("سالم", { exact: true })).toHaveCount(2);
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
      const confirmation = reviewer.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/v1/invitations/accept",
      );
      await reviewer.getByRole("button", { name: "ادامه" }).click();
      expect((await confirmation).ok()).toBe(true);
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
    await page.goto("/intelligence/" + organization.id);
    await page.getByText("سیاست رتبه‌بندی سازمان", { exact: true }).click();
    const policy = page
      .locator("details")
      .filter({ hasText: "سیاست رتبه‌بندی سازمان" });
    await policy.getByLabel("وزن · مطالب یکتا").fill("11");
    await policy.getByRole("button", { name: "انتشار نسخهٔ جدید" }).click();
    await expect(
      policy.getByText("مطالب یکتا ۱۱", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await page.getByText("سیاست رتبه‌بندی سازمان", { exact: true }).click();
    await expect(
      policy.getByText("مطالب یکتا ۱۱", { exact: true }),
    ).toBeVisible();
    const saveRanking = async () => {
      const completed = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith("/ranking-evaluations"),
      );
      await page
        .getByRole("button", { name: "محاسبه و ذخیرهٔ رتبه‌بندی" })
        .click();
      const saved = await completed;
      expect(saved.status()).toBe(201);
      return (await saved.json()).id as string;
    };
    const baseline = await saveRanking();
    const compared = await saveRanking();
    const gap = await saveRanking();
    await page.getByText("تاریخچهٔ رتبه‌بندی من", { exact: true }).click();
    const comparison = page.getByRole("region", {
      name: "مقایسهٔ رتبه‌بندی‌های ذخیره‌شده",
    });
    await comparison.getByLabel("مبنای مقایسه").selectOption(baseline);
    await comparison.getByLabel("رتبه‌بندی دوم").selectOption(compared);
    await comparison
      .getByRole("button", { name: "مقایسهٔ رتبه‌بندی‌های ذخیره‌شده" })
      .click();
    await expect(
      comparison.getByText("بازهٔ ارزیابی", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      comparison.getByText("منبع مشترکی میان دو رتبه‌بندی وجود ندارد."),
    ).toBeVisible();
    const trend = page.getByRole("region", {
      name: "روند رتبه‌بندی ذخیره‌شده",
    });
    const detailsPattern = "**/ranking-evaluations/*";
    await page.route(detailsPattern, async (route) => {
      const response = await route.fetch();
      const evaluation = await response.json();
      if (evaluation.id === baseline || evaluation.id === compared) {
        evaluation.result.rankings = [
          {
            source: {
              id: "synthetic-trend-source",
              identifier: "Synthetic trend source",
            },
            position: evaluation.id === baseline ? 2 : 1,
            score: evaluation.id === baseline ? 7 : 12,
          },
        ];
      }
      if (evaluation.id === gap) evaluation.result.rankings = [];
      await route.fulfill({ response, json: evaluation });
    });
    await trend.getByLabel("ارزیابی مرجع روند").selectOption(baseline);
    await trend.getByRole("button", { name: "دریافت روند" }).click();
    await expect(trend.getByLabel("منبع روند")).toContainText(
      "Synthetic trend source",
    );
    await expect(
      trend.getByRole("cell", { name: "۱۲", exact: true }),
    ).toBeVisible();
    await expect(
      trend.getByText("در این ارزیابی رتبه‌ای ثبت نشده است"),
    ).toBeVisible();
    await page.unroute(detailsPattern);
    await page.route("**/ranking-evaluations/" + compared, (route) =>
      route.fulfill({ status: 404, json: { message: "Not Found" } }),
    );
    await comparison
      .getByRole("button", { name: "مقایسهٔ رتبه‌بندی‌های ذخیره‌شده" })
      .click();
    await expect(comparison.getByRole("alert")).toBeVisible();
    await expect(comparison.getByRole("table")).toHaveCount(0);
    await trend.getByRole("button", { name: "دریافت روند" }).click();
    await expect(trend.getByRole("alert")).toBeVisible();
    await expect(trend.getByRole("table")).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

test("the Instagram expiry notice opens the authorized organization connection", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const connection = await db.socialConnection.create({
      data: {
        organizationId,
        ownerId,
        externalId: "110201",
        provider: "INSTAGRAM",
        label: "Synthetic account due for renewal",
        visibility: "PERSONAL",
        encryptedCredential: "synthetic-envelope-for-inbox-test",
        credentialExpiresAt: new Date(Date.now() - 3_600_000),
      },
    });
    await db.notification.create({
      data: {
        organizationId,
        connectionId: connection.id,
        recipientId: ownerId,
        kind: "INSTAGRAM_CREDENTIAL_EXPIRY",
        eventKey: "expiry-fixture-" + connection.id,
      },
    });
    const inbox = "/notifications/" + organizationId;
    await page.goto(inbox);
    await expect(
      page.getByRole("link", {
        name: "تاریخ انقضای مجوز اینستاگرام را بررسی کنید",
      }),
    ).toBeVisible();
    await page
      .getByRole("combobox", { name: "زبان", exact: true })
      .selectOption("en");
    const notice = page.getByRole("link", {
      name: "Check when your Instagram authorization expires",
    });
    await notice.click();
    await expect(page).toHaveURL(
      new RegExp(
        "/management\\?organization=" +
          organizationId +
          "#connection-" +
          connection.id +
          "$",
      ),
    );
    const record = page.locator("#connection-" + connection.id);
    await expect(record).toContainText("Synthetic account due for renewal");
    await expect(record).toContainText("مجوز منقضی");
    await db.socialConnection.update({
      where: { id: connection.id },
      data: { state: "DISCONNECTED", encryptedCredential: null },
    });
    await page.goto(inbox);
    await expect(
      page.getByText("اعلانی وجود ندارد.", { exact: true }),
    ).toBeVisible();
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
    await page.goto("/dashboard/" + organization.id);
    const shortcut = page.getByRole("banner").getByRole("link", {
      name: /صندوق اعلان/,
    });
    await expect(shortcut).toContainText("۱ خوانده‌نشده");
    await shortcut.click();
    await expect(page.getByText("خوانده‌نشده: ۱")).toBeVisible();
    await page
      .getByRole("button", { name: "علامت خوانده‌شده", exact: true })
      .click();
    await expect(page.getByText("خوانده‌نشده: ۰")).toBeVisible();
    await expect(shortcut).toContainText("۰ خوانده‌نشده");
    await page.getByRole("button", { name: "بایگانی", exact: true }).click();
    await expect(page.getByText("اعلانی وجود ندارد.")).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});

test("notification preferences persist in Persian and English", async ({
  page,
}) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId } = await signInStorageManager(db, page);
    await page.goto("/notifications/" + organizationId);
    await page
      .getByRole("combobox", { name: "زبان", exact: true })
      .selectOption("en");
    const preferences = page.getByRole("region", {
      name: "In-app notification preferences",
    });
    const completed = preferences.getByRole("checkbox", {
      name: "Completed workload reports",
    });
    await expect(completed).toBeChecked();
    await completed.uncheck();
    await preferences.getByRole("button", { name: "Save preferences" }).click();
    await expect(preferences.getByText("Preferences saved.")).toBeVisible();
    await page.reload();
    const saved = page.getByRole("checkbox", {
      name: "آماده شدن گزارش حجم کار",
    });
    await expect(saved).toBeVisible();
    await expect(saved).not.toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: "تخصیص پرونده" }),
    ).toBeChecked();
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

test("source registration proposals preserve evidence, decisions and suspended enrollment without starting monitoring", async ({
  page,
}, testInfo) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const connection = await db.socialConnection.create({
      data: {
        organizationId,
        ownerId,
        externalId: randomUUID(),
        label: "Controlled proposal bot",
        provider: "TELEGRAM",
        visibility: "PERSONAL",
        state: "CONNECTED",
        encryptedCredential: "synthetic-envelope-for-proposals",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        organizationId,
        ownerId,
        connectionId: connection.id,
        provider: "TELEGRAM",
        identifier: "proposal_anchor",
        canonicalUrl: "https://t.me/proposal_anchor",
        accessState: "AUTHORIZED",
      },
    });
    const links = [
      "https://t.me/first_proposal",
      "https://t.me/second_proposal",
    ];
    const observations: string[] = [];
    for (const text of links) {
      const content = await db.collectedContent.create({
        data: {
          organizationId,
          sourceId: source.id,
          externalId: randomUUID(),
          firstObservedAt: new Date(),
        },
      });
      const version = await db.contentVersion.create({
        data: {
          organizationId,
          contentId: content.id,
          digest: randomUUID(),
          text,
          normalizedText: text,
        },
      });
      const observation = await db.contentObservation.create({
        data: {
          organizationId,
          contentId: content.id,
          versionId: version.id,
          observationKey: randomUUID(),
          observedAt: new Date(),
        },
      });
      observations.push(observation.id);
    }
    await page.goto("/sources/" + organizationId + "/" + source.id);
    const tab = page.getByRole("tab", { name: "پیشنهادها" });
    await tab.click();
    await page
      .getByRole("button", { name: "دریافت زمان‌بندی پیشنهادها" })
      .click();
    const automatic = page.getByRole("checkbox", {
      name: "یافتن خودکار پیشنهادها",
    });
    await expect(automatic).not.toBeChecked();
    await automatic.check();
    await page.getByRole("combobox", { name: "فاصلهٔ بررسی" }).selectOption("6");
    await page
      .getByRole("button", { name: "ذخیرهٔ زمان‌بندی پیشنهادها" })
      .click();
    await expect(page.getByText("زمان‌بندی پیشنهادها ذخیره شد.")).toBeVisible();
    await expect(page.getByText("بررسی بعدی", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "یافتن پیوندهای پیشنهادی" }).click();
    await expect(
      page.getByText("در انتظار بررسی", { exact: true }),
    ).toHaveCount(2);
    if (process.env.KAVOSH_CAPTURE_UI_AUDIT === "1")
      await page
        .getByRole("region", { name: "پیشنهادهای ثبت منبع" })
        .screenshot({
          path: testInfo.outputPath("registration-proposals-fa.png"),
        });
    expect(await db.monitoringSource.count({ where: { organizationId } })).toBe(
      1,
    );
    const language = page.getByLabel("زبان پیشنهادها / Suggestions language");
    await language.selectOption("en");
    const panel = page.getByRole("region", {
      name: "Source registration proposals",
    });
    const proposal = (index: number) =>
      panel.getByRole("listitem").filter({
        has: page.getByRole("heading", { name: links[index], exact: true }),
      });
    const first = proposal(0);
    const second = proposal(1);
    await expect(
      first.getByRole("link", { name: "View link in archive" }),
    ).toHaveAttribute(
      "href",
      new RegExp("observation=" + observations[0] + "&source=" + source.id),
    );
    const oldEvidence = await db.contentObservation.findUniqueOrThrow({
      where: { id: observations[0] },
    });
    await db.registrationProposal.updateMany({
      where: {
        organizationId,
        sourceId: source.id,
        observationId: observations[0],
      },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const freshEvidence = await db.contentObservation.create({
      data: {
        organizationId,
        contentId: oldEvidence.contentId,
        versionId: oldEvidence.versionId,
        observationKey: randomUUID(),
        observedAt: new Date(),
      },
    });
    await panel.getByRole("button", { name: "Load saved proposals" }).click();
    await expect(first.getByRole("status")).toHaveText("Expired");
    await expect(
      first.getByRole("button", { name: "Register suspended source" }),
    ).toHaveCount(0);
    await first
      .getByRole("button", { name: "Renew with fresh evidence" })
      .click();
    await expect(first.getByRole("status")).toHaveText("Pending review");
    await expect(
      first.getByRole("link", { name: "View link in archive" }),
    ).toHaveAttribute(
      "href",
      new RegExp("observation=" + freshEvidence.id + "&source=" + source.id),
    );
    await first.getByText("Details and review history").click();
    await expect(
      first
        .getByRole("listitem")
        .filter({ hasText: "Renew with fresh evidence" }),
    ).toBeVisible();
    await first.getByText("Provider capabilities").click();
    await expect(
      first.getByText("Historical content", { exact: true }),
    ).toBeVisible();
    await first.getByRole("button", { name: "Useful link" }).click();
    await expect(
      first.getByRole("listitem").filter({ hasText: "Useful link" }),
    ).toBeVisible();
    await second.getByRole("button", { name: "Dismiss registration" }).click();
    await expect(second.getByRole("status")).toHaveText("Dismissed");
    await first
      .getByRole("button", { name: "Register suspended source" })
      .click();
    await expect(first.getByRole("status")).toHaveText("Accepted");
    const registered = await db.monitoringSource.findFirstOrThrow({
      where: { organizationId, identifier: "first_proposal" },
      include: { collectionSchedule: true, collectionRuns: true },
    });
    expect(registered).toMatchObject({
      ownerId,
      connectionId: connection.id,
      state: "SUSPENDED",
      accessState: "UNVERIFIED",
      visibility: "PERSONAL",
      collectionSchedule: null,
      collectionRuns: [],
    });
    expect(await db.monitoringSource.count({ where: { organizationId } })).toBe(
      2,
    );
    await page.reload();
    await tab.click();
    await language.selectOption("en");
    const loadSchedule = panel.getByRole("button", {
      name: "Load proposal schedule",
    });
    await loadSchedule.click();
    const enabled = panel.getByRole("checkbox", {
      name: "Find proposals automatically",
    });
    await expect(enabled).toBeChecked();
    await expect(
      panel.getByRole("combobox", { name: "Check interval" }),
    ).toHaveValue("6");
    await enabled.uncheck();
    await panel.getByRole("button", { name: "Save proposal schedule" }).click();
    await expect(panel.getByText("Automatic checks are off.")).toBeVisible();
    const reload = panel.getByRole("button", { name: "Load saved proposals" });
    await reload.click();
    await expect(
      first.getByRole("link", { name: "Open registered source" }),
    ).toHaveAttribute(
      "href",
      "/sources/" + organizationId + "/" + registered.id,
    );
    await expect(second.getByRole("status")).toHaveText("Dismissed");
    if (process.env.KAVOSH_CAPTURE_UI_AUDIT === "1")
      await panel.screenshot({
        path: testInfo.outputPath("registration-decisions-en.png"),
      });
    await page.getByRole("tab", { name: "نمای کلی" }).click();
    await tab.click();
    await expect(panel.getByText(links[0], { exact: true })).toHaveCount(0);
    await db.socialConnection.update({
      where: { id: connection.id },
      data: { state: "DISCONNECTED", encryptedCredential: null },
    });
    await reload.click();
    await expect(panel.getByRole("alert")).toBeVisible();
    await expect(panel.getByText(links[0], { exact: true })).toHaveCount(0);
    await expect(panel.getByText(links[1], { exact: true })).toHaveCount(0);
    await loadSchedule.click();
    await expect(panel.getByRole("alert")).toHaveText(
      "You cannot access these proposals.",
    );
    await expect(enabled).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

test("topic content groups preserve evidence and human review until source or connection revocation", async ({
  page,
}, testInfo) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.KAVOSH_TEST_DATABASE_URL,
    }),
  });
  try {
    const { organizationId, ownerId } = await signInStorageManager(db, page);
    const connection = await db.socialConnection.create({
      data: {
        organizationId,
        ownerId,
        provider: "TELEGRAM",
        label: "Controlled cluster fixture",
        visibility: "PERSONAL",
        externalId: randomUUID(),
        encryptedCredential: "synthetic-envelope",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        organizationId,
        ownerId,
        connectionId: connection.id,
        provider: "TELEGRAM",
        identifier: "group_fixture",
        externalSourceId: "-10012345",
        canonicalUrl: "https://t.me/group_fixture",
        accessState: "AUTHORIZED",
      },
    });
    const topic = await db.matchingTopic.create({
      data: {
        organizationId,
        name: "موضوع گروه‌بندی",
        visibility: "PERSONAL",
        ownerId,
      },
    });
    const rule = await db.matchingRule.create({
      data: {
        organizationId,
        ownerId,
        name: "قاعدهٔ گروه‌بندی",
        topicId: topic.id,
      },
    });
    await db.matchingRuleVersion.create({
      data: {
        organizationId,
        ruleId: rule.id,
        version: 1,
        topicId: topic.id,
        definition: {},
      },
    });
    const evidence: string[] = [];
    const text = "کاوش آزمایشی گزارش پایش روزانه";
    for (let i = 0; i < 2; i++) {
      const observedAt = new Date(Date.now() - 60000 * (i + 1));
      const content = await db.collectedContent.create({
        data: {
          organizationId,
          sourceId: source.id,
          externalId: randomUUID(),
          firstObservedAt: observedAt,
        },
      });
      const version = await db.contentVersion.create({
        data: {
          organizationId,
          contentId: content.id,
          digest: randomUUID(),
          text,
          normalizedText: text,
        },
      });
      const observation = await db.contentObservation.create({
        data: {
          organizationId,
          contentId: content.id,
          versionId: version.id,
          observedAt,
          observationKey: randomUUID(),
        },
      });
      await db.observationMatch.create({
        data: {
          organizationId,
          ruleId: rule.id,
          version: 1,
          observationId: observation.id,
          spans: [],
        },
      });
      evidence.push(observation.id);
    }
    const open = async () => {
      await page.goto("/management");
      const editor = page.getByRole("region", { name: "آزمون قاعدهٔ تطبیق" });
      await editor.getByText("موضوع‌ها", { exact: true }).click();
      await editor
        .getByRole("button", { name: "آمار موضوع", exact: true })
        .click();
      return editor;
    };
    await open();
    const panel = page.getByRole("region", { name: "گروه‌های محتوای موضوع" });
    await panel.getByLabel("بازهٔ گروه‌بندی (روز)").selectOption("7");
    await panel.getByRole("button", { name: "گروه‌بندی و ذخیره" }).click();
    const group = panel.getByRole("region", { name: /محتوای تکراری/u });
    await expect(group.getByRole("link")).toHaveCount(2);
    const targets = await group
      .getByRole("link")
      .evaluateAll((nodes) =>
        nodes.map((node) =>
          new URL((node as HTMLAnchorElement).href).searchParams.toString(),
        ),
      );
    expect(
      targets
        .map((query) => new URLSearchParams(query).get("observation"))
        .sort(),
    ).toEqual(evidence.sort());
    for (const query of targets)
      expect(new URLSearchParams(query).get("topicId")).toBe(topic.id);
    await panel.getByRole("button", { name: "تأیید این تحلیل" }).click();
    await panel.getByText("خلاصهٔ آماری موضوع و شواهد").click();
    await expect(panel.getByTestId("topic-narrative")).toContainText(
      "در بازهٔ ۷ روزه",
    );
    await expect(
      panel.getByRole("link", { name: "نمونه", exact: true }).first(),
    ).toBeVisible();
    await expect(panel.getByRole("status")).toHaveText("تأییدشده");
    if (process.env.KAVOSH_CAPTURE_UI_AUDIT === "1")
      await panel.screenshot({
        path: testInfo.outputPath("topic-groups-fa.png"),
      });
    const editor = await open();
    await editor.getByLabel("زبان / Language").selectOption("en");
    const english = page.getByRole("region", { name: "Topic content groups" });
    const load = english.getByRole("button", { name: "Load grouping history" });
    await load.click();
    await expect(english.getByRole("status")).toHaveText("Confirmed");
    await expect(english.getByTestId("topic-narrative")).toContainText(
      "The 7-day analysis",
    );
    await english.getByRole("button", { name: "Dismiss analysis" }).click();
    await expect(english.getByRole("status")).toHaveText("Dismissed");
    if (process.env.KAVOSH_CAPTURE_UI_AUDIT === "1")
      await english.screenshot({
        path: testInfo.outputPath("topic-groups-en.png"),
      });
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "UNVERIFIED" },
    });
    await load.click();
    await expect(english.getByRole("status")).toHaveText(
      "No saved analyses are available.",
    );
    await expect(english.getByRole("link")).toHaveCount(0);
    await expect(english.getByTestId("topic-narrative")).toHaveCount(0);
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "AUTHORIZED" },
    });
    await load.click();
    await expect(english.getByRole("status")).toHaveText("Dismissed");
    await db.socialConnection.update({
      where: { id: connection.id },
      data: { state: "DISCONNECTED", encryptedCredential: null },
    });
    await load.click();
    await expect(english.getByRole("status")).toHaveText(
      "No saved analyses are available.",
    );
    await expect(english.getByRole("link")).toHaveCount(0);
    await expect(english.getByTestId("topic-narrative")).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});
