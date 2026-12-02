import { Queue, Worker } from "bullmq";
import { readRedisConnection } from "../../../packages/config/redis";
import { Database } from "../../api/src/identity/database";
import {
  dispatchObservations,
  processObservation,
} from "../../api/src/matching/pipeline";

const connection = readRedisConnection(process.env.REDIS_URL);
const db = new Database();
const queue = new Queue("kavosh", { connection });
const attempts = 5;
const worker = new Worker(
  "kavosh",
  async (job) => {
    if (
      job.name !== "match-observation" ||
      !job.id ||
      !/^[0-9a-f-]{36}$/u.test(job.id)
    )
      throw new Error("Unsupported Kavosh job type");
    try {
      await processObservation(db, job.id);
    } catch {
      if (job.attemptsMade + 1 >= attempts) {
        await db.monitoringOutbox.updateMany({
          where: { id: job.id, completedAt: null, failedAt: null },
          data: { failedAt: new Date() },
        });
      }
      throw new Error("Observation matching failed");
    }
  },
  { connection, concurrency: 2 },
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
queue.on("error", () => log("dispatch.queue_error"));
worker.on("ready", () => log("queue.ready"));

let running: Promise<void> | undefined;
function poll() {
  if (running) return;
  running = dispatchObservations(db, (id) =>
    queue.add(
      "match-observation",
      {},
      {
        jobId: id,
        attempts,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: true,
        removeOnFail: { count: 1000 },
      },
    ),
  )
    .catch(() => log("dispatch.error"))
    .finally(() => {
      running = undefined;
    });
}
const timer = setInterval(poll, 3000);
poll();

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(timer);
  void (async () => {
    try {
      await running;
      await worker.close();
    } finally {
      await Promise.allSettled([queue.close(), db.$disconnect()]);
    }
  })()
    .catch(() => {
      process.exitCode = 1;
    })
    .finally(() => {
      if (process.connected) process.disconnect?.();
    });
}
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, shutdown);
process.on("message", (message) => {
  if (message === "kavosh:shutdown") shutdown();
});
