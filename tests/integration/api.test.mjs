import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";

test(
  "versioned API serves health, correlation and OpenAPI",
  { timeout: 15000 },
  async (context) => {
    process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
    const app = await createApp();
    context.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const health = await fetch(base + "/api/v1/health");
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });
    assert.match(health.headers.get("x-correlation-id"), /^[a-f0-9-]{36}$/);
    const specification = await (await fetch(base + "/api/docs-json")).json();
    assert.ok(specification.paths["/api/v1/health"]);
  },
);
