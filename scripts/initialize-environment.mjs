import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

let configuration = await readFile(
  new URL("../.env.example", import.meta.url),
  "utf8",
);
for (const name of ["KAVOSH_CREDENTIAL_KEY", "KAVOSH_SESSION_SECRET"]) {
  const pattern = new RegExp("^" + name + "=$", "m");
  if (!pattern.test(configuration))
    throw new Error("Missing blank template field " + name);
  configuration = configuration.replace(
    pattern,
    name + "=" + randomBytes(32).toString("hex"),
  );
}
await writeFile(".env", configuration, { flag: "wx", mode: 0o600 });
console.log(
  "Created .env. Restrict its ACL and configure database, queue, origins and storage.",
);
