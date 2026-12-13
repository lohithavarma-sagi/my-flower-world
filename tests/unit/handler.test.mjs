// The Lambda entry points, fed API Gateway (HTTP API v2) and scheduler events.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("API Lambda handler and worker handler", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mfw-lambda-"));
  Object.assign(process.env, { STORAGE: "local", LOCAL_DATA_DIR: dir, APP_ACCESS_KEY: "k".repeat(20), TEXT_PROVIDER: "mock", IMAGE_PROVIDER: "mock" });
  try {
    const { handler } = await import("../../backend/src/handlers/api.js");
    const event = (method, rawPath, body, key = "k".repeat(20)) => ({
      version: "2.0", rawPath, headers: { "x-app-key": key, "content-type": "application/json" },
      requestContext: { http: { method } }, body: body ? Buffer.from(JSON.stringify(body)).toString("base64") : undefined, isBase64Encoded: Boolean(body),
    });
    const health = await handler(event("GET", "/api/health"));
    assert.equal(health.statusCode, 200);
    assert.equal((await handler(event("GET", "/api/settings", null, "bad"))).statusCode, 401);
    const put = await handler(event("PUT", "/api/settings", { reminders: { enabled: true } }));
    assert.equal(put.statusCode, 200);
    assert.equal(JSON.parse(put.body).settings.reminders.enabled, true);

    const worker = await import("../../backend/src/handlers/worker.js");
    const out = await worker.handler({ type: "tick" });
    assert.ok(Array.isArray(out.done));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
