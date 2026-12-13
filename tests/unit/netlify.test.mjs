// Netlify adapter: storage on a fake Netlify Blobs store, and worker tokens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createNetlifyStore, createNetlifyBlobs } from "../../backend/src/lib/netlify-storage.js";
import { workerToken, verifyWorkerToken } from "../../backend/src/handlers/netlify.js";

// In-memory stand-in for @netlify/blobs getStore(), same method shapes.
function fakeGetStore() {
  const stores = new Map();
  return (name) => {
    if (!stores.has(name)) {
      const data = new Map();
      stores.set(name, {
        data,
        async get(key, { type } = {}) {
          if (!data.has(key)) return null;
          const v = data.get(key).value;
          return type === "json" ? JSON.parse(v) : v;
        },
        async setJSON(key, value) {
          data.set(key, { value: JSON.stringify(value) });
        },
        async set(key, value, { metadata } = {}) {
          assert.ok(value instanceof ArrayBuffer, "binary is stored as an ArrayBuffer");
          data.set(key, { value, metadata });
        },
        async getWithMetadata(key) {
          if (!data.has(key)) return null;
          const { value, metadata } = data.get(key);
          return { data: value, metadata };
        },
        async delete(key) {
          data.delete(key);
        },
        async list({ prefix = "" } = {}) {
          return { blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
        },
      });
    }
    return stores.get(name);
  };
}

test("netlify store: put/get/query/delete keep the sort-key layout", async () => {
  const getStore = fakeGetStore();
  const store = createNetlifyStore({ getStore });
  await store.put({ sk: "BOUQUET#b", name: "Second" });
  await store.put({ sk: "BOUQUET#a", name: "First" });
  await store.put({ sk: "SETTINGS", settings: {} });
  assert.deepEqual(await store.get("BOUQUET#a"), { sk: "BOUQUET#a", name: "First" });
  assert.equal(await store.get("BOUQUET#zzz"), null);
  assert.deepEqual((await store.query("BOUQUET#")).map((b) => b.name), ["First", "Second"]);
  assert.ok(![...getStore("mfw-data").data.keys()].some((k) => k.includes("#")), "no # in blob keys");
  await store.delete("BOUQUET#a");
  assert.deepEqual((await store.query("BOUQUET#")).map((b) => b.name), ["Second"]);
  assert.equal((await store.query("JOB#")).length, 0);
});

test("netlify blobs: binary round trip with content type; unsafe keys rejected", async () => {
  const blobs = createNetlifyBlobs({ mediaBaseUrl: "/media" }, { getStore: fakeGetStore() });
  const big = Buffer.alloc(64, 7);
  const slice = big.subarray(10, 20); // a view into a larger buffer
  slice.fill(1);
  assert.equal(await blobs.put("bouquets/x.svg", slice, "image/svg+xml"), "/media/bouquets/x.svg");
  const out = await blobs.get("bouquets/x.svg");
  assert.equal(out.contentType, "image/svg+xml");
  assert.deepEqual([...out.body], Array(10).fill(1));
  assert.equal(await blobs.get("bouquets/missing.svg"), null);
  await blobs.delete("bouquets/x.svg");
  assert.equal(await blobs.get("bouquets/x.svg"), null);
  await assert.rejects(() => blobs.put("../etc/passwd", big, "text/plain"));
});

test("worker tokens: bound to the secret and the task", () => {
  const t = workerToken("secret-1", "job:abc");
  assert.ok(verifyWorkerToken("secret-1", "job:abc", t));
  assert.ok(!verifyWorkerToken("secret-2", "job:abc", t));
  assert.ok(!verifyWorkerToken("secret-1", "tick", t));
  assert.ok(!verifyWorkerToken("", "job:abc", workerToken("", "job:abc")), "no secret, no access");
  assert.ok(!verifyWorkerToken("secret-1", "job:abc", undefined));
});
