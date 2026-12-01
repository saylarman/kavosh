import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import { hashPassword } from "../../apps/api/src/identity/credentials";

test("an authenticated administrator manages teams, organizations and roles in the Persian workspace", async ({
  page,
}) => {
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
  } finally {
    await db.$disconnect();
  }
});
