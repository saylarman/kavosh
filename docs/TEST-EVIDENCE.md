# Native Windows verification evidence

Starting checkpoint was `94bbedb`, with a clean tree. The verification host ran Windows build 26200 on ARM64, PowerShell 7.6.9, Node.js 24.19.0, npm 12.2.1, and headless Edge. The PostgreSQL tools were absent from PATH and the standard install location. A read-only host check found no matching service or listeners on the checked ports. Only `.env.example` was present.

| Command | Exit | Passed | Failed | Skipped | Evidence or blocker |
|---|---:|---:|---:|---:|---|
| `pwsh -NoProfile -File scripts/windows/check-environment.ps1` | 0 | — | — | — | Inventory ran. Service and listener probes needed host permissions. |
| `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build` | 0 each | — | — | — | Source checks, compiled service entry points and four production web routes. |
| `npm run test:unit` | 0 | 5 | 0 | 0 | The host run created a temporary NTFS junction and verified it could not be used to cross tenant directories. The restricted sandbox denied junction creation. |
| `npm run test:isolated` | 0 | 2 | 0 | 0 | Loopback PGlite harness applied the existing migration. Covered readiness, tenant-scoped team listing and creation, exact-origin CSRF checks, permission denial, duplicate names, audit writes and session revocation. |
| `pwsh -NoProfile -File scripts/windows/test-e2e.ps1` with `KAVOSH_E2E_PORT=39721` | 0 | 2 | 0 | 0 | Headless Edge smoke tests for the Persian entry point, links and session form. |
| `npm run test:e2e:isolated` with headless Edge and loopback ports 39728–39729 | 0 | 1 | 0 | 0 | A synthetic manager signed in, created a team through the Persian management page, reloaded and found the persisted team. The test also verified the audit event. |
| `node dist/verify-dev-supervisor.mjs` | 0 | — | — | — | Local loopback API liveness, Persian web startup, and PowerShell stop passed using the Windows supervisor without a worker. Database readiness was verified separately against PGlite. |

All PowerShell scripts passed PowerShell parser validation. Native PostgreSQL migration, restart/persistence, native authenticated suite, backup/restore and Redis compatibility checks await provisioned services. PGlite results cover isolated tests only. Browser artifacts are emitted through Playwright's local test-results directory when configured.

## Revision 03 execution

Starting checkpoint was `f2417b4` with a clean tree. The native inventory again reported Windows ARM64 build 26200, PowerShell 7.6.9, Node.js 24.19.0, npm 12.2.1, Edge, no PostgreSQL tools in the probed paths, and no configured `.env`. Native PostgreSQL, Redis and provider acceptance remain open.

Organization and role tests use the existing Prisma schema, synthetic identities and a disposable PGlite database. They cover platform permission to create an organization without cross-tenant read privileges, organization rename, default roles, tenant-bound role assignment, and transactional auditing. The browser test covers organization, team and custom role changes through the Persian management UI.

| Command | Exit | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| `npm run test:isolated` | 0 | 2 | 0 | 0 |
| `npm run test:e2e:isolated` using Edge and loopback ports 39834–39835 | 0 | 1 | 0 | 0 |
| `npm run test:unit` | 0 | 5 | 0 | 0 |
| `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build` | 0 each | — | — | — |

## Revision 04 verification

Windows ARM64 with the existing PowerShell, Node and Edge toolchain. Database suites use a disposable PGlite server, and provider and mail integration tests use controlled fixtures. No live SMTP or provider calls were made.

| Command | Exit | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| `npm run test:isolated` | 0 | 21 | 0 | 0 |
| `npm run test:e2e:isolated` with headless Edge and loopback ports 39848–39849 | 0 | 1 | 0 | 0 |
| `npm run test:unit` | 0 | 8 | 0 | 0 |
| `npx prisma validate`, `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build` | 0 each | — | — | — |

The browser journey covers invitation issuance, activation, QR enrollment, recovery-code login and an explanatory Persian rule preview. Isolated API suites cover invitation expiry, revocation and concurrent acceptance, verification and reset replay, MFA gating, atomic recovery-code consumption, scoped connection/source access, observation idempotency, null versus zero metrics and derived archive revocation. An earlier parallel PGlite run exposed multiplexed responses across test files. The isolated harness now runs suites sequentially while concurrency cases still send concurrent requests within their own suites.

### Saved rules and search checkpoint

| Command | Exit | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| `npm run test:isolated` | 0 | 22 | 0 | 0 |
| `npm run test:e2e:isolated` with headless Edge and loopback ports 39856–39857 | 0 | 1 | 0 | 0 |
| `npm run test:unit` | 0 | 8 | 0 | 0 |
| `npm run test:e2e` with headless Edge on loopback port 39859 | 0 | 2 | 0 | 0 |

An initial browser run encountered multiplexed PGlite responses while the portal loaded several panels concurrently. The final run uses a single application pool connection only in the isolated harness and preserves the actual child exit code after database shutdown. Native configuration keeps its normal pool unless explicitly overridden.

The saved-rule test checks immutable definitions, activation state, current ownership, version conflicts and persistence after a browser reload. The text-search query uses PostgreSQL's simple dictionary, normalized Persian text and a GIN expression index. The test verifies a Persian result and that an unrelated team receives no result for the same query. There are no native performance claims.
The final production build, lint, formatting and type checks also exited 0.

## Revision 05 verification

Windows and isolated PGlite loopback. A controlled Telegram adapter captured delivery configuration and supplied source eligibility. The dispatch fixture accepted deterministic IDs and executed the same matching processor used by the BullMQ worker. No live Redis or Telegram operation was executed.

| Command | Exit | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| `npm run test:isolated` | 0 | 24 | 0 | 0 |
| `npm run test:e2e:isolated` with headless Edge on 39876–39877 | 0 | 1 | 0 | 0 |
| `npm run test:unit` | 0 | 8 | 0 | 0 |
| `npx prisma validate`, `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build` | 0 each | — | — | — |

The final API suite exercised webhook authentication, source filtering, duplicate delivery, observation/outbox creation, repeated dispatch and processing, version-bound evidence, job status, source detail, archive and Persian search. The browser run covers the existing authenticated identity and rule-management journey. It does not cover the complete operational journey described in Revision 05. An earlier browser run exhausted its 60-second timeout during a reload. The successful run used a bounded 120-second scenario timeout and waited for the document instead of all page resources at that reload.

### Source revocation follow-up

`npm run test:isolated` exited 0 with 25 passing tests, no failures and no skips. The new isolated case processed an observation for a team member's rule and then restricted the source to its owner. The team member retained visibility of the connection and lost the source detail, search hit and already-persisted match. `npm run lint`, `npm run format:check`, `npm run typecheck` and `npm run build` passed. An initial browser check resolved both the application's permission alert and the framework route announcer. The final selector is scoped to the page's main content.
The final `npm run test:e2e:isolated` run on loopback ports 39884–39885 exited 0 with one scenario passed, zero failures and zero skips. The administrator restricted the source in the browser and the reviewer saw the permission-denied state after reload.


## Revision 06 collection checkpoint

