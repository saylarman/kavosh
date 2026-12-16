# Native Windows setup

Use PowerShell 7 and Node.js 24 LTS from the repository root. Start with `pwsh -File scripts/windows/check-environment.ps1`. Edge is used for browser tests when detected. Otherwise install Playwright Chromium with `npx playwright install chromium`.

## PostgreSQL

Use an existing Windows-native PostgreSQL 16–18 service. If none exists, download the PostgreSQL 17 Windows installer from the PostgreSQL project’s Windows download page. Select PostgreSQL Server and Command Line Tools, use port 5432 if free, and set a unique administrator password. On Windows ARM64, check the selected binary’s architecture and Windows x64 emulation support before installing. Keep development connections on loopback. [PostgreSQL Windows installers](https://www.postgresql.org/download/windows/)

In SQL Shell (psql), connect as the administrator of the local cluster. Run the following once for a fresh environment. The password prompts avoid including credentials in SQL command history.

```sql
CREATE ROLE kavosh_dev LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
\password kavosh_dev
CREATE DATABASE kavosh OWNER kavosh_dev;
CREATE ROLE kavosh_test LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
\password kavosh_test
CREATE DATABASE kavosh_test OWNER kavosh_test;
```

Copy `.env.example` to `.env`. Set `DATABASE_URL` to `postgresql://kavosh_dev:<encoded-password>@127.0.0.1:5432/kavosh`, and `KAVOSH_TEST_DATABASE_URL` to the corresponding dedicated test connection. Percent-encode reserved characters in credentials. Run `pwsh -File scripts/windows/setup-dev.ps1`. Ordinary development and migration use the dedicated application role.

## Redis and BullMQ

Set `REDIS_URL` to an authorized compatible server. An existing Windows-compatible service or an approved external server can serve this role. Confirm licensing before installing a commercial edition. Use `rediss://` when TLS is required. Set `KAVOSH_TEST_REDIS_URL` to a dedicated test service and run `npm run test:redis` to exercise PING, Lua, delays, retries, backoff, locking and completion events. Persistence, repeat scheduling and worker recovery require separate verification. [BullMQ compatibility](https://docs.bullmq.io/guide/redis-tm-compatibility/)

## Run

- `npm run dev` starts the API, web app and worker in the foreground. View component logs in `.kavosh/logs`.
- `pwsh -File scripts/windows/start-dev.ps1 -WithoutWorker` runs API and web development independently when Redis is unavailable.
- `npm run health` checks API database readiness separately from the liveness endpoint.
- `pwsh -File scripts/windows/stop-dev.ps1` requests shutdown through the workspace supervisor. It targets only children that supervisor launched.
- Visit the exact `PUBLIC_ORIGIN`, which defaults to `http://localhost:3000` for local browser loopback. Preserve secure cookies. Use HTTPS for deployed origins.
- Keep `.kavosh/storage` outside the web root and restrict its Windows ACL to the development user. The shared storage adapter is currently exercised by tests. It has no public file route.

Optional container deployment artifacts are separate from this workflow and remain unverified.

## Account mail and credential encryption

Use an authorized SMTP relay with TLS. Set `KAVOSH_SMTP_URL` and `KAVOSH_SMTP_FROM` in the ignored environment file. Set `KAVOSH_CREDENTIAL_KEY` to a cryptographically random 32-byte value encoded as 64 hexadecimal characters. Store the key separately from database backups and keep it stable across restarts. MFA and stored connection credentials need this key. Live delivery and key rotation remain acceptance items.

Authenticated browser tests capture synthetic mail in a dedicated temporary test directory. Production mail delivery does not use that capture mode. Do not copy test settings into production.

## Telegram channel delivery

An operator may set `KAVOSH_TELEGRAM_WEBHOOK_ORIGIN` to the canonical public HTTPS origin of a configured ingress. The API webhook path must route to NestJS. The connection owner can then enable delivery in the portal. This explicitly replaces the bot's previously configured webhook. Use a bot dedicated to authorized Kavosh sources and coordinate any migration from another receiver. Credential rotation and disconnect revoke local acceptance immediately. Follow the [Telegram Bot API](https://core.telegram.org/bots/api#setwebhook) to remove a previously configured remote webhook when retiring a bot. Local Windows and fixture tests work without a public ingress.
## Workload PDF rendering

The Windows report worker uses installed Microsoft Edge through the pinned Playwright Core dependency. The renderer embeds the local OFL-licensed Vazirmatn package and renders without network access. No browser or font download is needed at render time. A host without Edge can still run XLSX jobs and will record a failed PDF execution.

### Edge against the production build

Set the isolated API origin before building so Next.js compiles the rewrite for the loopback test API.

```powershell
$env:KAVOSH_E2E_PORT = '43324'
$env:KAVOSH_E2E_API_PORT = '43325'
$env:KAVOSH_API_ORIGIN = 'http://127.0.0.1:43325'
$env:KAVOSH_E2E_BUILT_WEB = '1'
$env:PLAYWRIGHT_BROWSER_CHANNEL = 'msedge'
npm.cmd run build
npm.cmd run test:e2e
node tests/support/pglite.mjs browser
```

This still runs the authenticated scenarios against an isolated PGlite database. It starts the optimized web build and the same API. The existing browser command continues to use the development server by default.

Historical replay defaults to 12 active jobs and two concurrent leased jobs per organization. Optional KAVOSH_HISTORICAL_ACTIVE_LIMIT and KAVOSH_HISTORICAL_RUNNING_LIMIT environment values set defaults for both the API and worker. Use identical defaults in both processes. Workspace managers can set per-organization values in the reprocessing panel. Each job is also bounded by 90 UTC days, 5,000 observations, two million text characters, and the existing per-actor active limit of three.

## Operational Release A

Follow [the English quickstart](QUICKSTART-EN.md) or [the Persian quickstart](QUICKSTART-FA.md) for a native installation. The supported operational command is `pwsh -NoProfile -File scripts/windows/start-dev.ps1 -Operational`. Both listeners bind to loopback. An approved external HTTPS origin requires separate reverse proxy configuration. Use the [owner configuration checklist](OPERATIONAL-SETUP-CHECKLIST.md) and [operational acceptance evidence](OPERATIONAL-RELEASE-ACCEPTANCE.md) during a pilot.
