# Operations

Start the local supervisor with `npm run dev`. Inspect component logs in `.kavosh/logs`. API liveness is `GET /api/v1/health`. Database readiness is `GET /api/v1/health/ready`. Worker logs record Redis connection readiness separately. Stop the supervisor with the workspace script. If it exits abruptly, check the process named by the local state file before removing stale state. See the [backup and restore procedures](BACKUP-RESTORE.md).


## Telegram collection incidents

Use the Job Center to identify a failed metadata run and open the affected source. An owner can retry a terminal failure from the source run history. The retry leaves the original failure visible and creates one replacement with an audit event. Review PROVIDER_RATE_LIMIT, PROVIDER_UNAVAILABLE and ACCESS_REVOKED separately. For access failures, confirm the source, actor and bot authorization before retrying. For suspected worker interruption, inspect lease and available timestamps. Expired leases are redispatched automatically up to the configured attempt limit. Avoid editing run rows or Redis queue entries during normal recovery.

## Instagram traversal recovery

The source owner can restart from the first page when the latest eligible run reports a stalled cursor or provider rejection and a pending cursor exists. Restart creates an audited replacement job, clears the transient cursor and pending watermark, and preserves observations and the completed watermark. If the connection has expired or been disconnected, reauthorize it before attempting recovery.
