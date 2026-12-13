// Storage for the Netlify deployment, on Netlify Blobs (free, built into
// every Netlify site; no extra account). Same interface as lib/store.js and
// lib/blobs.js, so the rest of the backend does not know which one it uses.
//   store "mfw-data"  -> one JSON blob per item, keyed by its sort key
//   store "mfw-media" -> images, with their content type as metadata
//
// `getStore` is injectable so tests can run without Netlify.

const SAFE_KEY = /^[a-z0-9][a-z0-9/_.-]{0,200}$/i;

// Sort keys look like "BOUQUET#abc"; "#" is awkward in blob keys, so swap it.
const encode = (sk) => sk.replaceAll("#", "~");

async function defaultGetStore(name) {
  const { getStore } = await import("@netlify/blobs");
  // Strong consistency: a job written by the API must be readable at once by
  // the background function that runs it.
  return getStore({ name, consistency: "strong" });
}

function lazyStore(name, getStore) {
  let p;
  return () => (p ??= Promise.resolve(getStore(name)));
}

export function createNetlifyStore(options = {}) {
  const getStore = options.getStore || defaultGetStore;
  const store = lazyStore("mfw-data", getStore);
  return {
    async get(sk) {
      const value = await (await store()).get(encode(sk), { type: "json" });
      return value ?? null;
    },
    async put(item) {
      if (!item.sk) throw new Error("item.sk is required");
      await (await store()).setJSON(encode(item.sk), item);
      return item;
    },
    async delete(sk) {
      await (await store()).delete(encode(sk));
    },
    async query(prefix) {
      const s = await store();
      const { blobs } = await s.list({ prefix: encode(prefix) });
      const keys = blobs.map((b) => b.key).sort();
      const items = await Promise.all(keys.map((k) => s.get(k, { type: "json" })));
      return items.filter(Boolean);
    },
  };
}

export function createNetlifyBlobs(config, options = {}) {
  const getStore = options.getStore || defaultGetStore;
  const store = lazyStore("mfw-media", getStore);
  const url = (key) => `${config.mediaBaseUrl.replace(/\/$/, "")}/${key}`;
  const assertKey = (key) => {
    if (!SAFE_KEY.test(key) || key.includes("..")) throw new Error(`Unsafe blob key: ${key}`);
  };
  return {
    url,
    async put(key, buffer, contentType) {
      assertKey(key);
      const body = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      await (await store()).set(key, body, { metadata: { contentType } });
      return url(key);
    },
    async get(key) {
      assertKey(key);
      const out = await (await store()).getWithMetadata(key, { type: "arrayBuffer" });
      if (!out) return null;
      return { body: Buffer.from(out.data), contentType: out.metadata?.contentType || "application/octet-stream" };
    },
    async delete(key) {
      assertKey(key);
      await (await store()).delete(key);
    },
  };
}
