# Kavosh

کاوش — سامانه هوشمند پایش و بررسی شبکه‌های اجتماعی

See [implementation status](docs/IMPLEMENTATION-STATUS.md) for verified functionality and pending work.

## Local development

Use Node.js 24 and Docker Compose. Copy `.env.example` to `.env` and set unique local credentials. Set `DATABASE_URL` to point to the local PostgreSQL database using the same password.

```sh
npm ci
docker compose up -d
npx prisma generate
npx prisma migrate deploy
npm run build:services
node --env-file=.env dist/apps/api/src/main.js
```

Apply the identity migration before using the session endpoints. The API permits session mutations only from the exact `PUBLIC_ORIGIN` configured on the backend. Serve the web app through HTTPS when testing secure cookies. Current account provisioning is limited to the synthetic seed script, which requires an isolated local `kavosh_test` database, `KAVOSH_TEST_DATABASE_URL`, and `KAVOSH_SYNTHETIC_PASSWORD`.

In separate terminals, run `node --env-file=.env dist/apps/worker/src/main.js` and `npx next dev apps/web`. The web entry point uses port 3000 by default. The API serves health at `/api/v1/health` and OpenAPI at `/api/docs`.

```sh
npm run format:check
npm run lint
npm run typecheck
npm run build
npx playwright install chromium
npm test
```
