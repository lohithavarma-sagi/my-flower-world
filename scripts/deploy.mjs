// Deploys My Flower World to your AWS account.
//   npm run deploy            -> shows the plan and asks for confirmation
//   npm run deploy -- --yes   -> no prompt
//
// Steps: check credentials -> stage Lambda code -> store secrets in SSM
// (SecureString) -> package + deploy CloudFormation -> upload the PWA ->
// invalidate CloudFront. Secrets are read from .env and never printed.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const yes = process.argv.includes("--yes");

function readEnv() {
  const file = path.join(root, ".env");
  if (!existsSync(file)) fail("No .env file. Run `npm run setup` first.");
  const env = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}

function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

function aws(args, { input, quiet } = {}) {
  try {
    return execFileSync("aws", args, { cwd: root, encoding: "utf8", input, stdio: [input ? "pipe" : "ignore", "pipe", quiet ? "pipe" : "inherit"] }).trim();
  } catch (err) {
    if (quiet) throw err;
    fail(`aws ${args.slice(0, 2).join(" ")} failed.`);
  }
}

const env = readEnv();
const region = env.AWS_REGION || "ca-central-1";
const stack = env.STACK_NAME || "my-flower-world";
const ssmPrefix = `/${stack}`;
process.env.AWS_REGION = region;
process.env.AWS_DEFAULT_REGION = region;

// ---- 1. Credentials ----
let account;
try {
  account = JSON.parse(aws(["sts", "get-caller-identity", "--output", "json"], { quiet: true })).Account;
} catch {
  fail("AWS credentials are missing or invalid. Run `aws configure` (or `aws sso login`) and try again. See docs/DEPLOYMENT.md.");
}

// ---- 2. Validate configuration ----
const textProvider = env.TEXT_PROVIDER || "mock";
const imageProvider = env.IMAGE_PROVIDER || "mock";
if (!env.APP_ACCESS_KEY || env.APP_ACCESS_KEY.length < 16) fail("APP_ACCESS_KEY must be set (16+ characters) — it protects your API. Run `npm run setup` or set it in .env.");
if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) fail("VAPID keys are missing. Run `npm run setup` (it never overwrites an existing .env; add the keys by hand or delete .env first).");
if (!/^(mailto:.+@.+|https:\/\/.+)$/.test(env.VAPID_SUBJECT || "") || /example\.com/.test(env.VAPID_SUBJECT))
  fail("Set VAPID_SUBJECT in .env to your own contact (mailto:you@yourdomain.com or https://your-site). Push services use it to reach the sender.");
if (textProvider === "anthropic" && !env.ANTHROPIC_API_KEY) fail("TEXT_PROVIDER=anthropic but ANTHROPIC_API_KEY is empty.");
if (imageProvider === "openai" && !env.OPENAI_API_KEY) fail("IMAGE_PROVIDER=openai but OPENAI_API_KEY is empty.");

console.log(`
Deployment plan
  AWS account     ${account}
  Region          ${region}
  Stack           ${stack}
  AI providers    text=${textProvider}, image=${imageProvider}
  Creates         S3 (2 buckets + 1 artifacts bucket), CloudFront, API Gateway, 2 Lambda functions,
                  DynamoDB (on-demand), EventBridge Scheduler (every 15 min), SSM parameters, IAM roles.
  Typical cost    AWS: about $0–2/month for one person (mostly free tier).
                  AI: billed by Anthropic/OpenAI per bouquet — see docs/DEPLOYMENT.md.
`);
if (!yes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question("Create/update these AWS resources? Type 'yes' to continue: ")).trim().toLowerCase();
  rl.close();
  if (answer !== "yes") fail("Cancelled. Nothing was created.");
}

// ---- 3. Stage Lambda code (without local data or dev files) ----
const stage = path.join(root, "dist", "lambda");
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const item of ["src", "package.json", "package-lock.json", "node_modules"]) {
  cpSync(path.join(root, "backend", item), path.join(stage, item), { recursive: true });
}
console.log("✓ Staged Lambda code");

