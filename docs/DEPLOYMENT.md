# Deployment guide

Two ways to host the app. **Netlify** (free) runs the live site; **AWS** is an alternative if you'd rather own the infrastructure.

## Netlify (free) — the live site

**URL:** https://my-flower-world.netlify.app · **Dashboard:** https://app.netlify.com/projects/my-flower-world

| Piece | Where |
|---|---|
| Static app | `frontend/` (no build step) |
| API + images (`/api/*`, `/media/*`) | `netlify/functions/api.mjs` |
| Bouquet generation and aesthetic analysis | `netlify/functions/worker-background.mjs` (background function, up to 15 min) |
| Reminders, morning verse, automatic bouquets | `netlify/functions/tick.mjs` (scheduled every 15 min; hands off to the worker) |
| Database and images | Netlify Blobs stores `mfw-data` and `mfw-media` (`backend/src/lib/netlify-storage.js`) |
| Settings | `netlify.toml` |

**Environment variables** (Netlify → Project configuration → Environment variables; never in the repo):

| Name | Value |
|---|---|
| `APP_ACCESS_KEY` | Long random key; enter it once on each device in the app's Settings (secret) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Web Push keys from `npm run setup` (the private one is secret) |
| `VAPID_SUBJECT` | `https://my-flower-world.netlify.app` |
| `TEXT_PROVIDER` / `IMAGE_PROVIDER` | `mock` (free, offline) or `anthropic` / `openai` |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Only if you switch providers (mark as secret) |

After changing a variable, redeploy (Deploys → Trigger deploy) so the functions pick it up.

**Updating:** push to `main` on GitHub and Netlify builds and publishes automatically (the repository is linked under Project configuration → Build & deploy). Manual deploy from this computer: `netlify deploy --build --prod`.

**Free-plan notes:** Netlify shows a small "Powered by Netlify" badge on free sites (the app's tab bar sits above it). One person's usage stays well inside the free allowance.

## AWS (alternative)

Everything is created by one CloudFormation stack plus a deploy script. **Nothing is created until you run `npm run deploy` and type `yes`.**

### 0. What you need

| Item | Notes |
|---|---|
| AWS account | You'll be billed by AWS. Expected cost is in section 5 |
| AWS CLI v2 | Already installed on this computer |
| AWS credentials | Your own. Set up locally (step 1). Never paste them into chat or commit them |
| Optional: Anthropic API key | For real aesthetic learning and bouquet concepts. Create one at console.anthropic.com → API keys |
| Optional: OpenAI API key | For photographic bouquet images. Create one at platform.openai.com → API keys |
| iPhone on iOS 16.4+ | For Home Screen install and notifications |

### 1. AWS credentials (once)

The safest option is an IAM Identity Center (SSO) user, or an IAM user with programmatic access and admin rights for the first deploy.

```bash
aws configure            # access key id, secret, region (e.g. ca-central-1), output json
# or, with IAM Identity Center:
aws configure sso && aws sso login
aws sts get-caller-identity   # should print your account id
```

The deploy script reads `AWS_REGION` and `STACK_NAME` from `.env` (defaults: `ca-central-1`, `my-flower-world`).

### 2. Configure `.env`

`npm run setup` already created `.env` with:
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`: web push keys. Keep these stable, because changing them invalidates existing phone subscriptions.
- `APP_ACCESS_KEY`: protects your API. You'll paste it into the app once on each device.

**Before deploying,** set `VAPID_SUBJECT` to your own contact, e.g. `mailto:you@yourdomain.com`. Apple's and Google's push services use it to reach the sender. The deploy script won't run with the placeholder.

To use real AI, set:
```ini
TEXT_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
IMAGE_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_IMAGE_QUALITY=medium     # low | medium | high
```
You can mix, e.g. Claude for analysis with free illustrated images (`IMAGE_PROVIDER=mock`).

### 3. Deploy

```bash
npm run deploy
```

The script:
1. checks your AWS credentials;
2. shows the plan and asks for `yes`;
3. stores secrets as **SecureString** parameters in SSM Parameter Store under `/my-flower-world/` (never in the template, the code, or the frontend);
4. creates a private artifacts bucket, packages the Lambda code and deploys `infra/template.yaml`;
5. uploads the PWA to S3 and refreshes CloudFront;
6. prints your app URL (`https://xxxx.cloudfront.net`).

The first deploy takes about 5–10 minutes (mostly CloudFront).

### 4. Set up the iPhone

1. Open the URL in **Safari** → **Share** → **Add to Home Screen**.
2. Open **Flower World** from the Home Screen.
3. **Settings → Connection:** paste `APP_ACCESS_KEY` from `.env` → **Save key** → **Test connection**.
4. **Reminders:** turn on reminders, choose the frequency and quiet hours → **Enable notifications** → allow.
5. **Send a test reminder.** Tap the notification. You should see *Jai Shree Ram* → *Hare Krishna* → back.
6. **Inspiration:** add 10+ images saved from Pinterest → **Learn my aesthetic**.
7. **Settings:** turn on automatic bouquets (6, 12 or 24 hours), and optionally the morning sloka notification.

### 5. Costs

**AWS** for one person is usually **$0–2/month**. CloudFront, Lambda, EventBridge Scheduler and SSM standard parameters are within their free allowances at this scale. DynamoDB on-demand and S3 cost cents. API Gateway HTTP APIs cost about $1 per million requests. Logs are kept for 14 days. To get alerted, set an AWS Budget (Billing → Budgets → e.g. $5/month).

**AI** is billed by the provider, per use:

| Action | Provider | Rough cost |
|---|---|---|
| Learn my aesthetic (≤20 images) | Claude Opus 5.5 ($4 / $20 per million input/output tokens) | about $0.10–0.30 per analysis |
| Bouquet concept (name, flowers, prompt) | Claude | about $0.01–0.03 per bouquet |
| Bouquet image | OpenAI (`gpt-image-1`) | Check OpenAI's current per-image price for your quality and size (1024×1536). Each reference image adds input cost |

Bouquets per month: every 6 h ≈ 120 · every 12 h ≈ 60 · every 24 h ≈ 30 (plus manual ones). Lower `OPENAI_IMAGE_QUALITY` or `REFERENCE_IMAGES_PER_GENERATION` to reduce cost. Pause generation any time in Settings.

### 6. Update

Change code or `.env`, then run `npm run deploy` again. Data is kept. After rotating an API key, deploy again; new Lambda instances pick it up within minutes.

### 7. Turn things off / remove

- Pause automatic bouquets or reminders: in the app's Settings.
- Stop the scheduler: redeploy with `SchedulerState=DISABLED`, or disable the schedule in the EventBridge Scheduler console.
- Remove everything except your data: `aws cloudformation delete-stack --stack-name my-flower-world`. The DynamoDB table and media bucket are **retained** on purpose. Delete them in the console if you really want them gone, then delete the artifacts bucket and the `/my-flower-world/*` SSM parameters.

### 8. Troubleshooting

| Symptom | Fix |
|---|---|
| "Access key required" | Paste `APP_ACCESS_KEY` in Settings → Connection |
| "Push notifications are not configured" | VAPID keys missing in SSM. Check `.env`, redeploy |
| No notifications on iPhone | Must be opened from the Home Screen icon, iOS 16.4+, notifications allowed in iPhone Settings, not silenced by Focus |
| Bouquet generation fails | Settings shows the last error. Check the API key and provider billing. Logs: CloudWatch → `/aws/lambda` log groups of the stack (14-day retention) |
| Old version still showing | Close and reopen the app. The service worker updates on the next launch |
