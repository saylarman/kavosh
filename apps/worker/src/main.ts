import { runDueProposals } from "../../api/src/monitoring/registry";
import { dispatchAnalysis, runAnalysis } from "../../api/src/intelligence/runs";
import {
  dispatchStorageScans,
  runStorageScan,
} from "../../api/src/files/reconciliation-runs";
import {
  dispatchWorkloadExecutions,
  runWorkloadExecution,
} from "../../api/src/reports/workload-execution";
import { scheduleDueWorkloads } from "../../api/src/reports/workload-schedule";
import { Queue, Worker } from "bullmq";
import { readRedisConnection } from "../../../packages/config/redis";
import { Database } from "../../api/src/identity/database";
import {
  dispatchHistoricalMatchingJobs,
  runHistoricalMatchingJob,
} from "../../api/src/matching/historical-jobs";
import {
  dispatchObservations,
  processObservation,
} from "../../api/src/matching/pipeline";

import {
  dispatchCollection,
  scheduleDue,
  runCollection,
} from "../../api/src/monitoring/collection-engine";
import { TelegramBotAdapter } from "../../api/src/monitoring/providers";
import {
  InstagramOAuthTransport,
  maintainInstagramCredentials,
} from "../../api/src/monitoring/instagram-oauth";
import {
  dispatchProviderMedia,
  runProviderMedia,
} from "../../api/src/monitoring/telegram-media";

const provider = new TelegramBotAdapter();
const instagram = new InstagramOAuthTransport();
const connection = readRedisConnection(process.env.REDIS_URL);
const db = new Database();
const queue = new Queue("kavosh", { connection });
const attempts = 5;
const worker = new Worker(
  "kavosh",
  async (job) => {
    if (job.name === "replay-historical-matching") {
      const match = /^([0-9a-f-]{36})-([0-9]{1,10})$/u.exec(job.id ?? "");
      if (!match) throw new Error("Invalid historical matching job");
      return runHistoricalMatchingJob(db, match[1], Number(match[2]));
    }
    if (
      job.name === "collect-telegram-media" ||
      job.name === "collect-provider-media"
    ) {
      const match = /^([0-9a-f-]{36})-([0-3])$/u.exec(job.id ?? "");
      if (!match) throw new Error("Invalid provider media job");
      return runProviderMedia(db, provider, match[1], Number(match[2]));
    }
    if (job.name === "scan-protected-storage") {
      const match = /^([0-9a-f-]{36})-([0-9]{1,10})$/u.exec(job.id ?? "");
      if (!match) throw new Error("Invalid storage scan job");
      return runStorageScan(db, match[1], Number(match[2]));
    }
    if (job.name === "generate-workload-report") {
      const match = /^([0-9a-f-]{36})-([0-9]{1,10})$/u.exec(job.id ?? "");
      if (!match) throw new Error("Invalid report job");
      return runWorkloadExecution(db, match[1], Number(match[2]));
    }
    if (job.name === "analyze-observation") {
      const match = /^([0-9a-f-]{36})-([0-2])$/u.exec(job.id ?? "");
      if (!match) throw new Error("Invalid analysis job");
      return runAnalysis(db, match[1], Number(match[2]));
    }
    if (job.name === "collect-metadata") {
      const match = /^([0-9a-f-]{36})-([0-4])$/u.exec(job.id ?? "");
      if (!match) throw new Error("Invalid collection job");
      return runCollection(db, provider, match[1], Number(match[2]));
    }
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
let dispatchReady = false;
let nextCredentialMaintenance = 0;
async function pollInstagramCredentials() {
  const now = Date.now();
  if (now < nextCredentialMaintenance) return;
  nextCredentialMaintenance = now + 60_000;
  await maintainInstagramCredentials(db, instagram);
}
function poll() {
  if (running) return;
  running = Promise.allSettled([
    pollInstagramCredentials(),
    runDueProposals(db),
    dispatchHistoricalMatchingJobs(db, (id, generation) =>
      queue.add(
        "replay-historical-matching",
        {},
        {
          jobId: id + "-" + generation,
          removeOnComplete: true,
          removeOnFail: true,
        },
      ),
    ),
    dispatchStorageScans(db, (id, generation) =>
      queue.add(
        "scan-protected-storage",
        {},
        {
          jobId: id + "-" + generation,
          removeOnComplete: true,
          removeOnFail: true,
        },
      ),
    ),
    scheduleDueWorkloads(db).then(() =>
      dispatchWorkloadExecutions(db, (id, generation) =>
        queue.add(
          "generate-workload-report",
          {},
          {
            jobId: id + "-" + generation,
            removeOnComplete: true,
            removeOnFail: true,
          },
        ),
      ),
    ),
    dispatchAnalysis(db, (id, generation) =>
      queue.add(
        "analyze-observation",
        {},
        {
          jobId: id + "-" + generation,
          removeOnComplete: true,
          removeOnFail: true,
        },
      ),
    ),
    dispatchObservations(db, (id) =>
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
    ),
    dispatchProviderMedia(db, (id, generation) =>
      queue.add(
        "collect-provider-media",
        {},
        {
          jobId: id + "-" + generation,
          removeOnComplete: true,
          removeOnFail: true,
        },
      ),
    ),
    scheduleDue(db).then(() =>
      dispatchCollection(db, (id, generation) =>
        queue.add(
          "collect-metadata",
          {},
          {
            jobId: id + "-" + generation,
            removeOnComplete: true,
            removeOnFail: true,
          },
        ),
      ),
    ),
  ])
    .then((results) => {
      dispatchReady = results.every(({ status }) => status === "fulfilled");
      if (!dispatchReady) log("dispatch.error");
    })
    .finally(() => {
      running = undefined;
    });
}
const timer = setInterval(poll, 3000);
poll();

let closing = false;
let probing = false;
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
  if (message === "kavosh:health" && !probing && !closing) {
    probing = true;
    void queue.client
      .then((client) => client.get(queue.toKey("id")))
      .then(() => {
        if (process.connected)
          process.send?.(
            {
              type: "kavosh:health",
              queue: true,
              worker: worker.isRunning() && dispatchReady,
            },
            () => undefined,
          );
      })
      .catch(() => undefined)
      .finally(() => {
        probing = false;
      });
  }
});