// ---- 4. Secrets -> SSM Parameter Store (SecureString) ----
const secrets = {
  APP_ACCESS_KEY: env.APP_ACCESS_KEY,
  VAPID_PUBLIC_KEY: env.VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY: env.VAPID_PRIVATE_KEY,
  ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
  OPENAI_API_KEY: env.OPENAI_API_KEY,
};
for (const [name, value] of Object.entries(secrets)) {
  if (!value) continue;
  // Pass the value through a temporary file so it never appears in the process list.
  const tmp = path.join(tmpdir(), `mfw-${process.pid}-${name}`);
  writeFileSync(tmp, value, { mode: 0o600 });
  try {
    aws(["ssm", "put-parameter", "--name", `${ssmPrefix}/${name}`, "--type", "SecureString", "--overwrite", "--value", `file://${tmp}`], { quiet: true });
  } catch (err) {
    fail(`Could not store ${name} in SSM: ${String(err.stderr || err.message).trim()}`);
  } finally {
    unlinkSync(tmp);
  }
}
console.log(`✓ Stored secrets in SSM under ${ssmPrefix}/`);

// ---- 5. Package + deploy CloudFormation ----
const artifacts = `${stack}-artifacts-${account}-${region}`;
try {
  aws(["s3api", "head-bucket", "--bucket", artifacts], { quiet: true });
} catch {
  const args = ["s3api", "create-bucket", "--bucket", artifacts];
  if (region !== "us-east-1") args.push("--create-bucket-configuration", `LocationConstraint=${region}`);
  aws(args);
  aws(["s3api", "put-public-access-block", "--bucket", artifacts, "--public-access-block-configuration", "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"]);
  console.log(`✓ Created artifacts bucket ${artifacts}`);
}
aws(["cloudformation", "package", "--template-file", "infra/template.yaml", "--s3-bucket", artifacts, "--output-template-file", "infra/packaged.yaml"]);
aws([
  "cloudformation", "deploy",
  "--template-file", "infra/packaged.yaml",
  "--stack-name", stack,
  "--capabilities", "CAPABILITY_IAM",
  "--no-fail-on-empty-changeset",
  "--parameter-overrides",
  `SsmPrefix=${ssmPrefix}`,
  `TextProvider=${textProvider}`,
  `ImageProvider=${imageProvider}`,
  `AnthropicModel=${env.ANTHROPIC_MODEL || "claude-opus-5-5"}`,
  `OpenAIImageModel=${env.OPENAI_IMAGE_MODEL || "gpt-image-1"}`,
  `OpenAIImageQuality=${env.OPENAI_IMAGE_QUALITY || "medium"}`,
  `ReferenceImagesPerGeneration=${env.REFERENCE_IMAGES_PER_GENERATION || "4"}`,
  `VapidSubject=${env.VAPID_SUBJECT}`,
]);
const outputs = Object.fromEntries(
  JSON.parse(aws(["cloudformation", "describe-stacks", "--stack-name", stack, "--query", "Stacks[0].Outputs", "--output", "json"], { quiet: true }))
    .map((o) => [o.OutputKey, o.OutputValue]),
);
console.log("✓ Stack deployed");

// ---- 6. Upload the PWA ----
const site = `s3://${outputs.SiteBucketName}`;
aws(["s3", "sync", "frontend", site, "--delete", "--exclude", "index.html", "--exclude", "sw.js", "--exclude", "manifest.webmanifest", "--cache-control", "public, max-age=3600"]);
for (const [file, type] of [["index.html", "text/html; charset=utf-8"], ["sw.js", "text/javascript; charset=utf-8"], ["manifest.webmanifest", "application/manifest+json"]]) {
  aws(["s3", "cp", `frontend/${file}`, `${site}/${file}`, "--cache-control", "no-cache", "--content-type", type]);
}
aws(["cloudfront", "create-invalidation", "--distribution-id", outputs.DistributionId, "--paths", "/*"], { quiet: true });
console.log("✓ Uploaded the app and refreshed CloudFront");

console.log(`
All done. Your app: ${outputs.AppUrl}

Next, on your iPhone (iOS 16.4+):
  1. Open the link above in Safari → Share → Add to Home Screen.
  2. Open "Flower World" from the Home Screen → Settings → Connection,
     paste APP_ACCESS_KEY from your .env (it is not printed here).
  3. Settings → Notifications → Enable on this device.
`);
