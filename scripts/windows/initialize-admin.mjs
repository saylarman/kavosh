import { Database } from "../../dist/apps/api/src/identity/database.js";
import { initializeAdministrator } from "../../dist/apps/api/src/identity/initial-administrator.js";

let db;
try {
  const url = new URL(process.env.DATABASE_URL);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.pathname !== "/kavosh" ||
    !url.username
  )
    throw new RangeError(
      "Configure the dedicated kavosh application database.",
    );
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 4096) throw new RangeError("Invalid input length.");
  }
  const { email, password } = JSON.parse(input);
  if (typeof email !== "string" || typeof password !== "string")
    throw new RangeError("Enter an email address and password.");
  db = new Database();
  const [target] = await db.$queryRaw`SELECT current_database() AS name`;
  if (target.name !== "kavosh")
    throw new RangeError(
      "Configure the dedicated kavosh application database.",
    );
  if (!(await initializeAdministrator(db, email, password)))
    throw new RangeError(
      "Administrator setup requires a fresh Kavosh database.",
    );
  console.log(
    "Initial administrator created. Sign in with the supplied account.",
  );
} catch (error) {
  console.error(
    error instanceof RangeError
      ? error.message
      : "Administrator setup failed. Verify configuration and migrations. If another setup just succeeded, sign in with that account.",
  );
  process.exitCode = 1;
} finally {
  await db?.$disconnect();
}
