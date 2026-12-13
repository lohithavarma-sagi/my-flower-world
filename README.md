# My Flower World 🌷

A small, calm layer on top of my iPhone:

- **Every morning:** a positive Bhagavad Gita sloka (Sanskrit, transliteration, meaning). Tap to reveal today's bouquet, then tap again to finish.
- **Through the day:** a gentle **"Jai Shree Ram"** notification about every 4 hours. Tap it for **"Jai Shree Ram"**, tap again for **"Hare Krishna"**, then tap once more to return to where I was.
- **My mantra:** written exactly my way, in my choice of font, size, colour, alignment and spacing.
- **AI bouquets:** learned from my Pinterest inspiration, generated on demand or every 6/12/24 hours, kept in a searchable gallery with favourites and downloads.

**Live site: https://my-flower-world.netlify.app** (on the iPhone: open it in Safari → Share → Add to Home Screen, then enter your access key in Settings).

It is an installable **Progressive Web App (PWA)** with a small serverless backend, hosted free on Netlify (an AWS setup is also included). See [docs/IOS.md](docs/IOS.md) for why it is a PWA rather than a native app, and what iOS does and doesn't allow.

| Sloka | Bouquet | Jai Shree Ram | Mantra | Collection |
|---|---|---|---|---|
| ![](docs/screenshots/1-sloka.png) | ![](docs/screenshots/2-bouquet.png) | ![](docs/screenshots/4-jai-shree-ram.png) | ![](docs/screenshots/6-mantra.png) | ![](docs/screenshots/9-collection.png) |

*(Bouquets in these screenshots were made by the free offline image mode. Real AI images appear once an image provider is connected.)*

---

## Features

| Page | What it does |
|---|---|
| **Home** | Today's sloka on dark frosted glass → tap → today's bouquet on ivory, blush, lavender and sage → tap → finish. |
| **Reminders** | Turn the Jai Shree Ram reminders on or off, set the frequency (1–12 h, default 4), set quiet hours, enable notifications, send a test, or try the interaction. |
| **Mantra** | Type and edit your mantra. Choose from 8 fonts (2 elegant serif, 2 handwritten, 2 script, 2 minimalist), size, colour, alignment, line spacing and letter spacing. Saved to your account. |
| **Inspiration** | Upload and remove inspiration images (at least 10, up to 60). "Learn my aesthetic" builds a profile: flowers, combinations, palette, shapes, wrapping, foliage, textures and mood. |
| **Collection** | Browse all bouquets. Search, filter by favourites or colour, sort, favourite, view details, save the image (on iPhone the share sheet offers *Save Image*), delete, and generate a new one. |
| **Settings** | Automatic generation (on/off, every 6/12/24 h, pause/resume, status, last error, create now), notifications, morning sloka notification, access key, data sources. |

