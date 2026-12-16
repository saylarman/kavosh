import { createServer } from "node:http";
import next from "next";

const port = Number(process.argv[2]);
const hostname = "127.0.0.1";
const app = next({
  dev: !process.argv.includes("--operational"),
  dir: "apps/web",
  hostname,
  port,
});
await app.prepare();
const handler = app.getRequestHandler();
const server = createServer(
  (request, response) => void handler(request, response),
);
server.listen(port, hostname, () =>
  console.log("Kavosh web listening on port " + port),
);

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.closeIdleConnections();
  try {
    await Promise.all([
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
      app.close(),
    ]);
  } catch {
    process.exitCode = 1;
  } finally {
    if (process.connected) process.disconnect();
  }
}
process.on("message", (message) => {
  if (message === "kavosh:shutdown") void close();
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void close());
