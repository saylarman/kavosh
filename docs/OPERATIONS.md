# Operations

Start the local supervisor with `npm run dev`. Inspect component logs in `.kavosh/logs`. API liveness is `GET /api/v1/health`. Database readiness is `GET /api/v1/health/ready`. Worker logs record Redis connection readiness separately. Stop the supervisor with the workspace script. If it exits abruptly, check the process named by the local state file before removing stale state. See the [backup and restore procedures](BACKUP-RESTORE.md).
