// Background jobs (bouquet generation, aesthetic analysis). The API creates a
// job and returns immediately; the app polls GET /api/jobs/:id.
import { randomBytes } from "node:crypto";
import { generateBouquet } from "./bouquets.js";
import { analyzeAesthetic } from "./aesthetic.js";

const JOB_TYPES = ["generate", "analyze"];
const WEEK_S = 7 * 24 * 3600;

export async function createJob(ctx, type, params = {}) {
  if (!JOB_TYPES.includes(type)) throw new Error(`Unknown job type ${type}`);
  // Only one job of a type at a time: return the running one instead of duplicating work.
  const running = (await ctx.store.query("JOB#")).find(
    (j) => j.type === type && (j.status === "pending" || j.status === "running") &&
      Date.now() - Date.parse(j.updatedAt) < 10 * 60_000,
  );
  if (running) return publicJob(running);
  const now = new Date().toISOString();
  const job = {
    sk: `JOB#${randomBytes(8).toString("hex")}`,
    type,
    params,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    expiresAt: Math.floor(Date.now() / 1000) + WEEK_S, // DynamoDB TTL
  };
  job.id = job.sk.slice(4);
  await ctx.store.put(job);
  await ctx.dispatch(job);
  return publicJob(job);
}

export async function getJob(ctx, id) {
  if (!/^[a-f0-9]{16}$/.test(id)) return null;
  const job = await ctx.store.get(`JOB#${id}`);
  return job ? publicJob(job) : null;
}

export function publicJob(j) {
  const { sk: _sk, expiresAt: _e, ...rest } = j;
  return rest;
}

export async function runJob(ctx, id) {
  const job = await ctx.store.get(`JOB#${id}`);
  if (!job || job.status === "done") return job;
  const save = (patch) => ctx.store.put(Object.assign(job, patch, { updatedAt: new Date().toISOString() }));
  await save({ status: "running" });
  try {
    if (job.type === "generate") {
      const bouquet = await generateBouquet(ctx, { trigger: job.params?.trigger || "manual" });
      await save({ status: "done", result: { bouquetId: bouquet.id, bouquet } });
      await recordGenerationSuccess(ctx);
    } else if (job.type === "analyze") {
      const profile = await analyzeAesthetic(ctx);
      await save({ status: "done", result: { analyzedAt: profile.analyzedAt } });
    }
  } catch (err) {
    console.error(`job ${id} (${job.type}) failed:`, err);
    await save({ status: "error", error: friendlyError(err), retryable: err.retryable !== false });
  }
  return job;
}

export function friendlyError(err) {
  return String(err?.message || err || "Something went wrong.").slice(0, 300);
}

// A successful manual generation also counts for the automatic schedule.
async function recordGenerationSuccess(ctx) {
  const state = (await ctx.store.get("STATE")) || { sk: "STATE" };
  state.lastGeneratedAt = new Date().toISOString();
  state.generationFailures = 0;
  delete state.nextRetryAt;
  delete state.lastGenerationError;
  await ctx.store.put(state);
}