The serial Windows run of `npm.cmd run test:isolated` reported 27 passing tests, zero failures and zero cancellations with PGlite. Earlier runs reached fixture time limits. Collection fixtures exercised duplicate submissions and processing, schedule deduplication, rate-limit backoff, expired lease recovery, actor revocation, Job Center visibility, scoped cancellation and audited idempotent retry. These runs used fixture provider transport and an injected dispatcher. Native Redis, live Telegram and browser acceptance remain pending. The sandboxed unit run hit Windows EPERM while creating a symlink for the storage fixture. The native Windows rerun passed all 8 unit tests, including the storage fixture.

The full isolated suite reran after the archive pagination update and passed all 27 tests. The archive fixture verifies two pages with 52 distinct results sharing the same rank and timestamp, and rejects cursor reuse by another actor or search. The existing authenticated administration browser smoke passed in Microsoft Edge on alternate local ports. Its scope is the Persian identity and administration workspace.

## Revision 07 intelligence

The native Windows command npm.cmd run test:isolated passed all 27 tests with PGlite. The scope revocation fixture verifies deterministic keyword analysis, private match evidence, ranking factors, cross-tenant denial and immediate source revocation for both endpoints. New intelligence browser scenarios and live AI are pending.

## Revision 08

- npm.cmd run test:isolated, exit 0. Native Windows with PGlite. 27 passed, 0 failed, 0 skipped in 39.11 s. Covers snapshot persistence, idempotency, private reads, source revocation, manual and linked case creation, duplicate prevention, competing status mutations, audit and ACL-filtered case totals.
- npm.cmd run test:unit, exit 0. Native Windows. 8 passed, 0 failed, 0 skipped in 2.01 s.
- node node_modules/prisma/build/index.js validate, exit 0 with a placeholder database URL. Schema validation only.
- Authenticated Edge first passed administration and board persistence. The added snapshot scenario initially failed because its synthetic connection omitted the credential column required for CONNECTED. The production database constraint was preserved and the fixture corrected.

- Final npm.cmd run test:isolated, exit 0. 27 passed, 0 failed, 0 skipped in 41.19 s. The task assertions add date validation, audit, completion replay and revoked access.
- Final npm.cmd run test:e2e:isolated, exit 0 on Edge with KAVOSH_E2E_PORT=43172 and KAVOSH_E2E_API_PORT=43173. 3 passed, 0 failed, 0 skipped in 38.3 s. Covers administration, review status and task persistence, and analysis snapshot persistence and source revocation. A previous run required narrowing the alert locator to the application main region.
- All suites use synthetic records. Live AI, native PostgreSQL, Redis and external delivery were not used.

- npm.cmd run test:e2e, exit 0 on Edge with KAVOSH_E2E_PORT=43174. 2 passed, 0 failed, 0 skipped in 10.0 s. Public page and navigation only.
- npm.cmd run lint, npm.cmd run typecheck, npm.cmd run format:check, and npm.cmd run build, all exit 0. Production artifacts built locally. No deployment.

### Claude settings and transport

- npm.cmd run test:isolated, exit 0. 28 passed, 0 failed, 0 skipped in 84.46 s on Windows and PGlite. The provider test covers tenant permission, reauthentication, credential rotation and model discovery via an injected provider fixture.
- npm.cmd run test:unit, exit 0. 11 passed, 0 failed, 0 skipped in 2.78 s. Three new cases validate fixed-host requests, bounded input, the structured response and usage, catalogue capability and retry classification.
- npm.cmd run test:e2e:isolated, exit 0 on Edge with KAVOSH_E2E_PORT=43176 and KAVOSH_E2E_API_PORT=43177. 4 passed, 0 failed, 0 skipped in approximately 1.6 minutes. The provider scenario saves and reloads settings and verifies an empty key field. No fixture made a live provider request.

- Final Prisma validation, lint, typecheck, format check and npm.cmd run build all exited 0 after provider changes.

## Revision 09

- npm.cmd run test:isolated, exit 0. Native Windows with PGlite. 28 passed, 0 failed, 0 skipped in 78.87 s. The monitoring suite processes submitted analysis through an injected dispatcher and production job handler, verifying deduplication, persistence, cancellation and revocation. It also checks eligible reviewer selection, cross-scope assignment denial, version conflicts, read-only assigned access and assignment auditing.
- npm.cmd run test:e2e:isolated, exit 0 on Edge with KAVOSH_E2E_PORT=43180 and KAVOSH_E2E_API_PORT=43181. 4 passed, 0 failed, 0 skipped in approximately 1.5 minutes. Queue status survives reload and cancellation is persistent. No Redis worker or live provider was used by the browser suite.
- Prisma validation, lint, typecheck and format check exited 0.

- npm.cmd run test:unit, exit 0. 11 passed, 0 failed, 0 skipped in 1.55 s. npm.cmd run build, exit 0.

## Revision 10

- npm.cmd run test:isolated, exit 0. 34 passed, 0 failed, 0 skipped in 24.87 s on Windows and PGlite. Named scenarios cover concurrent token reservations, replay, insufficient quota, exactly-once settlement, uncertain usage, expiry, scoped reviewer completion, decision reasons and inbox isolation. The source fixture verifies that revoked notices disappear from list and unread counts and cannot be marked read.
- npm.cmd run test:unit, exit 0. 11 passed, 0 failed, 0 skipped in 2.28 s.
- npm.cmd run test:e2e, exit 0. 2 public scenarios passed, 0 failed, 0 skipped in 9.4 s, Edge with KAVOSH_E2E_PORT=43184.
- Prisma validation, lint, typecheck and format check, exit 0.

- Final npm.cmd run test:e2e:isolated, exit 0. 6 authenticated scenarios passed, 0 failed, 0 skipped in approximately 1.1 minutes on Edge (ports 43188 and 43189). New scenarios cover budget persistence in Persian and English, plus assignment and inbox read/archive. The first inbox browser run timed out on a logout control that the session page does not display after navigation; the corrected run isolates the reviewer using a cleared browser cookie jar.

- npm.cmd run build, exit 0. No production deployment.

## Continuation after Revision 10

- npm.cmd run test:isolated, exit 0. 34 passed, 0 failed, 0 skipped in 47.80 s. A controlled transport uses the production Claude adapter and worker handler. The flow verifies server opt-in, administrator-only submission, pinned prompt digest, duplicate-execution prevention, settlement and original summary preservation after a separate human correction.
- npm.cmd run test:unit, exit 0. 11 passed, 0 failed, 0 skipped in 4.29 s.
- npm.cmd run test:e2e:isolated, exit 0. Six authenticated scenarios passed in approximately 1.1 minutes on Edge (ports 43190 and 43191). Claude inference itself was verified using the integration fixture.
- Prisma validation, lint, typecheck and format check exited 0.

- npm.cmd run test:e2e, exit 0. Two public Edge tests passed in 7.1 s on port 43192. npm.cmd run build, exit 0. No deployment.

## Revision 11 collaborative review

