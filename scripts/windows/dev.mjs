import { spawn } from "node:child_process";
import {
  access,
  mkdir,
  readFile,
  open,
  realpath,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { constants, createWriteStream } from "node:fs";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { isAbsolute, relative, sep } from "node:path";
import { FilesystemStorage } from "../../packages/storage/filesystem.ts";
import { readRedisConnection } from "../../packages/config/redis.ts";

const state = ".kavosh/dev.json";
const required = ["DATABASE_URL", "PUBLIC_ORIGIN", "KAVOSH_API_ORIGIN"];
const withoutWorker = process.argv.includes("--without-worker");
const operational = process.argv.includes("--operational");
const checkOperational = process.argv.includes("--check-operational");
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
const ownerRuntime = operational || checkOperational;
const loopbackWeb = ["localhost", "127.0.0.1"].includes(origin.hostname);
const webPort =
  process.env.KAVOSH_WEB_PORT ??
  (origin.protocol === "http:" ? origin.port || "80" : "3000");
if (
  origin.origin !== process.env.PUBLIC_ORIGIN ||
  !(
    (loopbackWeb && origin.protocol === "http:") ||
    (ownerRuntime && origin.protocol === "https:")
  ) ||
  apiOrigin.origin !== process.env.KAVOSH_API_ORIGIN ||
  apiOrigin.hostname !== "127.0.0.1" ||
  apiOrigin.protocol !== "http:" ||
  apiOrigin.port !== (process.env.PORT ?? "3001") ||
  process.env.HOST !== "127.0.0.1" ||
  !/^[1-9]\d{0,4}$/u.test(webPort) ||
  Number(webPort) > 65535 ||
  webPort === apiOrigin.port ||
  (origin.protocol === "http:" && webPort !== (origin.port || "80"))
) {
  throw new Error(
    "Check the canonical web origin and the distinct loopback API and web ports.",
  );
}
const webLoopback = "http://127.0.0.1:" + webPort;
const storageRoot = process.env.KAVOSH_STORAGE_ROOT;
function containsDirectory(parent, child) {
  const difference = relative(parent, child);
  return (
    !isAbsolute(difference) &&
    difference !== ".." &&
    !difference.startsWith(".." + sep)
  );
}
if (operational || checkOperational) {
  if (process.versions.node.split(".")[0] !== "24")
    throw new Error("Operational startup requires Node.js 24 LTS.");
  if (!/^[0-9a-f]{64}$/iu.test(process.env.KAVOSH_CREDENTIAL_KEY ?? ""))
    throw new Error(
      "Configure KAVOSH_CREDENTIAL_KEY as 64 hexadecimal characters.",
    );
  if (!storageRoot || process.env.KAVOSH_STORAGE_DRIVER !== "filesystem")
    throw new Error(
      "Operational startup requires the configured filesystem storage root.",
    );
  readRedisConnection(process.env.REDIS_URL);
  try {
    await FilesystemStorage.create(
      storageRoot,
      Number(process.env.KAVOSH_STORAGE_MAX_BYTES ?? 10_485_760),
    );
    const [directory, webDirectory, repository] = await Promise.all([
      realpath(storageRoot),
      realpath("apps/web"),
      realpath("."),
    ]);
    if (
      containsDirectory(webDirectory, directory) ||
      containsDirectory(directory, repository)
    )
      throw new Error();
    const probe = storageRoot + "/.startup-" + randomUUID();
    const storageHandle = await open(probe, "wx", 0o600);
    try {
      await storageHandle.writeFile("kavosh");
      if ((await readFile(probe, "utf8")) !== "kavosh") throw new Error();
    } finally {
      await storageHandle.close();
      await unlink(probe);
    }
  } catch {
    throw new Error(
      "Protected storage must be writable and separate from the web directory and repository root.",
    );
  }
}
if (checkOperational) {
  console.log(
    "Verified Node.js, loopback configuration and protected storage write/read.",
  );
  process.exit(0);
}
await mkdir(".kavosh/logs", { recursive: true });
const token = randomUUID();
const handle = await open(state, "wx", 0o600);
const children = [];
const healthPath = ".kavosh/health-" + token + ".json";
const pendingHealth = healthPath + ".tmp";
const operationalEnv = operational
  ? { ...process.env, NODE_ENV: "production" }
  : process.env;
async function responds(url) {
  return fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(2000),
  })
    .then((response) => {
      void response.body?.cancel().catch(() => undefined);
      return response.ok;
    })
    .catch(() => false);
}
try {
  await handle.writeFile(
    JSON.stringify({
      pid: process.pid,
      token,
      startedAt: Date.now(),
      apiOrigin: apiOrigin.origin,
      webOrigin: origin.origin,
    }),
  );
  await handle.close();
  console.log("Starting Kavosh. Component logs: .kavosh/logs");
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
    web: [
      "scripts/windows/web.mjs",
      webPort,
      ...(operational ? ["--operational"] : []),
    ],
    worker: ["dist/apps/worker/src/main.js"],
  };
  if (withoutWorker) delete apps.worker;
  let healthTimer;
  let probeRunning;
  let workerChild;
  let workerHealth;
  let startupReady = false;
  const deadline = Date.now() + (operational ? 60_000 : 120_000);
  async function checkHealth() {
    if (workerChild?.connected) workerChild.send("kavosh:health", () => {});
    const [database, web, storage] = await Promise.all([
      responds(new URL("/api/v1/health/ready", apiOrigin)),
      responds(webLoopback + "/"),
      storageRoot
        ? access(storageRoot, constants.R_OK | constants.W_OK).then(
            () => true,
            () => false,
          )
        : false,
    ]);
    const liveWorker = workerHealth && Date.now() - workerHealth.at < 8000;
    const health = {
      checkedAt: Date.now(),
      api: apiOrigin.origin,
      webUrl: origin.origin,
      webListener: webLoopback,
      database,
      web,
      storage,
      queue: withoutWorker ? null : Boolean(liveWorker && workerHealth.queue),
      worker: withoutWorker ? null : Boolean(liveWorker && workerHealth.worker),
    };
    health.ready =
      database &&
      web &&
      (storage || !operational) &&
      (withoutWorker || (health.queue && health.worker));
    if (health.ready && !startupReady) {
      startupReady = true;
      console.log(
        "Kavosh listener checks passed. Web origin: " +
          origin.origin +
          " Local listener: " +
          webLoopback +
          " API: " +
          apiOrigin.origin,
      );
      console.log(JSON.stringify(health));
    } else if (!startupReady && Date.now() >= deadline) {
      console.error(
        "Kavosh did not reach readiness. Check configuration and component logs.",
      );
      console.error(JSON.stringify(health));
      end(1);
    }
    await writeFile(pendingHealth, JSON.stringify(health), { mode: 0o600 });
    await rename(pendingHealth, healthPath);
  }
  try {
    for (const [name, args] of Object.entries(apps)) {
      const child = spawn(process.execPath, args, {
        env: operationalEnv,
        stdio: ["ignore", "pipe", "pipe", "ipc"],
        windowsHide: true,
      });
      const log = createWriteStream(".kavosh/logs/" + name + ".log", {
        flags: "a",
      });
      children.push({ child, log });
      log.on("error", () => {
        console.error("Could not write " + name + " logs.");
        end(1);
      });
      if (name === "worker") {
        workerChild = child;
        child.on("message", (message) => {
          if (message?.type === "kavosh:health")
            workerHealth = { ...message, at: Date.now() };
        });
      }
      child.stdout.pipe(log, { end: false });
      child.stderr.pipe(log, { end: false });
      child.on("error", () => {
        console.error("Could not start " + name + ".");
        end(1);
      });
      child.once("exit", () => end(1));
    }
    healthTimer = setInterval(() => {
      probeRunning ??= checkHealth()
        .catch(() => {
          console.error("Could not write Kavosh runtime health state.");
          end(1);
        })
        .finally(() => {
          probeRunning = undefined;
        });
    }, 2500);
    process.exitCode = await stopped;
  } finally {
    clearInterval(timer);
    clearInterval(healthTimer);
    await probeRunning;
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
  for (const path of [".kavosh/stop-" + token, healthPath, pendingHealth]) {
    await unlink(path).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}
