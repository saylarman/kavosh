import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../apps/api/src/identity/credentials";

test("authenticated Edge audit captures a populated source and its revoked state", async ({
  page,
}, testInfo) => {
  const database = process.env.KAVOSH_TEST_DATABASE_URL;
  expect(new URL(database ?? "about:blank").pathname).toBe("/kavosh_test");
  const apiPort = Number(process.env.KAVOSH_E2E_API_PORT);
  expect(apiPort).toBeGreaterThan(1024);
  expect(apiPort).toBeLessThan(65536);
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: database }),
  });
  try {
    const org = await db.organization.create({
      data: { slug: randomUUID(), name: "Synthetic visual audit" },
    });
    const role = await db.role.create({
      data: { organizationId: org.id, name: "Reviewer" },
    });
    const owner = await db.user.create({
      data: { email: "source-owner@example.invalid", verifiedAt: new Date() },
    });
    const password = "Synthetic visual audit " + randomUUID();
    const reviewer = await db.user.create({
      data: {
        email: "source-reviewer@example.invalid",
        verifiedAt: new Date(),
        passwordHash: await hashPassword(password),
      },
    });
    for (const actor of [owner, reviewer]) {
      await db.membership.create({
        data: { organizationId: org.id, roleId: role.id, userId: actor.id },
      });
    }
    const connection = await db.socialConnection.create({
      data: {
        organizationId: org.id,
        ownerId: owner.id,
        externalId: randomUUID(),
        label: "Synthetic audit bot",
        provider: "TELEGRAM",
        visibility: "ORGANIZATION",
        encryptedCredential: "synthetic-envelope-for-ui-audit",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        organizationId: org.id,
        ownerId: owner.id,
        connectionId: connection.id,
        provider: "TELEGRAM",
        identifier: "synthetic_audit_channel",
        canonicalUrl: "https://t.me/synthetic_audit_channel",
        visibility: "ORGANIZATION",
        accessState: "AUTHORIZED",
      },
    });
    const observed = new Date("2026-12-01T10:00:00Z");
    await db.collectionRun.create({
      data: {
        organizationId: org.id,
        sourceId: source.id,
        actorId: owner.id,
        key: "synthetic-audit-snapshot",
        trigger: "MANUAL",
        status: "COMPLETED",
        availableAt: observed,
        finishedAt: observed,
        metadata: {
          title: "Synthetic audit channel",
          description: "Synthetic audit content",
          memberCount: 123,
        },
      },
    });
    // Keep requests on the isolated API even when the shared build uses a different upstream port.
    await page.route("**/api/v1/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const response = await route.fetch({
        url: "http://127.0.0.1:" + apiPort + url.pathname + url.search,
        headers: await request.allHeaders(),
      });
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/sessions");
    await page.getByLabel("ایمیل").fill(reviewer.email);
    await page.getByLabel("گذرواژه").fill(password);
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "خروج", exact: true }),
    ).toBeVisible();
    await page.goto("/sources/" + org.id + "/" + source.id);
    const profile = page.getByRole("region", { name: "نمایه و تاریخچهٔ منبع" });
    await expect(
      profile.getByText("Synthetic audit channel", { exact: true }).first(),
    ).toBeVisible();
    if (process.env.KAVOSH_CAPTURE_UI_AUDIT === "1") {
      await expect(page.getByLabel("سازمان فعال")).toBeVisible();
      await page.screenshot({
        fullPage: true,
        path: testInfo.outputPath("source-360-desktop-fa.png"),
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "باز کردن منو" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath("workspace-drawer-mobile-fa.png"),
      });
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { visibility: "PERSONAL" },
    });
    const denied = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
        "/api/v1/organizations/" + org.id + "/sources/" + source.id,
    );
    await page.reload();
    expect((await denied).status()).toBe(403);
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      "برای مشاهدهٔ این منبع دسترسی ندارید.",
    );
    await expect(
      page.getByText("Synthetic audit channel", { exact: true }),
    ).toHaveCount(0);
    if (process.env.KAVOSH_CAPTURE_UI_AUDIT === "1") {
      await page.screenshot({
        path: testInfo.outputPath("source-360-revoked-fa.png"),
      });
    }
  } finally {
    try {
      await page.unrouteAll({ behavior: "wait" });
    } finally {
      await db.$disconnect();
    }
  }
});