- npm.cmd run test:isolated, exit 0. 36 passed, 0 failed, 0 skipped in 26.91 s with PGlite. Independent tests cover owner team authorization, stale version rejection, current team visibility, removed membership, scoped totals, duplicate attachment and observation evidence authorization. A source access change also denies the protected evidence list.
- npm.cmd run test:unit, exit 0. 11 passed, 0 failed, 0 skipped in 3.25 s.
- npm.cmd run test:e2e, exit 0. Two public Edge tests passed in 8.6 s on port 43198.
- Prisma validation, lint, typecheck, format check and npm.cmd run build, exit 0. No deployment.

- Final npm.cmd run test:e2e:isolated, exit 0. Seven authenticated scenarios passed, 0 failed, 0 skipped in 52.5 s on Edge (ports 43200 and 43201). The new test verifies team assignment and reason after reload. Earlier runs exposed selector ambiguity in the team and reviewer forms; exact accessible role names corrected the tests.

## Revision 12 protected images, task editing and inbox navigation

- npm.cmd run test:isolated, exit 0. 38 passed, 0 failed, 0 skipped in 28.25 s with PGlite. Cases cover path and signature rejection, owner-only upload, exact downloaded bytes, actor and operation binding, expiry, replay, source revocation and object metadata denial. Task edits check ownership and stale versions. Notification pagination checks unique results and rejects a different recipient's cursor.
- npm.cmd run test:unit, exit 0. 11 passed, 0 failed, 0 skipped in 2.05 s on Windows.
- npm.cmd run test:e2e, exit 0. Two public Edge tests passed, zero failed or skipped, in 7.3 s (port 43204).

- Final npm.cmd run test:isolated, exit 0. 39 passed, 0 failed, 0 skipped in 29.40 s. Adds ACL-filtered task workload (including cross-tenant denial) and confirms that detachment denies outstanding grants while preserving access to other authorized files.

- Final Windows PGlite rerun after filename validation lint fix: npm.cmd run test:isolated, exit 0, 39 passed, zero failed or skipped in 24.63 s.
- npm.cmd run test:e2e:isolated, exit 0, seven authenticated Edge scenarios passed with zero failed or skipped in 57.3 s (ports 43212 and 43213). The observation scenario exercises upload, preview, protected download and detachment. Public Edge rerun passed two cases in 7.1 s on port 43210.
- Prisma validation, lint, typecheck, formatting and npm.cmd run build exited 0.

## Revision 13

- npm.cmd run test:isolated, exit 0. 40 passed, zero failed or skipped in 34.94 s with PGlite. The reconciliation fixture uses real disposable Windows file objects for missing records, checksum mismatch, untracked candidates and staged candidates. It verifies tenant denial and non-deletion. The workload fixture also checks the report catalog permission.
- npm.cmd run test:unit, exit 0. 12 passed, zero failed or skipped in 1.69 s. The new storage test checks that opening a missing root for inspection does not create it.
- npm.cmd run test:e2e, exit 0. Two public Edge tests passed, zero failed or skipped in 10.2 s, port 43216.

- Final npm.cmd run test:isolated after migration 026, exit 0. 40 passed, zero failed or skipped in 29.15 s. Saved report settings are owner-private and reject invalid scopes and cross-tenant access.
- Final npm.cmd run test:e2e:isolated, exit 0. Seven authenticated Edge scenarios passed with zero failed or skipped in 50.2 s, ports 43220 and 43221. The administrator scenario exercises read-only reconciliation and persisted report settings after reload.
- Prisma validation, lint, typecheck, format check and npm.cmd run build exited 0.
## Revision 14

- `npm.cmd run test:isolated` exited 0 with 41 passed, 0 failed and 0 skipped in 33.37 s on PGlite. Coverage includes retention policy authorization and version conflicts, case search and activity, XLSX owner and tenant isolation, concurrent grant redemption and task-access revocation.
- `npm.cmd run test:unit` exited 0 with 14 passed, 0 failed and 0 skipped. The XLSX tests cover Open XML contents, Persian RTL, numeric cells and formula-like text. Python ZIP and XML tools also parsed the generated workbook parts.
- `npm.cmd run test:e2e:isolated` exited 0 with 7 passed, 0 failed and 0 skipped on Edge, ports 43226–43227. The authenticated administrator downloaded an XLSX after a reload and asserted its signature. An earlier run exposed ambiguous Persian labels in four scenarios. Exact accessible names resolved them. Edge still emitted a duplicate React key warning during the administrator scenario.
- No physical deletion or PDF generation ran. The isolated suite exercises Windows application code and fixtures. Native PostgreSQL, actual Redis/BullMQ and authorized live providers remain acceptance gates.
- `npm.cmd run test:e2e` exited 0 with 2 public Edge tests passed in 9.2 s, port 43228. Prisma validation, lint, typecheck, formatting and the optimized services and web build exited 0. No deployment.
## Revision 15

- `node tests/support/pglite.mjs` exited 0 after services compilation. The isolated run passed 43 tests, with 0 failed and 0 skipped in 129.07 s. Coverage includes hold history and authorization, simultaneous release, report expiry, and corrupted artifact rejection.
- `npm.cmd run test:unit` exited 0 with 15 passed, 0 failed and 0 skipped in 3.13 s. The new retention test checks the historical UTC cutoff and hold precedence. Prisma validation, lint, formatting and typecheck exited 0.
- The initial ten-case authenticated Edge run passed nine cases in 2.9 min, including the independent storage React key regression and expired report history. The hold case failed during synthetic connection seeding because the authorized fixture lacked its inert credential field. The fixture was corrected.
- Physical deletion, durable reconciliation, scheduled reports, and PDF remain open. No owner data was deleted. Native and authorized live acceptance remain separate.
- The corrected hold scenario passed in Edge in 13.1 s. It verified create, historical release with a reason, reload, and the English release state. The independent React identity and expired artifact cases also passed on the rerun.
- Final `npm.cmd run test:e2e:isolated`: 10 passed, 0 failed, 0 skipped in 2.1 min on ports 43236–43237, with no unexpected React diagnostics. `npm.cmd run test:e2e`: 2 passed, 0 failed, 0 skipped in 14.3 s on port 43238.
- `npm.cmd run build` exited 0 for services and the production web build. No deployment.
## Revision 16

