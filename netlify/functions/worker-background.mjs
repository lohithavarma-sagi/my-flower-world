// Netlify Background Function: runs a queued job ({type:"job", jobId}) or the
// scheduler tick ({type:"tick"}). Called only by api.mjs and tick.mjs, with a
// token signed by APP_ACCESS_KEY.
import { getContext, siteUrlOf, verifyWorkerToken } from "../../backend/src/handlers/netlify.js";
import { runJob } from "../../backend/src/services/jobs.js";
import { runTick } from "../../backend/src/services/tick.js";

export default async (req, context) => {
  const ctx = await getContext(siteUrlOf(req, context), { background: true });
  const payload = await req.json().catch(() => ({}));
  const task = payload.type === "job" ? `job:${payload.jobId}` : payload.type === "tick" ? "tick" : null;
  if (!task || !verifyWorkerToken(ctx.config.appAccessKey, task, req.headers.get("x-worker-token"))) {
    console.warn("worker: rejected call");
    return;
  }
  if (payload.type === "job") {
    const job = await runJob(ctx, String(payload.jobId));
    console.log("job", payload.jobId, job?.status);
  } else {
    const done = await runTick(ctx, new Date());
    console.log("tick", JSON.stringify(done));
  }
};
