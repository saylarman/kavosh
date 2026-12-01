import { createApp } from "./app";
import { readPort } from "../../../packages/config/env";

async function main() {
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(
    readPort(process.env.PORT, 3001),
    process.env.HOST ?? "127.0.0.1",
  );
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "API startup failed");
  process.exitCode = 1;
});