- The first `npm.cmd run test:isolated` completed 45 test entries in 156.01 s. The physical deletion and durable report handler scenarios passed. An expired-history assertion and its parent failed because the metadata allow-list now legitimately includes the artifact format. The assertion was updated to check that field while continuing to reject unexpected metadata.
- Windows unit suite passed 16 tests, 0 failed and 0 skipped in 15.90 s. The physical storage test verifies confirmed unlink and denial for mismatched bytes, traversal and junctions. Prisma validation passed.
- Generated Persian and English synthetic PDF previews using the same renderer as the worker, validated PDF header and trailer, rendered with Poppler and inspected both pages. Persian joined glyphs, RTL table and dates are visibly correct. pypdf recognized both pages and extracted the English text. Its Persian extraction uses presentation forms and does not consistently preserve logical order.
- Initial concurrent authenticated Edge run exposed fixture timing and a stale-card drag test event issue. The isolated browser runner now serializes authenticated scenarios, and the stale drop uses explicit drag events after activation. Tests do not exercise actual Redis, PostgreSQL, or a live provider.
- Final serial `npm.cmd run test:isolated` exited 0 with 45 passed, 0 failed and 0 skipped in 56.68 s. The same run verified actual missing bytes after deletion, idempotent replay, missing and ambiguous interrupted states, and XLSX/PDF generation through the production report handler.
- Public `npm.cmd run test:e2e` exited 0 with 2 passed, 0 failed and 0 skipped (40.0 s). Production build, lint, typecheck and formatting exited 0.
- Final serial `npm.cmd run test:e2e:isolated` exited 0 with 13 passed, 0 failed and 0 skipped in 3.4 min, ports 43256–43257. The storage history fixture exercised the browser presentation, and separate isolated integration verified real unlink. The Kanban test verified persisted drag-and-drop and stale update recovery. The report browser scenario invoked the production handler through a controlled fixture and downloaded both PDF locales through protected grants after reload.
## Revision 17

- Final `npm.cmd run test:isolated` exited 0 with 49 passed, 0 failed and 0 skipped in 214.43 s. It covered reconciliation checkpoint and lease recovery, current-access filtering, acknowledgment, scheduling deduplication and disabled owners, authorized Kanban ordering and dashboard tenant isolation. The first run exposed a synthetic Kanban fixture leaking into an unrelated count assertion and an invalid synthetic source status. The fixture now cleans up only its own records, and the revocation test changes access state.
- `npm.cmd run test:unit` exited 0 with 17 passed, 0 failed and 0 skipped in 1.49 s, including IANA calendar transitions. Prisma validation, lint, typecheck and formatting passed.
- The initial full authenticated Edge run had 13 passed and 2 failed in 5.5 min. Both failures were accessible control selection issues in the new browser assertions. The schedule assertion now uses the exact action name, and dashboard selectors have explicit accessible labels.
- After those corrections, `node tests/support/pglite.mjs browser --grep=...` exited 0 with both corrected scenarios passing in 1.4 min, with no skips. Public Edge passed 2 with no failures or skips in 10.6 s. Production build exited 0.
## Revision 18

- Final `npm.cmd run test:isolated` exited 0 with 51 passed, 0 failed and 0 skipped in 74.02 s. The controlled Instagram OAuth transport uses Meta's documented wrapped permission response. Assertions cover callback cross-session denial and replay, encrypted token persistence, approved connected-account source authorization, and an unrelated-profile denial. Registry tests cover archive filter and ranking authorization plus Telegram zero/unavailable counts and mid-flight revocation.
- The first complete authenticated Edge rerun passed 14 and failed 1 in 5.1 min. The schedule screen remained in its initial loading state. The remaining 14 scenarios passed on that run. A serial full rerun was started after isolated integration.
- Final complete `npm.cmd run test:e2e:isolated` exited 0 with 15 passed, no failures or skips in 3.0 min on ports 43272–43273. Tests and timeouts were preserved. The unit suite exited 0 with 17 passed, no failures or skips in 2.78 s. Prisma validation and lint exited 0.
- Public `npm.cmd run test:e2e` exited 0 with 2 passed, no failures or skips in 11.8 s. Production build, typecheck and format check exited 0 after the Next development server stopped. An earlier concurrent typecheck encountered transient generated Next type paths; the serial rerun passed.
## Revision 19

- Final `npm.cmd run test:isolated` exited 0 with 53 passed, 0 failed and 0 skipped in 240.14 s. New assertions cover provider-host reconstruction, untrusted permalink rejection, observed zero, pagination checkpoints, deduplication, mid-flight revocation, expired credential denial, automatic analysis deduplication, private saved filters and historical metadata authorization.
- Earlier integration attempts exposed a fixture status mismatch and an expired credential misclassified as revoked. The worker now distinguishes expiry for already queued jobs while rejecting newly submitted expired sources.
- `npm.cmd run test:unit` exited 0 with 17 passed, 0 failed and 0 skipped in 4.78 s. Prisma validation, lint and formatting exited 0.
- Schedule loading now has a request deadline and permits retry. The earlier real-world initial-load stall has not been reproduced under instrumentation. The controlled browser fixture exercises failure and retry without increasing Playwright timeouts.
- First complete authenticated run passed 14 of 15. Its one-shot fault fixture was consumed before the observed schedule request. The final fixture holds the 503 response until the UI displays it, then removes the fixture and retries the actual endpoint. Final `npm.cmd run test:e2e:isolated` passed all 15 in 2.4 min, with no failures or skips. Public `npm.cmd run test:e2e` passed both scenarios in 8.7 s.
- Production build and final typecheck exited 0 after the Edge suites.

## Revision 20

- `npm.cmd run test:isolated` passed 57, with zero failed or skipped, on PGlite and controlled provider transports. It covers observation-bound Telegram media, grant reuse and revocation boundaries, provider-media path/address/redirect/size defenses, Instagram checkpoints and selected-source automatic Claude budget settlement.
- `npm.cmd run test:unit` passed 17 in native Windows execution. The sandboxed attempt failed two existing junction/symlink fixtures with EPERM. The verified run preserved the assertions.
- `npm.cmd run test:e2e` passed both public Edge scenarios. The final complete `npm.cmd run test:e2e:isolated` run passed 16 of 16, with no skips, on ports 43294–43295. Earlier runs identified a fixture that omitted its connected credential, a missing disposable storage root and a case evidence preview label regression. The fixture and test environment were corrected, and the original accessible evidence label was restored without changing the existing assertion.
- Prisma validation, lint, formatting, typecheck and production build exited 0. No native PostgreSQL, actual Redis/BullMQ or live-provider acceptance was inferred from these results.

- The subsequent scheduled Instagram continuation checkpoint passed `npm.cmd run test:isolated` with 58 passed, 0 failed and 0 skipped. The added controlled scenario exercises queued follow-up, the five-page slot cap, duplicate execution and the retained cursor.

- Migrations 042–044 applied in isolated PGlite. The final integration run for this checkpoint passed 61, 0 failed and 0 skipped. The prior 59/61 run exposed a non-UUID Instagram refresh audit correlation ID. Reusing the request correlation UUID corrected it. The tests exercise overlapping rotation, disconnect fencing, telemetry without credential values, protected source-profile photos and revocation, ranking policy activation and recommendation evidence isolation.
- The first complete Edge run for migrations 042–044 passed 14 of 16, including ranking policy publication/reload and bilingual recommendations. The expired workload and administrator invitation flows timed out while other regression processes were running. No root cause was confirmed. Production build and typecheck passed after that run. A serial final regression is required.

- Migration 045 and source metadata pagination passed the full PGlite suite with 61 passed, 0 failed and 0 skipped. The regression checks tied timestamps, zero member counts, cursor ownership and cross-tenant denial. The serial Edge run passed all 16 authenticated and both public cases. It exercised using the older-history control and report catalog recovery from a controlled 503. The two timeout cases from the previous combined run passed. Their earlier runtime cause remains unconfirmed.

