import pg from "pg";
import { Queue } from "bullmq";
import { readRedisConnection } from "../../packages/config/redis.ts";

const timeout = setTimeout(() => {
  console.error("Service preflight timed out");
  process.exit(1);
}, 20000);
try {
  const dbUrl = new URL(process.env.DATABASE_URL);
  const redis = new URL(process.env.REDIS_URL);
  const local = (url) =>
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    (!local(dbUrl) && dbUrl.search !== "?sslmode=verify-full") ||
    (!local(redis) && redis.protocol !== "rediss:") ||
    !redis.password ||
    dbUrl.pathname !== "/kavosh"
  )
    throw Error();
  const client = new pg.Client({ connectionString: dbUrl.href });
  await client.connect();
  const { rows } =
    await client.query(`SELECT has_schema_privilege('public','CREATE') AND NOT EXISTS
    (SELECT FROM pg_tables WHERE schemaname='public') AND NOT
    (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS ready FROM pg_roles WHERE rolname=current_user`);
  await client.end();
  if (!rows[0]?.ready) throw Error();
  const queue = new Queue("kavosh", {
    connection: readRedisConnection(redis.href),
    skipMetasUpdate: true,
  });
  queue.on("error", () => {});
  const conn = await queue.client;
  if (
    (await conn.ping()) !== "PONG" ||
    (await conn.dbsize()) !== 0 ||
    !(await conn.info("memory")).includes("maxmemory_policy:noeviction")
  )
    throw Error();
  await queue.close();
  clearTimeout(timeout);
} catch {
  console.error(
    "Require empty dedicated PostgreSQL and Redis, restricted database owner, noeviction and secure remote connections.",
  );
  process.exit(1);
}
