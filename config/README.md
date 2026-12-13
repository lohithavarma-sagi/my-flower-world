# Configuration

All runtime configuration lives in environment variables:

- **Local:** `.env` in the repository root (create it with `npm run setup`; template: [`.env.example`](../.env.example)). Git-ignored.
- **AWS:** non-secret settings are CloudFormation parameters (`infra/template.yaml`), set by `scripts/deploy.mjs` from `.env`. Secrets (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `VAPID_*`, `APP_ACCESS_KEY`) are stored as SecureString parameters in SSM Parameter Store under `/<STACK_NAME>/` and read by Lambda at start-up.

Every variable is documented in `.env.example`. The code that reads them is `backend/src/config.js`.