- The combined restart, scheduled credential rotation, protected archive history, ranking evaluations and suggestion feedback checkpoint passed `npm.cmd run test:isolated` with 62 passed, 0 failed and 0 skipped. The scheduled rotation's first run exposed the same UUID audit-column contract as manual refresh. The scheduled worker now generates a UUID. Lint and formatting passed.
- The first Edge run after these changes passed 17 of 18, including cursor restart and recommendation feedback. The archive fixture failed before navigation because it lacked the encrypted credential required by the existing connected-state constraint. The synthetic fixture has been corrected for the next serial run.

- Migrations 049–050 passed `npm.cmd run test:isolated` with 66 passed, 0 failed and 0 skipped. The new cases exercise authorized Instagram JPEG transfer into existing file grants, denied host/redirect/DNS/oversize responses, notice deduplication, notice revocation after ownership change and automatic archive after credential rotation. The early 050 fixture omitted the connected-state credential and the migration initially retained the old kind check. Both were corrected. The lint-only follow-up replaced an escaped control-character regex with Unicode character classes while retaining URL validation.
- Public Edge and Windows unit suites passed 2 and 17 respectively. The full authenticated run after ranking comparison passed 17 of 18 while the archive case still selected the media field by label text. Correcting it to the actual combobox role made the targeted Edge test pass, including the browser-decoded JPEG and revoked access. The isolated browser runner supplies its own disposable store when no root is set.

- Migration 051 passed Prisma validation and `npm.cmd run test:isolated` with 67 passed, 0 failed and 0 skipped. The MP4 fixture exercises an owned Graph VIDEO reference, pinned and MIME-checked transfer, file-type box validation, shared protected preview/download and revocation. Live playback and live provider acceptance remain open.
- `npm.cmd run test:unit` passed 17. Final serial public Edge passed 2 and authenticated Edge passed 19, with no failures or skips. The authenticated run used the runner-created storage directory and covered a decoded historical JPEG, the Instagram expiry inbox link and revoked notices, and ranking comparison. Lint and formatting passed. The local Git scan passed with no known credential patterns in 31 unpublished commits and no suspicious paths, and its disposable positive fixture found one staged synthetic token pattern and one private-env path.

- Migrations 052–053 passed Prisma validation and `npm.cmd run test:isolated` with 70 passed, 0 failed and 0 skipped. The cases exercise carousel pagination and parent/child ownership, prior media regressions, report publication and notice deduplication, and current artifact/membership denial. `npm.cmd run test:unit` passed 17. Lint and formatting passed after removing an unnecessary cursor-regex escape.
- Public Edge passed 2. First full authenticated run after the album test and notice flow passed 18 of 19. The album case verified media filtering, rendered historical JPEG, explicit incomplete album state and revocation. The PDF browser scenario produced both reports and notices and followed a notice link, then found two headings matching its loose selector. Its assertion now targets the exact report heading. A final serial run remains required.

- Migration 054 passed Prisma validation and `npm.cmd run test:isolated` with 72 passed, 0 failed and 0 skipped. The new cases cover owned professional metadata, zero versus absent followers, photo checksum deduplication and capture timestamps, protected grants, and mid-request access loss before the second provider request. Lint, formatting, 17 unit tests and both public Edge tests passed.
- The first complete authenticated run for 054 passed 17 of 19. The report completion browser flow passed in both languages and hid expired notices. The new follower check matched a rendered definition and a second copy in collapsed history. Its locator now targets exposed accessible terms and definitions. The administrator invitation flow encountered an ECONNRESET from the local proxy during acceptance. Its underlying cause remains unconfirmed. The authenticated HttpOnly cookie check passed and found no current token value in local storage.

- Migration 055 passed Prisma validation and the full isolated integration suite with 73 passed, 0 failed and 0 skipped. The first run exposed the legacy owner schedule-slot constraint rejecting delegated slots. The replacement preserves the legacy invariant and adds a distinct grant-bound slot shape. The passing suite covers consent, tenant denial, independent recipient report contents, stale jobs, duplicate slots, expiry, revoked memberships and grant denial.

- Migration 055 native Windows unit tests passed 17, and lint and formatting passed. Both public Edge scenarios passed. The new authenticated Edge scenario passed offer, private recipient consent, owner revocation and recipient reload in distinct browser contexts.

- Full authenticated Edge on 055 ran 20 scenarios. Seventeen passed, including the new consent test and report PDF flow. The administrator dashboard metrics did not appear before its assertion deadline, and the token-budget/ranking and Instagram expiry tests reached their scenario deadlines. No underlying cause was confirmed. The shell's conditional sequence did not run build or typecheck after this browser result.

- Prisma validated and generated migration 058's client. The first 056–058 isolated integration execution reported 73 passed, 2 failed and 1 cancelled. Both new fixture failures omitted a connected account's required encrypted credential field. The existing API health test exceeded its deadline and passed in a separate unchanged run. After correcting both fixtures, `node tests/support/pglite.mjs` passed all 76 with 0 failed, cancelled or skipped. The suite includes organization-match replay and revocation, preference authorization and all four supported in-app kinds, quarantine suspension and release without restoring old grants, and dashboard report totals after delegation revocation.
- Service compilation, production web build, lint, formatting and typecheck passed. Windows unit tests passed 17. Both public Edge scenarios passed against the optimized web build. The first optimized authenticated launch timed out during API startup. The next started successfully and passed 21 of 22. Its sole failed browser test selected the visible language combobox by exact label text. The selector now uses its accessible role and name. The old administrator, budget and expiry cases that timed out on the 055 development-server run passed on the optimized build.

- Final 056–058 verification passed all 76 isolated integration tests and 22 authenticated Edge scenarios against the optimized web build, with no failures or skips. The organization rule fixture also verifies no new collection runs or observations were created by matching.

- Migration 059 passed Prisma validation and generation, service compilation, production web build, lint, formatting, typecheck, and 77 isolated integration tests with 0 failures or skips. The team matching case exercises membership, publisher downgrade, independent source and connection access, cross-tenant denial, replay and version conflicts. Two targeted authenticated Edge regressions for workspace administration and connection access passed.

- Ranking trend built successfully and its targeted authenticated Edge scenario passed, including rank points, a missing evaluation and clearing data when the API denies access. The initial grep used the feature name instead of the containing scenario name and selected zero tests.

- Migration 060 topic and archive batch passed 77 isolated integration tests and a targeted production-build Edge topic creation and persistence flow. The controlled API fixture checked independent source and connection changes for both match and archive filters. Intermediate failures included a legacy test payload carrying an organization topic, an outdated API build and missing synthetic connection visibility. Native PostgreSQL/live qualification remains pending.

- Topic, archive and historical batch: 78 isolated integration tests passed with no failures or skips. The historical case covered stale versions, independent source and connection revocation, cap and date rejection, tenant denial, matching and replay. The targeted optimized Edge flow passed topic creation/binding, submission of the archive filter and historical matching with an empty authorized result.

- Full optimized Edge regression for migration 060 passed 23/23. Migration 061 passed Prisma validation and generation, service compilation, optimized web build, lint, formatting and 78 isolated integration tests. The targeted Edge scenario passed persisted history after reload, 403 after source revocation, access restored with the source, then 403 after independent connection revocation. An initial browser assertion selected the history GET rather than the execution POST and was corrected to require the POST method.

