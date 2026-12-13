# RIOTOUS Visitor Analytics Worker (`riotous-analytics`)

Dedicated Cloudflare Worker running on **Cloudflare Account 2** with an isolated D1 database (`riotous-visitor-db`, binding `ANALYTICS_DB`). Completely independent from the main RIOTOUS storefront build and deployment pipeline.

## Directory Structure

- `src/index.ts` — HTTP API router + Cloudflare Cron trigger (`scheduled` handler)
- `src/auth.ts` — HMAC-SHA256 signature verification, replay protection (`analytics_replay_nonces`), rate limiting, and 128 KB payload limit
- `src/database.ts` — D1 query helpers, `Asia/Kolkata` timezone helpers, guest label formatter, and operational metrics
- `src/events.ts` — Strict PII-scrubbed event validator, deduplicated batched ingestion, real-time rollups, and visitor erasure
- `src/reports.ts` — Authenticated dashboard queries (`overview`, `live`, `visitors`, `journey`, `products`, `sources`, `abandoned-carts`, `funnel`, `storage`)
- `src/cleanup.ts` — Idempotent daily aggregation into long-term summary tables + retention cleanup (`7` days raw events/sessions, `30` days abandoned carts)
- `migrations/0001_analytics_schema.sql` — All 7 analytics tables + security/state tables

## Setup & Deployment (Cloudflare Account 2)

```bash
cd analytics-worker
npm install
```

1. Authenticate Wrangler with **Cloudflare Account 2** (never Account 1):
   ```bash
   npx wrangler login
   ```
2. Update `wrangler.jsonc` placeholders:
   - `account_id`: Account 2 Cloudflare Account ID
   - `d1_databases[0].database_id`: D1 database ID of `riotous-visitor-db` in Account 2 (create with `npx wrangler d1 create riotous-visitor-db` if needed)
3. Apply local / remote D1 migrations:
   ```bash
   # Local test D1
   npx wrangler d1 migrations apply riotous-visitor-db --local

   # Production Account 2 D1 (run only when ready & approved)
   npx wrangler d1 migrations apply riotous-visitor-db --remote
   ```
4. Set the shared `ANALYTICS_SECRET` secret in Account 2 (matching Account 1's `ANALYTICS_SECRET`):
   ```bash
   npx wrangler secret put ANALYTICS_SECRET
   ```
5. Verify TypeScript & run tests locally:
   ```bash
   npm run typecheck
   npm test
   ```
6. Deploy `riotous-analytics` to Account 2:
   ```bash
   npm run deploy
   ```
