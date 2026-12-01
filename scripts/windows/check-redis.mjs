import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Queue, QueueEvents, Worker } from "bullmq";
import { readRedisConnection } from "../../packages/config/redis.ts";

const connection = readRedisConnection(process.env.KAVOSH_TEST_REDIS_URL);
const name = "kavosh-acceptance-" + randomUUID();
const queue = new Queue(name, { connection });
const events = new QueueEvents(name, { connection });
const worker = new Worker(
  name,
  async (job) => {
    if (job.attemptsMade === 0) throw new Error("synthetic retry");
    assert.ok(job.token, "job lock token");
    return { processed: true };
  },
  { connection },
);
for (const component of [queue, events, worker]) {
  component.on("error", () =>
    console.error("BullMQ compatibility probe connection error"),
  );
}
const timeout = setTimeout(() => {
  console.error("BullMQ compatibility probe timed out.");
  process.exit(1);
}, 20000);
try {
  await Promise.all([
    queue.waitUntilReady(),
    events.waitUntilReady(),
    worker.waitUntilReady(),
  ]);
  const redis = await queue.client;
  assert.equal(await redis.ping(), "PONG");
  assert.equal(await redis.eval("return 1", 0), 1);
  const started = Date.now();
  const job = await queue.add(
    "compatibility",
    {},
    { delay: 250, attempts: 2, backoff: { type: "fixed", delay: 250 } },
  );
  assert.deepEqual(await job.waitUntilFinished(events, 10000), {
    processed: true,
  });
  assert.ok(
    Date.now() - started >= 400,
    "delay and backoff submitted through Redis",
  );
  assert.equal((await queue.getJob(job.id)).attemptsMade, 2);
  console.log(
    "Verified BullMQ delay, retry, backoff, locking and completion events in an isolated queue.",
  );
} finally {
  await worker.close();
  await events.close();
  await queue.obliterate();
  await queue.close();
  clearTimeout(timeout);
}