- Historical execution paging passed all 78 isolated integration tests and its targeted optimized Edge flow. Coverage includes tied run timestamps, no overlap between pages, invalid cursor rejection and source or connection revocation on both the first page and cursor requests. The browser loaded older runs and denied history after independently revoking each resource.

- Migration 062 passed 79 isolated integration tests with zero failures or skips, Prisma validation and generation, service compilation, typecheck, lint, formatting and optimized web build. The controlled dispatch/worker test processed 101 persisted observations, deduplicated replay, rejected stale rule versions and failed closed on independent source and connection revocation. Targeted Edge passed queued submission and the existing paginated historical permission flow after switching its status assertion to the rendered row. Automatic review intermittently rejected command startup with HTTP 404; the subsequent reviewed test command ran successfully. Actual Redis/BullMQ was not used.

- Migration 063 passed 79 isolated integration tests and its targeted optimized Edge flow. Migration 064 passed 79 isolated integration tests; the controlled replay processed 251 observations, rejected a stale generation, withheld partial outputs, cleaned up on cancellation and denied publication after source or connection revocation. Live Redis/BullMQ and PostgreSQL are separate acceptance gates.

- Final migration 064 regression passed all 79 isolated integration tests and 23 optimized authenticated Edge scenarios. The integration case recovered an expired lease between batches by dispatching the current generation, rejected the stale generation, and published only after the remaining batches finished.

- Migration 065 passed 79 isolated integration tests, 17 unit tests, targeted optimized Edge, Prisma validation and generation, production build, lint, formatting and typecheck. Fixtures cover topic tenant, personal and team isolation, archive/restore, optimistic versions, scoped audit reads and archived topics withholding matches. The prior 064 full authenticated Edge regression remains 23/23; the 065 browser check was targeted.

- Topic statistics checkpoint: final serial isolated integration 79/79 (zero failures/skips), optimized authenticated Edge 23/23, public Edge 2/2. An earlier concurrent integration run failed on a null foreign-topic fixture return before the authorization assertion. The serial rerun passed unchanged; root cause remains unconfirmed. Integration covers unauthorized tenant/team access, team revocation, source/connection revocation, archive state and distinct counts.

- Migration 066 passed 79 isolated integration tests with zero failures/skips, Prisma validation and generation, web build and one optimized Edge scenario. A prior browser run relied on implicit topic selection after changing rule scope; the test now explicitly selects the topic.

- Topic frequency passed 79 isolated integration tests and 23 optimized authenticated Edge scenarios run concurrently with separate PGlite instances. The prior null foreign-topic fixture did not recur; its root cause remains unresolved. Coverage includes normalization, separate occurrence and distinct counts, network filters and independent ACL revocation.

- Topic trends passed 79 isolated integration tests, 18 unit tests and the targeted optimized Edge flow. Coverage includes UTC week/month boundaries, metric absence versus zero, and independent source/connection denial. The foreign-topic fixture anomaly recurred on Prisma direct writes (null create result or zero createMany count). Creating and verifying that fixture through the authenticated foreign-tenant API passed the same strict cross-tenant assertions. The underlying direct-write failure remains unresolved.

- Migration 067 and comparative topic analytics passed 79 isolated integration tests, 19 unit tests, 23 authenticated Edge scenarios and two public Edge scenarios. Prisma validation, lint, typecheck, formatting and the optimized build passed. Evidence covers both periods, separate ACL revocations and atomic publication after 1,051 observations. An initial run exposed reuse of a provider fixture ID across scenarios. A distinct fixture ID fixed the collision, and the same complete integration suite passed. No native storage, database or live provider claim is implied.

- Dashboard metric grid audit passed 2/2 standalone Edge scenarios on the optimized Windows build. The English dashboard showed no page overflow at 360, 390, 430, 768, 1024, 1280, 1440 and 1920 pixels. Public entry and sign-in used the real routes. Dynamic audit checks intercepted requests with synthetic responses. Eight reviewed screenshots and the route inventory are in [the Edge audit](ui-audit/README.md).

- Migrations 068–069 passed 79 isolated integration tests, including independently revoked source and connection grants, revoked rule access, scheduled ranking policy activation, a 2,051-observation operation across 21 segments, no partial publication, concurrent admission, quota changes, and lease-based concurrency. The authenticated Edge topic flow persisted two evaluations, compared them after reload, and configured quota. Earlier browser runs exposed an unopened topic section after reload, an Edge response-body wait, and an omitted selectedCount projection; the scenario now opens the section and checks persisted records, and the API explicitly projects the count. The updated topic scenario passed on the optimized build.

- Final migration 069 build at 096e1bc passed 79 isolated integration tests and 23 authenticated optimized Edge scenarios. The same product batch passed 19 unit, two public Edge and two standalone visual audit scenarios. There were no skipped tests in the completed regression.

- Filtered period evidence passed the complete 79-test isolated integration regression after the decoded cursor ID replaced the opaque cursor in the database lookup. Tests cover a 20-plus-one result page, reuse by a different actor or filter, and source/connection revocation. The optimized Edge regression passed 23 authenticated, two public and two standalone visual scenarios. Two reviewed authenticated management captures show the persistent topic comparison and quota panel. Unit tests passed 19/19. Prisma validation, lint, typecheck, formatting and service/web build passed.

- Final product regression passed 19 unit, 79 isolated integration, 23 authenticated Edge and two public Edge scenarios. The two standalone visual scenarios and one authenticated source audit also passed, for 126 successful cases with no skipped cases in the final suite runs. Initial concurrent visual checks encountered API startup delay and sign-in link navigation instability. A serial source rerun and a visual rerun with link target assertion and explicit navigation passed. Build, Prisma validation, lint, typecheck and formatting passed. Popularity checks cover repeated observations, zero versus absent metrics, unchanged relevance, saved values and the Persian UI.

- Comparative frequency passed the organization matching fixture, a dedicated compiled test for a comparison term outside the other period's top 20, and the targeted Persian Edge workflow. The native Windows unit run passed 19/19 with permission to create the storage test junction. The accounting script verifies phase assignments against the original phase headings, including KAV-10-005 in Phase 08.

- Topic expression evidence and deterministic source term suggestions passed their isolated organization matching and provider registry scenarios. The Persian Edge workflow applied an explicit observation date, opened keyword evidence and verified an unavailable publication date. Publication bounds, exact ranked-word/hashtag evidence, and separate source/connection revocations are checked by the matching fixture. Concurrent full runs exposed account-lifecycle and browser timeouts; the serial rerun tracks the final regression independently. The UI review ZIP was generated outside Git and its 12 PNGs and README were checked against the archive manifest.

- Sequential isolated integration passed 80/80 for the date, evidence and recommendation checkpoint. The exact-expression checkpoint built successfully and passed five focused isolated tests for phrase boundaries, normalized keywords and hashtags, date and scope intersections, exact evidence, separate ACL revocations and filter/actor-bound cursor resumption.

