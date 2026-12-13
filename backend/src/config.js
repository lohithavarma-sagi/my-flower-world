// Central configuration. Values come from environment variables; on AWS the
// secrets (API keys, VAPID private key, app access key) are loaded once per
// cold start from SSM Parameter Store, never from code or the frontend.
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));

const SECRET_NAMES = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_PUBLIC_KEY",
  "APP_ACCESS_KEY",
];

let loaded = null;

export async function loadConfig(env = process.env) {
  if (loaded) return loaded;
  const secrets = {};
  if (env.SSM_PREFIX) {
    // Lazy import so local development never needs AWS credentials.
    const { SSMClient, GetParametersByPathCommand } = await import("@aws-sdk/client-ssm");
    const ssm = new SSMClient({});
    let NextToken;
    do {
      const out = await ssm.send(
        new GetParametersByPathCommand({ Path: env.SSM_PREFIX, WithDecryption: true, NextToken }),
      );
      for (const p of out.Parameters || []) {
        const name = p.Name.slice(env.SSM_PREFIX.length).replace(/^\//, "");
        if (SECRET_NAMES.includes(name)) secrets[name] = p.Value;
      }
      NextToken = out.NextToken;
    } while (NextToken);
  }
  const get = (k, d = "") => secrets[k] ?? env[k] ?? d;

  loaded = {
    storage: get("STORAGE", env.TABLE_NAME ? "aws" : "local"),
    dataDir: path.resolve(get("LOCAL_DATA_DIR", path.join(here, "..", ".data"))),
    tableName: get("TABLE_NAME"),
    mediaBucket: get("MEDIA_BUCKET"),
    mediaBaseUrl: get("MEDIA_BASE_URL", "/media"),
    workerFunctionName: get("WORKER_FUNCTION_NAME"),
    appAccessKey: get("APP_ACCESS_KEY"),
    textProvider: get("TEXT_PROVIDER", "mock"), // anthropic | mock
    imageProvider: get("IMAGE_PROVIDER", "mock"), // openai | mock
    anthropicApiKey: get("ANTHROPIC_API_KEY"),
    anthropicModel: get("ANTHROPIC_MODEL", "claude-opus-5-5"),
    openaiApiKey: get("OPENAI_API_KEY"),
    openaiImageModel: get("OPENAI_IMAGE_MODEL", "gpt-image-1"),
    openaiImageQuality: get("OPENAI_IMAGE_QUALITY", "medium"),
    referenceImagesPerGeneration: Number(get("REFERENCE_IMAGES_PER_GENERATION", "4")),
    vapidPublicKey: get("VAPID_PUBLIC_KEY"),
    vapidPrivateKey: get("VAPID_PRIVATE_KEY"),
    vapidSubject: get("VAPID_SUBJECT", "https://github.com/lohithavarmasagi/my-flower-world"),
  };
  return loaded;
}

export function resetConfigForTests() {
  loaded = null;
}
