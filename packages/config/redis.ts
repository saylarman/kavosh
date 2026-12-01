import type { ConnectionOptions } from "bullmq";

export function readRedisConnection(
  value: string | undefined,
): ConnectionOptions {
  if (!value) throw new Error("REDIS_URL is required for the worker");
  let endpoint: URL;
  try {
    endpoint = new URL(value);
    if (
      !["redis:", "rediss:"].includes(endpoint.protocol) ||
      !endpoint.hostname ||
      endpoint.hash ||
      endpoint.search ||
      !/^(?:\/\d{1,4}|\/)?$/u.test(endpoint.pathname)
    ) {
      throw new Error();
    }
    const host = endpoint.hostname.replace(/^\[|\]$/gu, "");
    return {
      host,
      port: Number(endpoint.port || 6379),
      db: Number(endpoint.pathname.slice(1) || 0),
      username: decodeURIComponent(endpoint.username) || undefined,
      password: decodeURIComponent(endpoint.password) || undefined,
      tls: endpoint.protocol === "rediss:" ? { servername: host } : undefined,
    };
  } catch {
    throw new Error("REDIS_URL must be a valid redis or rediss service URL");
  }
}