- Enterprise checkpoint builds on 0931bbe. The fixed-build Edge run recovered media archive, evidence retention and Instagram expiry. Organization management reproducibly showed a pending invitation request in one run. The invitation form now announces progress and bounds the request, and the scenario awaits the actual acceptance response before asserting success. Targeted recovery passed all four cases, and the subsequent full optimized Edge run passed 23/23. Isolated integration passed 80/80, units 19/19, public Edge 3/3 and the authenticated visual audit 1/1. Four new screenshots were reviewed.

- Report and management sectioning passed the optimized build, four targeted Edge workflows and the complete 23-case authenticated Edge suite. Browser assertions cover management navigation, archive search, report form groups, queued PDF generation, protected downloads and scheduling. Captured the actual queued report before its protected execution.
- The workspace notification count passed the focused PGlite expiry fixture (1/1). It verifies no-store, anonymous rejection, separate recipient counts and immediate exclusion after connection ownership changes.
- The parallel closure batch ran 80/80 isolated integration tests after correcting the connection-disconnect fixture to clear its synthetic credential in the same update. In the first full run, that fixture violated the existing database constraint and produced three failed test entries, including the parent suite failures. The final targeted recommendation run passed 31/31 after adding the archived-topic denial check. The organization matching file passed 4/4. The Windows unit suite passed 19/19 and the public Edge suite passed 3/3. Prisma validation and the integrated optimized service and web build exited zero.
- Authenticated Edge initially passed 22/23. The changed analytical archive scenario exposed a mobile filter layout issue. Field layout now uses a grid container within the accessible fieldset. The rebuilt targeted scenario passed with visible field geometry at 390 and 1280 pixels, Persian RTL and English LTR evidence results, and historical jobs after reload and revocation. The account assignment and toolbar count workflow passed its targeted run. Two public visual audit scenarios passed. The three new reviewed screenshots use synthetic data.
- Published checkpoint 7f5b19c passed all 23 authenticated Edge scenarios together under the optimized build with the isolated Windows API. The separate authenticated visual audit completed its assertions, then exited 1 due to an in-flight notification-count test route at teardown. The audit route must drain before the test finishes.
- The authenticated visual audit exited zero after its test teardown began draining outstanding API route handlers. The migration 071 recommendation fixture passed 31/31 after target authorization checks were added. It verifies immutable keyword and hashtag changes, concurrent replay, stale revision, target rule and target version topic denial, and independent supporting rule, source and connection revocation. Scoped organization matching suites each passed 4/4 for filtered job cursors and exact ranked archive evidence.
- The integrated migration 071 batch passed 80/80 isolated integration tests, 19/19 unit tests, 25/25 authenticated Edge scenarios and 3/3 public Edge scenarios with zero skips. The two new Edge scenarios verify a real one-time account recovery and a persisted keyword-to-rule acceptance. The expanded topic scenario verifies the ranked evidence archive and server-filtered persistent jobs. The public visual audit passed 2/2 under controlled responses. Build, Prisma validation, lint, type checking and formatting passed. The actor/filter binding for Job Center cursors was added after the authenticated suite and has separately targeted verification.
- Integrated migrations 072–073 and scoped automatic activity passed the optimized build and zero-exit validation: 80 isolated integration, 19 unit, 25 authenticated Edge, 3 public Edge, 1 authenticated visual audit and 2 public visual audit scenarios. There were 130 successes, zero failures and zero skips in those runs. Lint, typecheck, formatting and Prisma validation passed. The controlled Instagram activity fixture initially assumed a second manager could not call the route. It now verifies that the second manager receives an empty actor-private projection, that an anonymous caller receives 401, and that source and connection revocation independently remove all affected activity. No native service or live provider claim is credited.
- The dedicated Job Center and saved ranked archive follow-up passed the integrated build, all four organization-matching integration tests, and the expanded targeted Edge scenario. The browser saved and reopened the ranked scope after navigating away, then verified the Job Center as a standalone application route. The initial browser test matched both the open and delete buttons by partial name. The corrected test uses the exact open-action name.
- Published product checkpoint `f078fb1` then passed the full isolated regression: 80 integration, 19 unit, 25 authenticated Edge, 3 public Edge, 2 public visual audit and 1 authenticated visual audit. All six commands exited zero with zero failed or skipped cases. Build, lint and formatting passed. The UI review ZIP for this product commit contains 24 real Edge screenshots and six supporting entries, with the archived file hashes checked against the manifest.

## Operational release checkpoint

The Windows startup wrapper validates Node.js 24, protected filesystem storage and dedicated PostgreSQL before an optimized web build. It starts API, web and worker as one supervised group, checks local listeners and reports fresh queue and worker status. The administrator command uses a masked prompt and a one-time transaction on a fresh instance. Backup bundles protect the dump and file metadata integrity and restore only to a separate empty destination.

Verification for this batch includes 81/81 isolated integration tests, 21/21 unit tests, the optimized custom-origin build, and the startup configuration smoke check. The real local PostgreSQL connection was refused and the Redis/BullMQ probe could not connect. This checkout has no .env and PostgreSQL backup utilities were not detected. Native service startup, worker dispatch and database plus storage restore remain open. No live provider session was used.

On the Release A candidate, authenticated Edge passed 25/25, public Edge passed 3/3, and the public visual audit passed 2/2. Prisma validation passed. A follow-up guarded remote backups with certificate verification and kept restore local. Negative command-line checks rejected a remote backup without full TLS verification and a remote restore before connecting.

The authenticated visual audit passed 1/1 and full typecheck exited zero. Across the six isolated suites, 133 tests passed (81 integration, 21 unit, 25 authenticated Edge, 3 public Edge and 3 visual audit) with no failures or skips. This count excludes the separate startup and archive argument smoke checks.

The Job Center ownership filter passed all 31 isolated registry cases and the targeted authenticated Edge journey. The registry fixture verifies that authorized collection results can be filtered by the originating actor without returning actor identifiers or widening source access. The optimized web build and typecheck exited zero.

### 2026-12-17 • RC.4 work from 9e725c6

W10-B1/D1 (KAV-12-004, KAV-12-005, KAV-12-009) now carries review scope and task creation window into the authorized workload catalog. tests/e2e/report-execution.spec.ts covers team/90, preview, controlled PDF execution in both languages and protected downloads. This is aggregate reporting, not a case-specific report. No permission, migration or PASS changes. Next exercise populated case closure through notification and implement source-registration proposals.

Native Ubuntu templates and hybrid instructions are in UBUNTU.md. Node configuration bootstrap creates a new file exclusively. Ubuntu, systemd, live infrastructure, provider delivery and restore remain unverified. Release A NOT READY.

Windows controlled checks exited 0 for npm.cmd run build, test:unit (21), test:isolated (81), test:e2e:isolated (25 Edge), test:e2e (3 public Edge), lint, typecheck, format:check and Prisma validate with a non-live test URL. The new configuration bootstrap test separately passed with node --test tests/unit/config-bootstrap.test.mjs. Git Bash syntax passed for 11 scripts before common.sh extraction. Automatic approval review HTTP 404 prevented the subsequent combined final syntax, unit and visual audit run. No final integrated regression claim.

