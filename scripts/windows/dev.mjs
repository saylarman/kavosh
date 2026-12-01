import { spawn } from "node:child_process";
import { mkdir, readFile, open, unlink } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { once } from "node:events";
import { randomUUID } from "node:crypto";

const state = ".kavosh/dev.json";
const required = ["DATABASE_URL", "PUBLIC_ORIGIN", "KAVOSH_API_ORIGIN"];
const withoutWorker = process.argv.includes("--without-worker");
if (!withoutWorker) required.push("REDIS_URL");
for (const name of required) {
  if (!process.env[name])
    throw new Error(name + " is required. See docs/NATIVE-WINDOWS-SETUP.md.");
}
let origin, apiOrigin;
try {
  origin = new URL(process.env.PUBLIC_ORIGIN);
  apiOrigin = new URL(process.env.KAVOSH_API_ORIGIN);
} catch {
  throw new Error("Invalid local application origin.");
}
if (
  origin.origin !== process.env.PUBLIC_ORIGIN ||
  !["localhost", "127.0.0.1"].includes(origin.hostname) ||
  apiOrigin.origin !== process.env.KAVOSH_API_ORIGIN ||
  apiOrigin.hostname !== "127.0.0.1" ||
  apiOrigin.protocol !== "http:" ||
  origin.protocol !== "http:" ||
  apiOrigin.port !== (process.env.PORT ?? "3001") ||
  process.env.HOST !== "127.0.0.1"
) {
  throw new Error(
    "Development origins must use HTTP loopback and match the configured API port.",
  );
}
await mkdir(".kavosh/logs", { recursive: true });
const token = randomUUID();
const handle = await open(state, "wx", 0o600);
const children = [];
try {
  await handle.writeFile(
    JSON.stringify({
      pid: process.pid,
      token,
      startedAt: Date.now(),
      apiOrigin: apiOrigin.origin,
    }),
  );
  await handle.close();
  console.log("Kavosh development supervisor started. Logs: .kavosh/logs");
  let end;
  const stopped = new Promise((resolve) => {
    end = resolve;
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => end(0));
  const timer = setInterval(async () => {
    try {
      if ((await readFile(".kavosh/stop-" + token, "utf8")) === token) end(0);
    } catch (error) {
      if (error.code !== "ENOENT") end(1);
    }
  }, 400);
  const apps = {
    api: ["dist/apps/api/src/main.js"],
    web: ["scripts/windows/web.mjs", origin.port || "80"],
    worker: ["dist/apps/worker/src/main.js"],
  };
  if (withoutWorker) delete apps.worker;
  try {
    for (const [name, args] of Object.entries(apps)) {
      const child = spawn(process.execPath, args, {
        stdio: ["ignore", "pipe", "pipe", "ipc"],
        windowsHide: true,
      });
      const log = createWriteStream(".kavosh/logs/" + name + ".log", {
        flags: "a",
      });
      children.push({ child, log });
      child.stdout.pipe(log, { end: false });
      child.stderr.pipe(log, { end: false });
      child.on("error", () => end(1));
      child.once("exit", () => end(1));
    }
    process.exitCode = await stopped;
  } finally {
    clearInterval(timer);
  }
} finally {
  await Promise.all(
    children.map(async ({ child, log }) => {
      if (child.exitCode === null && child.signalCode === null && child.pid) {
        const exited = once(child, "exit").catch(() => undefined);
        if (child.connected) child.send("kavosh:shutdown", () => {});
        const deadline = setTimeout(() => child.kill(), 5000);
        await exited;
        clearTimeout(deadline);
      }
      log.end();
    }),
  );
  await unlink(state);
  await unlink(".kavosh/stop-" + token).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}
