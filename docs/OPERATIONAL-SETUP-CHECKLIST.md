# Operational setup checklist

Keep credentials in the ignored local .env or the authorized provider configuration interface. Give the protected storage and configuration directories ACLs restricted to the service account. Provide configuration through the application or local host.

| Item | Release | Where | Readiness evidence | Owner action |
|---|---|---|---|---|
| Application PostgreSQL | A required | DATABASE_URL, dedicated kavosh database | Migrations and readiness check with actual PostgreSQL | Provision a compatible database and restricted database role |
| Test and restore PostgreSQL | A acceptance | KAVOSH_TEST_DATABASE_URL and KAVOSH_RESTORE_DATABASE_URL | Dedicated test and isolated restore | Provision separate databases and roles |
| Redis | A required | REDIS_URL | Real queue worker readiness and BullMQ round trip | Provide authorized local or remote service |
| Redis acceptance | A acceptance | KAVOSH_TEST_REDIS_URL | Queue retries, delayed execution and completion on dedicated Redis | Provide authorized test Redis |
| Application origin | A required | PUBLIC_ORIGIN and KAVOSH_API_ORIGIN | Browser sign-in and API readiness | Choose local origin or approved HTTPS origin |
| Credential encryption | A required | KAVOSH_CREDENTIAL_KEY | Validate configured keys and round-trip protected credentials | Generate unique deployment values and retain them securely |
| Protected storage | A required | KAVOSH_STORAGE_ROOT | Startup storage probe, guarded upload/download and isolated restore | Select dedicated storage and backup directories |
| Telegram delivery | A required for Telegram acceptance | Connection UI and KAVOSH_TELEGRAM_WEBHOOK_ORIGIN where used | Authorized Bot API validation and a received observation | Supply an authorized bot/source and approved ingress if using webhooks |
| Instagram OAuth | A required for Instagram acceptance | KAVOSH_INSTAGRAM_APP_ID and KAVOSH_INSTAGRAM_APP_SECRET | Explicit OAuth consent, source verification and collected observation | Supply authorized app and eligible account |
| SMTP | A required for live invitations and account mail | KAVOSH_SMTP_URL and KAVOSH_SMTP_FROM | Real delivery on the approved relay | Provide authorized relay and sender |
| External AI | A optional | Organization AI settings and KAVOSH_ALLOW_EXTERNAL_ANALYSIS | Scoped provider validation, configured budget and controlled run | Opt in and configure eligible provider credentials |