### RC.4 • 2026-12-17 • migration 074

KAV-05-001/002/003, KAV-09-003, KAV-12-004/005/006. Personal registration proposals derive from same-provider HTTPS tokens in the latest 100 authorized observations within 30 days (first 16,000 characters, up to 25 candidates, latest 100 proposals shown). Generation does not register or collect. Only the current connection owner with source access can review. Expiry, feedback, dismissal and suspended registration use serializable transactions, revision checks and audit. Registration still requires separate provider access verification and activation. No live discovery or inferred identities. Source profile and timeline link to authorized archive evidence. The team case browser journey now completes a task, records decisions, closes, reloads, previews aggregate workload, downloads protected PDFs and checks notices. The test drives the execution handler directly.

Remaining work includes automatic recommendation scheduling, proposal pagination and renewal, case-specific evidence reporting, real queue recovery and live acceptance. Next test an authorized collection through matching, archived evidence and case creation in one journey. No change to requirement counts. Release A NOT READY.

Windows controlled regression on this change set, exit 0. npm.cmd run build:services and build:web (API origin http://127.0.0.1:43655), db:generate, prisma validate with a non-live URL, lint, typecheck and format:check after formatting. npm.cmd run test:unit 22, node tests/support/pglite.mjs 82, node tests/support/pglite.mjs browser --workers 1 with built Edge web 43654/API 43655 26, npm.cmd run test:e2e -- --workers 1 public 3, playwright.ui-audit.config.ts 2 and authenticated PGlite playwright.auth-ui-audit.config.ts 1. Total 136 passed, zero failed/skipped. Git Bash -n passed for scripts/linux/*.sh. Initial combined approval HTTP 404, sandbox EACCES and EPERM were resolved with separately approved local commands. Initial team selector timed out, corrected to use the combobox accessible name with unchanged timeout. No operational .env or live acceptance.

### Post-RC.4 • 2026-12-17 • migration 075

The connection owner can opt into 1/6/24-hour observed-link proposals and pause via the bilingual source panel. The existing worker polls due schedules, claims at most ten per pass and rechecks source, owner, connection, membership and expiration. A denied run pauses and audits. Renewal requires a newer distinct authorized observation. Acceptance remains suspended. No additional collection or external AI call.

The controlled Telegram journey in tests/integration/monitoring-registry.test.mjs now covers connection, verification, scheduled metadata, webhook observation, protected preview, matching, archive, deterministic analysis, scheduled recommendation, case evidence, task, decisions, protected workload XLSX, notice and revocation. This is a service journey with fixture handlers. A single browser journey, live delivery, native queue recovery and a dedicated case report remain open. Next implement a case-specific report with per-evidence authorization on preview, generation and download. Release A NOT READY. No operational .env, DATABASE_URL, REDIS_URL or KAVOSH_CREDENTIAL_KEY. Follow OPERATIONAL-SETUP-CHECKLIST.md.

Post-RC.4 Windows product checkpoint. Exit 0 for npm.cmd run build:services, build:web, db:generate, lint, typecheck, format:check, prisma validate with a non-live URL, node scripts/reconcile-requirements.mjs and Git Bash -n on scripts/linux/*.sh. npm.cmd run test:unit 23, node tests/support/pglite.mjs 83, node tests/support/pglite.mjs browser --workers 1 on built Edge 43750/API 43751 26, npm.cmd run test:e2e -- --workers 1 public 3, playwright.ui-audit.config.ts 2 and authenticated playwright.auth-ui-audit.config.ts 1. Total 138 passed, 0 failed or skipped on final runs. First browser run timed out at task completion. The scenario now awaits the empty task list, successful POST and visible title before completion. Unchanged timeout. Initial approval timeout for local regression resolved on permitted retry.

### Owner case report preview after 5f8fefe

KAV-11-005 and KAV-12-004/005/006. GET review-cases/:id/report and case-report.tsx now provide an audited, no-store Persian owner preview in a repeatable-read transaction. Primary observation access gates the report. Additional evidence is filtered independently. The report shows up to 100 recent rows per section and links to the authorized archive. The Telegram journey checks loss of access after disconnect and report-execution.spec.ts opens a populated closed case in Edge.

Final integrated checks exited 0 on Windows. npm.cmd run build:services, build:web, lint, typecheck, format:check, prisma validate, test:unit (23), node tests/support/pglite.mjs (83), built Edge ports 43750/43751 via PGlite browser (26), public test:e2e (3), public and authenticated visual audit configs (2+1). 138 passed, zero failed/skipped. Next extend the protected report execution and artifact authorization to case-specific PDF/XLSX including file evidence and notifications. Existing files are workload exports only. No new migration or PASS. No native acceptance.

### Migration 076 • 2026-12-19 • from 5cf9154

Controlled Windows checks on the integrated code. npm.cmd run db:generate, build:services, build:web, lint, typecheck, format:check, prisma validate with a non-live URL and Git Bash -n scripts/linux/*.sh all exited 0. npm.cmd run test:unit 26, node tests/support/pglite.mjs 85, node tests/support/pglite.mjs browser --workers 1 --output test-results/cluster-check 27, npm.cmd run test:e2e -- --workers 1 --output test-results/public-check 3, public and authenticated audit configurations 2+1. Built Edge ports 43850/43851. Final 144 passed, 0 failed or skipped. The new capability test initially expected the wrong MTProto tokenRefresh category. The corrected test asserts UNSUPPORTED specifically. Node emitted a pg concurrent-query deprecation warning. The separate targeted ESLint invocation on a browser spec flagged its existing dynamic require. Repository lint passed.

The controlled Instagram and Telegram scenarios include topic snapshots, review decisions, private exports and revocation. The browser exercises duplicate analysis and both case export formats and languages. Tests cover binary signatures, worksheet contents and escaped PDF HTML, not independent review of every rendered page. Case projections are invalidated when their current digest differs. No provider, native service, SMTP, privileged installation or deployment was attempted without configuration.

## RC.5 pilot checks from 9a92b1c

Native Windows. Prisma validation, ESLint, service and Next builds, both TypeScript checks and format checks passed. Unit 29 passed including preflight rejection and proxy and upgrade order. PGlite 85 passed. Edge 27 authenticated, 3 public and 3 visual passed. No skips or failures in these suites. The initial browser batch preceded the case projection correction. A trace of the controlled Instagram case report showed Prisma PgTransaction overlapping sibling ContentObservation, ReviewTask, ReviewDecision and ReviewObservationEvidence reads. Sequential scoped reads and an Instagram warning assertion passed the focused 45 tests and the subsequent full 85 with no concurrent query warning. Counts exclude reruns.

Git Bash syntax checked Linux and Ubuntu scripts and rejected invalid upgrade arguments. No Ubuntu installation, Nginx routing, systemd restart, PostgreSQL, Redis/BullMQ, real provider, upgrade or isolated restore acceptance on this host. See PILOT.md and UPGRADE.md for remaining checks.
After the correction, the authenticated topic revocation and bilingual queued report download scenarios both passed again without the concurrent query warning.
