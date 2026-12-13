// Shared code for the Netlify Functions in netlify/functions/.
//   api.mjs               -> /api/* and /media/* (synchronous, 60 s limit)
//   worker-background.mjs -> runs jobs and the scheduler tick (15 min limit)
//   tick.mjs              -> scheduled every 15 minutes; hands off to the worker
// Long work goes to the background function, the same way the AWS API
// Lambda invokes the worker Lambda.
import { createHmac, timingSafeEqual } from "node:crypto";

process.env.STORAGE ||= "netlify";

const { createContext } = await import("../context.js");

// The worker only accepts calls signed with the app's own secret, so nobody
// else can start jobs or ticks by calling its URL.
export function workerToken(secret, task) {
  return createHmac("sha256", secret).update(`worker:${task}`).digest("hex");
}

export function verifyWorkerToken(secret, task, token) {
  if (!secret || typeof token !== "string") return false;
  const want = Buffer.from(workerToken(secret, task));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

export async function callWorker(siteUrl, secret, payload) {
  const task = payload.type === "job" ? `job:${payload.jobId}` : "tick";
  const res = await fetch(new URL("/.netlify/functions/worker-background", siteUrl), {
    method: "POST",
    headers: { "content-type": "application/json", "x-worker-token": workerToken(secret, task) },
    body: JSON.stringify(payload),
  });
  if (!res.ok && res.status !== 202) throw new Error(`worker call failed: HTTP ${res.status}`);
}

let ctxPromise;
// One context per warm function instance. `siteUrl` comes from the request.
export function getContext(siteUrl, { background = false } = {}) {
  return (ctxPromise ??= (async () => {
    const ctx = await createContext({ dispatch: async () => {} });
    if (!background) {
      ctx.dispatch = (job) => callWorker(siteUrl, ctx.config.appAccessKey, { type: "job", jobId: job.id });
    }
    return ctx;
  })());
}

export function siteUrlOf(req, context) {
  return process.env.URL || context?.site?.url || new URL(req.url).origin;
}
