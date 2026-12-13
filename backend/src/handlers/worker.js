// AWS Lambda entry point for background work:
//   - EventBridge Scheduler tick (every 15 minutes): reminders + auto generation
//   - { type: "job", jobId } invoked asynchronously by the API
import { createContext } from "../context.js";
import { runTick } from "../services/tick.js";
import { runJob } from "../services/jobs.js";

let ctxPromise;
const getCtx = () => (ctxPromise ??= createContext({ dispatch: async () => {} }));

export async function handler(event = {}) {
  const ctx = await getCtx();
  if (event.type === "job" && event.jobId) {
    const job = await runJob(ctx, event.jobId);
    return { job: job?.status };
  }
  const done = await runTick(ctx, new Date());
  console.log("tick", JSON.stringify(done));
  return { done };
}
