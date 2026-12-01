import { Worker } from "bullmq";

const endpoint = new URL(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
if (endpoint.protocol !== "redis:" && endpoint.protocol !== "rediss:") {
  throw new Error("REDIS_URL must use redis or rediss");
}
const worker = new Worker(
  "kavosh",
  async (job) => {
    throw new Error("Unsupported job type: " + job.name);
  },
  {
    connection: {
      host: endpoint.hostname,
      port: Number(endpoint.port || 6379),
      username: decodeURIComponent(endpoint.username) || undefined,
      password: decodeURIComponent(endpoint.password) || undefined,
      tls:
        endpoint.protocol === "rediss:"
          ? { servername: endpoint.hostname }
          : undefined,
    },
  },
);
worker.on("error", () => console.error("Queue connection error"));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void worker.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}
