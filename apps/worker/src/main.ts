import { Worker } from "bullmq";
import { readRedisConnection } from "../../../packages/config/redis";

const worker = new Worker(
  "kavosh",
  async () => {
    throw new Error("Unsupported Kavosh job type");
  },
  { connection: readRedisConnection(process.env.REDIS_URL) },
);

function log(event: string) {
  console.log(
    JSON.stringify({
      component: "worker",
      event,
      at: new Date().toISOString(),
    }),
  );
}
worker.on("error", () => log("queue.error"));
worker.on("ready", () => log("queue.ready"));

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  void worker.close().then(
    () => {
      if (process.connected) process.disconnect?.();
    },
    () => {
      process.exitCode = 1;
      if (process.connected) process.disconnect?.();
    },
  );
}
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, shutdown);
process.on("message", (message) => {
  if (message === "kavosh:shutdown") shutdown();
});
