import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../apps/api/src/identity/credentials.ts";

const connectionString = process.env.KAVOSH_TEST_DATABASE_URL;
const password = process.env.KAVOSH_SYNTHETIC_PASSWORD;
if (!connectionString || !password) {
  throw new Error(
    "Set KAVOSH_TEST_DATABASE_URL and KAVOSH_SYNTHETIC_PASSWORD for the synthetic seed",
  );
}
const target = new URL(connectionString);
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
  target.pathname !== "/kavosh_test"
) {
  throw new Error(
    "The synthetic seed is restricted to the local kavosh_test database",
  );
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
try {
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (transaction) => {
    const organization = await transaction.organization.upsert({
      where: { slug: "synthetic-organization" },
      create: { slug: "synthetic-organization", name: "سازمان آزمایشی" },
      update: {},
    });
    const role = await transaction.role.upsert({
      where: {
        organizationId_name: {
          organizationId: organization.id,
          name: "Reviewer",
        },
      },
      create: { organizationId: organization.id, name: "Reviewer" },
      update: {},
    });
    const user = await transaction.user.upsert({
      where: { email: "reviewer@example.invalid" },
      create: {
        email: "reviewer@example.invalid",
        passwordHash,
        verifiedAt: new Date(),
      },
      update: {},
    });
    await transaction.membership.upsert({
      where: {
        organizationId_userId: {
          organizationId: organization.id,
          userId: user.id,
        },
      },
      create: {
        organizationId: organization.id,
        userId: user.id,
        roleId: role.id,
      },
      update: {},
    });
  });
} finally {
  await db.$disconnect();
}
