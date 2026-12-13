# Database structure

One DynamoDB table, single-table design, on-demand billing. One person uses the app, so the partition key is fixed.

| Attribute | Value |
|---|---|
| `PK` (partition key) | `USER#me` |
| `SK` (sort key) | item type + id (below) |
| `expiresAt` | Unix seconds. DynamoDB **TTL** deletes jobs after 7 days |

Locally, the same items are stored in `backend/.data/db.json`, keyed by `SK`, and images in `backend/.data/media/`. Both are git-ignored.

## Items

| `SK` | Purpose | Main attributes |
|---|---|---|
| `SETTINGS` | User preferences | `settings` (see API.md → Settings), `updatedAt` |
| `STATE` | Scheduler bookkeeping | `lastReminderAt`, `lastMorningDate` (local `YYYY-MM-DD`), `lastGeneratedAt`, `generationFailures`, `nextRetryAt`, `lastGenerationError { message, at, retryable }` |
| `PROFILE` | Learned floral aesthetic | `profile { summary, flowers[], combinations[][], palette[{hex,name}], shapes[], wrapping[], foliage[], textures[], mood[] }`, `imageCount`, `analyzedAt`, `provider` |
| `INSPO#<id>` | One inspiration image | `id`, `imageKey` (S3 key under `media/`), `imageUrl`, `palette[]`, `width`, `height`, `name`, `bytes`, `createdAt` |
| `BOUQUET#<id>` | One generated bouquet | `id`, `name`, `flowers[]`, `description`, `palette[]`, `colorFamilies[]`, `shape`, `wrapping`, `foliage[]`, `imageKey`, `imageUrl`, `contentType`, `favourite`, `trigger` (`manual`/`auto`), `createdAt`, `providers`, `basedOnDefaultProfile` |
| `PUSHSUB#<sha256(endpoint)[0..32]>` | One device's push subscription | `subscription { endpoint, keys { p256dh, auth } }`, `device`, `createdAt` |
| `JOB#<id>` | Background job | `id`, `type`, `params`, `status`, `result`, `error`, `retryable`, `createdAt`, `updatedAt`, `expiresAt` |

**Ids** are a base-36 timestamp plus random hex, so `BOUQUET#` and `INSPO#` items sort by creation time. "Newest first" is a reverse `Query` with `begins_with(SK, "BOUQUET#")`.

**Search and filters** run in the Lambda over the bouquet list. That's fine for a personal collection of a few thousand bouquets. Past that, add a GSI or OpenSearch.

**Repetition tracking.** Generation reads the last 15 `BOUQUET#` items and passes their names and flowers to the concept generator. Names must be unique: a clash gets a suffix such as "II".

## Images (S3)

Private media bucket, served only through CloudFront (Origin Access Control):

```
media/inspiration/<id>.jpg     your uploads (resized to ≤1024 px by the app)
media/bouquets/<id>.png|svg    generated bouquets
```

Keys are unguessable ids. The bucket and table have `DeletionPolicy: Retain`, so deleting the stack never deletes your bouquets.

## Device-only data (localStorage)

| Key | Purpose |
|---|---|
| `mfw.verseState` | `{ deck: [verse ids], history: [{ date, id }] }`: daily verse rotation |
| `mfw.lastRoute` | Last screen, used to return after the Jai Shree Ram interaction |
| `mfw.accessKey` | Your app access key (this device only) |
| `mfw.settings` | Cached copy of settings for offline use |
| `mfw.mantraDraft` | Unsaved mantra edits |
