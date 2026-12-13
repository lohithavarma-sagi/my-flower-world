// Local development server: serves the PWA (frontend/), the API (/api),
// stored images (/media) and runs the scheduler tick every minute.
// Usage: npm run dev   (from the repository root)
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const frontend = path.join(root, "frontend");

// Minimal .env loader (KEY=value lines); real environment variables win.
function loadEnvFile(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadEnvFile(process.env.ENV_FILE || path.join(root, ".env"));

const { createContext } = await import("../src/context.js");
const { createApp } = await import("../src/app.js");
const { runTick } = await import("../src/services/tick.js");

const ctx = await createContext();
const app = createApp(ctx);
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || "127.0.0.1";
const TICK_MS = Number(process.env.TICK_INTERVAL_MS ?? 60_000);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

async function readBody(req, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error("Payload too large"), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function serveStatic(res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.normalize(path.join(frontend, rel));
  if (!file.startsWith(frontend)) return send(res, 403, "Forbidden");
  try {
    const s = await stat(file);
    if (!s.isFile()) throw new Error("not a file");
    const ext = path.extname(file);
    res.writeHead(200, {
      "content-type": TYPES[ext] || "application/octet-stream",
      "cache-control": ext === ".html" || file.endsWith("sw.js") ? "no-cache" : "no-cache",
    });
    res.end(await readFile(file));
  } catch {
    send(res, 404, "Not found");
  }
}

function send(res, status, text) {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  res.end(text);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await readBody(req) : "";
      const out = await app({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body,
      });
      res.writeHead(out.status, out.headers);
      return res.end(out.body);
    }
    if (url.pathname.startsWith("/media/")) {
      const blob = await ctx.blobs.get(url.pathname.slice("/media/".length)).catch(() => null);
      if (!blob) return send(res, 404, "Not found");
      res.writeHead(200, { "content-type": blob.contentType, "cache-control": "public, max-age=86400" });
      return res.end(blob.body);
    }
    return serveStatic(res, url.pathname);
  } catch (err) {
    send(res, err.status || 500, err.status ? err.message : "Server error");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`My Flower World running at http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
  console.log(`Providers: text=${ctx.config.textProvider}, image=${ctx.config.imageProvider}; push=${ctx.push.enabled ? "on" : "off (no VAPID keys)"}`);
});

if (TICK_MS > 0) {
  setInterval(() => {
    runTick(ctx).then((d) => d.length && console.log("tick", JSON.stringify(d))).catch((e) => console.error("tick failed", e));
  }, TICK_MS).unref();
}