**Daily verse.** 66 hand-picked uplifting verses about courage, peace, kindness, wisdom, self-discipline, hope and devotion. The order is random, the same verse shows all day, and no verse repeats until all have been shown. A new cycle never starts with one of the last 14 verses shown. The verse changes at local midnight, independently of the bouquet schedule.
Sources: Sanskrit and IAST transliteration from the [Gita Supersite, IIT Kanpur](https://www.gitasupersite.iitk.ac.in/) (via [vedicscriptures.github.io](https://vedicscriptures.github.io/)); English by **Shri Purohit Swami (1935)**, used for every verse so the voice stays consistent. That translation is public domain in most countries. Rebuild the dataset with `npm run gita:build`.

**Bouquets.** Each bouquet has an image, a unique name, its flowers, a description, a colour palette and the date and time it was made. The last 15 bouquets are passed to the generator so it varies the flowers and avoids repeating names.

## Quick start (local)

Requirements: Node.js 20+.

```bash
npm run setup     # creates .env with fresh push (VAPID) keys + an access key; installs backend deps
npm run dev       # http://127.0.0.1:5173
```

With no API keys the app runs in **offline mode**: aesthetic learning estimates your palette from image colours, and bouquets are illustrated SVGs. Everything else works the same. To use real AI, edit `.env`:

```ini
TEXT_PROVIDER=anthropic        # Claude learns your aesthetic and designs each bouquet
ANTHROPIC_API_KEY=...
IMAGE_PROVIDER=openai          # photographic bouquet images, using your inspiration as style reference
OPENAI_API_KEY=...
```

`.env` is git-ignored. Keys stay on the server (locally, or in AWS SSM Parameter Store when deployed) and are never sent to the browser.

**On your phone over Wi-Fi:** set `HOST=0.0.0.0` in `.env`, run `npm run dev`, then open `http://<your-computer's-IP>:5173` on the iPhone. The interface works, but notifications and Home Screen install need HTTPS, which you get from the AWS deployment.

If `APP_ACCESS_KEY` is set (it is, after `npm run setup`), enter it in **Settings → Connection** on each device.

## Tests

```bash
npm test             # 21 unit/integration tests: verse selection, scheduling, validation, full API flow, scheduler, Lambda handlers
npm run test:e2e     # Playwright: every user journey on desktop Chrome and iPhone 14 (WebKit)
```

The first e2e run needs `npx playwright install chromium webkit`. The real-push e2e test is skipped by default: browsers under automation can't register with Apple's or Google's push services. Real notification delivery is checked on the iPhone after deployment.

## Hosting on Netlify (live site, free)

The live site runs on Netlify's free plan: the static app from `frontend/`, the API as Netlify Functions (`netlify/functions/`), storage in Netlify Blobs, a background function for AI jobs and a scheduled function every 15 minutes for reminders and automatic bouquets. Every push to `main` on GitHub redeploys it automatically (linked 2026-12-13). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#netlify-free--the-live-site).

## Deploy to AWS (alternative)

```bash
aws configure                  # your own AWS credentials (never paste them into chat)
npm run deploy                 # shows the plan + cost notes, asks for "yes"
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the step-by-step guide, costs, updating and removal.

## Architecture

```
iPhone (Home Screen PWA) ──HTTPS──► CloudFront ─┬─ /           → S3 (app)
   ▲  service worker: offline,                  ├─ /media/*    → S3 (images, private)
   │  push, notification taps                   └─ /api/*      → API Gateway → Lambda "api"
   │                                                               │  DynamoDB (settings, profile, bouquets, jobs)
   │                                                               └─ async invoke → Lambda "worker"
   └──── Web Push (APNs) ◄── Lambda "worker" ◄── EventBridge Scheduler (every 15 min)
                                   │  reminders · morning sloka · automatic bouquets
                                   └─ Claude (aesthetic + concept) · OpenAI Images (picture)
```

- Long-running work (image generation, aesthetic analysis) runs as a **background job**: API Gateway stops a request at 30 seconds, and the app polls the job.
- The same backend code runs locally (JSON file + folder) and on AWS (DynamoDB + S3). See `backend/src/lib/store.js` and `blobs.js`.
- AI providers are pluggable (`TEXT_PROVIDER`, `IMAGE_PROVIDER`). Add a new one in `backend/src/providers/` and register it in `backend/src/context.js`.

More: [API reference](docs/API.md) · [Database structure](docs/DATABASE.md) · [iOS capabilities](docs/IOS.md)

## Project structure

```
frontend/            PWA (no build step): index.html, css/, js/pages/*, js/lib/*, sw.js, data/gita-verses.json
backend/src/         app.js (API routes), services/ (bouquets, jobs, scheduler tick), providers/ (AI), lib/
backend/local/       local dev server (serves app + API + media, runs the scheduler every minute)
infra/template.yaml  CloudFormation for all AWS resources
scripts/             setup-env, deploy, build-gita-data, render-icons, screenshots
tests/unit, tests/e2e
docs/                API, database, deployment, iOS notes, screenshots
assets/              source artwork (app icon)
```

## What needs your accounts, keys or payment

| Step | Needs | Cost |
|---|---|---|
| GitHub repository | Your GitHub login (browser sign-in) | Free |
| Netlify hosting (live site) | Your Netlify login (browser sign-in) | Free plan |
| AWS deployment (optional alternative) | An AWS account and credentials on this computer | About $0–2/month for one person (mostly free tier) |
| Real AI aesthetic learning | Anthropic API key | Pay per use, about a few cents per analysis |
| Real AI bouquet images | OpenAI API key | Pay per image. Every 6 h means about 120 images a month. See DEPLOYMENT.md |
| iPhone notifications | iOS 16.4+, app added to the Home Screen | Free |
| Native widgets (optional, future) | A Mac with Xcode; Apple Developer Program | $99/year |
