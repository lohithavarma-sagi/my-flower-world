// Builds the shared context (config, storage, push, AI providers, job dispatch)
// used by the API, the scheduler and the local dev server.
import { loadConfig } from "./config.js";
import { createStore } from "./lib/store.js";
import { createBlobs } from "./lib/blobs.js";
import { createPush } from "./lib/push.js";
import { createMockText } from "./providers/text-mock.js";
import { createMockImage } from "./providers/image-mock.js";
import { ProviderError } from "./providers/errors.js";

export async function createProviders(config) {
  let text;
  let image;
  if (config.textProvider === "anthropic") {
    const { createAnthropicText } = await import("./providers/text-anthropic.js");
    text = createAnthropicText(config);
  } else if (config.textProvider === "mock") text = createMockText();
  else throw new ProviderError(`Unknown TEXT_PROVIDER "${config.textProvider}".`, { retryable: false });

  if (config.imageProvider === "openai") {
    const { createOpenAIImage } = await import("./providers/image-openai.js");
    image = createOpenAIImage(config);
  } else if (config.imageProvider === "mock") image = createMockImage();
  else throw new ProviderError(`Unknown IMAGE_PROVIDER "${config.imageProvider}".`, { retryable: false });
  return { text, image };
}

// `dispatch(job)` starts a background job. Locally it runs in-process; on AWS
// the API Lambda invokes the worker Lambda asynchronously (API Gateway caps a
// request at 30 s, and image generation can take longer).
export async function createContext(overrides = {}) {
  const config = overrides.config || (await loadConfig());
  const store = overrides.store || createStore(config);
  const blobs = overrides.blobs || createBlobs(config);
  const push = overrides.push || createPush(config, store);
  let providersPromise;
  const ctx = {
    config,
    store,
    blobs,
    push,
    providers: () => (providersPromise ??= overrides.providers ? Promise.resolve(overrides.providers) : createProviders(config)),
    dispatch: overrides.dispatch,
  };
  if (!ctx.dispatch) {
    if (config.workerFunctionName) {
      ctx.dispatch = async (job) => {
        const { LambdaClient, InvokeCommand } = await import("@aws-sdk/client-lambda");
        await new LambdaClient({}).send(
          new InvokeCommand({
            FunctionName: config.workerFunctionName,
            InvocationType: "Event",
            Payload: Buffer.from(JSON.stringify({ type: "job", jobId: job.id })),
          }),
        );
      };
    } else {
      ctx.dispatch = async (job) => {
        const { runJob } = await import("./services/jobs.js");
        setImmediate(() => runJob(ctx, job.id).catch((e) => console.error("job failed", e)));
      };
    }
  }
  return ctx;
}
