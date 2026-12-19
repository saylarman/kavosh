# Edge UI audit

The audit ran Microsoft Edge against the Windows production build associated with `744f33a`. The two scenarios passed in 8.0 seconds. Public entry and sign-in used the real application routes. Dashboard, report and denied-source HTTP responses were controlled synthetic fixtures. Screenshots contain only public UI and synthetic values. This audit verifies presentation and interaction; authenticated API and provider acceptance have separate evidence.

| Screen | Viewport and theme | Observed behavior |
|---|---|---|
| [Entry](evidence/entry-desktop-light.png) | 1440 × 900, light | Persian title, RTL document and public workspace links. |
| [Sign-in](evidence/signin-mobile-dark.png) | 390 × 844, dark | Tab moves from email to password; keyboard focus ring is visible. |
| [Dashboard](evidence/dashboard-mobile-dark.png) | 390 × 844, dark | Persian RTL, no horizontal overflow in fixture, visible distinction between unavailable and zero. |
| [Dashboard](evidence/dashboard-desktop-english.png) | 1440 × 900, light | Language selector switches the dashboard to English LTR. |
| [Denied source](evidence/source-denied-tablet-light.png) | 768 × 900, light | An HTTP 403 produces an inline Persian alert and keeps the return link visible. |
| [Reports](evidence/reports-empty-tablet-light.png) | 768 × 900, light | An empty schedule list has explanatory text and report controls remain visible. |

The baseline dashboard uses a single metric column on desktop. The follow-up introduces a responsive card grid with the same semantic label/value pairs. The report screen still stacks preview, saved configuration, export, execution and scheduling in a long form. Global language switching is absent in the sampled entry and sign-in pages. Screen reader announcements, color contrast ratios, full keyboard navigation, and authenticated UI states beyond these fixtures remain open.

The follow-up production build passed both Edge scenarios in 10.5 seconds. The English dashboard showed no document overflow at widths of 360, 390, 430, 768, 1024, 1280, 1440 and 1920 pixels. Grid assertions confirmed one column at the three phone widths and multiple columns from 768 pixels. The replacement layout is captured in [English desktop](evidence/dashboard-grid-desktop-english.png) and [Persian mobile](evidence/dashboard-grid-mobile-dark.png). The six baseline images remain preserved.

## Route inventory and audit coverage

The inventory covers the 19 App Router pages. Nine have route-specific screenshots and ten have browser assertions without a dedicated visual capture. Each screenshot covers a specific state, viewport and theme.

| Route | Visual audit classification |
|---|---|
| `/` | **Screenshot.** Public entry and heading/direction assertions. |
| `/sessions` | **Screenshot.** Public form, field type and keyboard focus. Authenticated session assertions are separate. |
| `/management` | **Authenticated panel screenshots.** [Reloaded topic comparison](evidence/topic-ranking-comparison-fa.png) and [persisted quota controls](evidence/historical-replay-quota-fa.png). Full management layout and denied states remain open. |
| `/jobs/[organizationId]` | **Authenticated screenshot.** [Dedicated Job Center](evidence/job-center-workspace-fa.png), current navigation state and persisted historical jobs. |
| `/review` | **Authenticated screenshots.** Ranked analytical evidence in both languages. Browser assertions also cover archived media and revoked version visibility. |
| `/review/[organizationId]` | **Browser assertions.** Case and task persistence, board ordering, conflict recovery and team assignment. |
| `/sources/[organizationId]/[sourceId]` | **Authenticated screenshots.** [Populated](evidence/source-authenticated-populated.png) and [revoked](evidence/source-authenticated-revoked.png) after a real HTTP 403, plus a controlled denied-state capture. |
| `/dashboard/[organizationId]` | **Screenshot.** Controlled populated and unavailable values, localization and responsive grid. Separate authenticated assertions cover scope changes and retry. |
| `/operations` | **Browser assertions.** Platform-admin heading and API/database health presentation. Shared dashboard layout has separate screenshots. |
| `/reports/[organizationId]` | **Screenshot.** Controlled empty schedule and history state. Separate authenticated assertions cover consent, expiry and protected downloads. |
| `/storage/[organizationId]` | **Browser assertions.** Read-only inspection, preservation hold release and controlled deletion history. |
| `/notifications/[organizationId]` | **Browser assertions.** Assignment archiving, locale-specific preferences and Instagram expiry links. |
| `/intelligence/[organizationId]` | **Browser assertions.** Saved policy survives reload, evaluations are selectable, and the comparison/trend clears results on denial. Trend points and denial use controlled route responses. |
| `/intelligence/[organizationId]/provider` | **Browser assertions.** Provider configuration and secret non-display. |
| `/intelligence/[organizationId]/budget` | **Browser assertions.** Token limits persist and render in both languages. |
| `/intelligence/[organizationId]/observations/[observationId]` | **Browser assertions.** Deterministic analysis persistence, media/evidence controls and revocation. |
| `/security` | **Browser assertions.** MFA enrollment and recovery-code use during an invitation journey. |
| `/invitation` | **Browser assertions.** Controlled invitation acceptance and follow-on sign-in. |
| `/account-action` | **Browser assertions.** Malformed and replayed links fail. A one-time synthetic reset link updates the password and the next sign-in succeeds. |

### Route access and browser evidence

The public entry route `/` is functional for its tested navigation scope. The other 18 routes are partial at product-acceptance level. Their tables below record implemented workflows, route-level assertions and sampled screenshots.

Paths in the API column are relative to `/api/v1`. `{org}` abbreviates `organizations/:organizationId`. Access describes the protected operation, since the frontend route shell can often render before an API returns 401 or 403. The browser column lists assertions present in the authenticated Playwright source. It does not assert that a particular run passed. See the [identity scenarios](../../tests/e2e/identity.spec.ts), [report scenario](../../tests/e2e/report-execution.spec.ts) and [test evidence](../TEST-EVIDENCE.md).

| Route | Audience and principal API families | Authenticated scenario scope in source |
|---|---|---|
| `/` | Public entry; no data API. | Separate public entry checks for RTL and links. |
| `/sessions` | Public sign-in; current actor manages sessions under `sessions` and `sessions/scopes`. | Sign-in, sign-out and revoked-session behavior in identity journeys. |
| `/management` | Eligible organization or team managers with action-specific grants; platform administrators can create organizations. `sessions/scopes`, `organizations`, `{org}/teams`, `{org}/invitations`, `{org}/sources`, `{org}/connections`, `{org}/rules`, `{org}/saved-rules`. | Organization/team/role administration, invitation issuance and topic-to-source rule binding. |
| `/review` | Active member with current connection and resource scope. `sessions/scopes`, `{org}/content`, `{org}/matches`, `{org}/monitoring-jobs`. | Authorized archive media, version browsing and access revocation; reviewer workspace after invitation. |
| `/review/[organizationId]` | Current case actors. Case, task and mutation privileges are checked separately; evidence also uses source authorization. `{org}/review-cases` and nested tasks/evidence/status routes. | Case and task persistence, column movement, stale conflict recovery, board ordering and team assignment. |
| `/sources/[organizationId]/[sourceId]` | Active member with current source and connection grants; collection mutations are restricted to permitted source owners. `{org}/sources/:sourceId`, nested profile, recommendations and collection. | Persian/English provider limits, recommendation links, Instagram restart and revoked-source denial. |
| `/dashboard/[organizationId]` | Active organization member; counts are scoped to actor and current resources. `{org}/dashboard`. | Scope and language switch, failed or stalled request retry. |
| `/operations` | Active platform administrator. `platform/dashboard`. | Management journey checks heading and API/database health presentation. |
| `/reports/[organizationId]` | Active membership, schedule ownership or explicit recipient acceptance; exports additionally require current data authorization and an actor-bound grant. `{org}/review-cases/reports`, schedules, recipients, executions and exports. | Persisted schedules, consent and owner revocation, expired output and protected Persian/English PDF download. |
| `/storage/[organizationId]` | Workspace management permission and current protected-object grants; selected mutations require reauthentication. `{org}/storage` reconciliation, retention, holds, deletion and quarantine. | Read-only inspection, preservation hold release and deletion history; deletion history uses controlled responses. |
| `/notifications/[organizationId]` | Active recipient with current membership and applicable event scope. `{org}/notifications`. | Assignment archiving, notification settings in both locales, Instagram expiry notice link and revoked visibility. |
| `/intelligence/[organizationId]` | Active organization members for scoped ranking; management permission for protected configuration actions. `{org}/intelligence` rankings and automatic settings. | Browser publishes a policy, checks persistence after reload, saves evaluations, compares them and verifies results clear on denial. Trend row and denied-result responses are controlled in this scenario. |
| `/intelligence/[organizationId]/provider` | Authorized organization management; protected changes require credential reauthentication. `{org}/intelligence/provider`. | Provider configuration and secret non-display. |
| `/intelligence/[organizationId]/budget` | Authorized organization management. `{org}/intelligence/budget`. | Budget persists and displays in Persian and English. |
| `/intelligence/[organizationId]/observations/[observationId]` | Actor with current observation, source and connection grants; analysis output stays scoped to the requester. `{org}/intelligence/observations/:observationId` and nested run/correction routes. | Deterministic analysis persistence, media/evidence interactions and revocation. |
| `/security` | Current account actor, with additional proof for sensitive mutations. `mfa` and `account-actions/email-change`. | Invitation journey continues into MFA enrollment and recovery-code use. |
| `/invitation` | Public acceptance form; server validates invitation and eligibility. `invitations/accept`. | Acceptance of a controlled invitation and subsequent sign-in. |
| `/account-action` | Public request and token-confirmation forms. `account-actions/request`, `account-actions/confirm`. | Synthetic reset in Edge verifies fragment removal, localized feedback, replay denial and subsequent sign-in. |

### Remaining visual acceptance

1. Extend authenticated source coverage to loading, empty and retry states, then cover archive and management in real authenticated Edge fixtures. Require explicit assertions that denied details and stale media links disappear.
2. Verify keyboard-only operation for navigation, search filters, board movement and dialogs. Require a visible focus indicator, no keyboard trap, status/error announcements, and focus returned to the calling control after closing a dialog.
3. Check labels, contrast and language context. Require WCAG 2.2 AA contrast measurements for representative stateful controls in each theme and correct accessible names for the RTL and LTR paths. Include the document language where an entire workspace switches locale.
4. Repeat the eight-width matrix on management, archive, review board, reports and storage with populated fixtures. Require no clipped actions or unexpected horizontal document overflow, while allowing intentional local scrolling for dense content.
5. Prioritize direct acceptance for account action, automatic analysis and ranking history. Require browser assertions against production route handlers and an explicit denied state, where applicable, before moving their visual coverage classifications.

Reproduce on Windows with `npm.cmd run build:web`, then `node node_modules/@playwright/test/cli.js test --config=playwright.ui-audit.config.ts`. The audit binds port 43291 and writes captures to ignored `test-results/ui-audit`. Review captures before copying any into tracked documentation.

### Authenticated source capture

The opt-in run uses the production Next.js build and NestJS handlers with a disposable PGlite database on a separate API port. Edge signs in through the real application and views a synthetic organization-shared Telegram source as a non-owner. The fixture then changes the source to personal and checks that the same reviewer receives HTTP 403 and can no longer see the snapshot title. The captures use no live provider call, real account or owner data. Both show a synthetic fixture only.

The run with the explicit 403 assertion passed 1/1 in 14.5 seconds.

```powershell
$env:KAVOSH_CAPTURE_UI_AUDIT = '1'
$env:KAVOSH_E2E_BUILT_WEB = '1'
$env:KAVOSH_E2E_PORT = '43331'
$env:KAVOSH_E2E_API_PORT = '43332'
$env:PLAYWRIGHT_BROWSER_CHANNEL = 'msedge'
node tests/support/pglite.mjs browser '--config=playwright.auth-ui-audit.config.ts'
```

Build the services and web app before running. Captures are opt-in through `KAVOSH_CAPTURE_UI_AUDIT` and go to ignored `test-results/auth-ui-audit`. The source's metadata values have mixed alignment on desktop, with Persian field labels right-aligned and synthetic English values on the far left. Consolidating label/value proximity would improve scanability. The populated fixture contains metadata history and zero archived observations.

### Authenticated management captures

Both captures use the optimized build based on `096e1bc` plus the scoped trend filter and timestamp update in the commit containing these images. Edge ran against the real API and PGlite with a synthetic organization manager. The viewport was the default 1280 × 720, with Persian RTL and light theme. The images are cropped to the verified panels.

| Screen | Route and verified state |
|---|---|
| [Topic ranking comparison](evidence/topic-ranking-comparison-fa.png) | `/management`. Two evaluations saved through the UI are selectable after reload. The evaluation titles preserve milliseconds. The empty-source comparison and effective policy are displayed. |
| [Historical quota](evidence/historical-replay-quota-fa.png) | `/management`. Manager changes active and running limits, and the panel shows the resulting values. |

To reproduce with the optimized API and web build, set `KAVOSH_CAPTURE_UI_EVIDENCE=1` and use the authenticated PGlite Edge harness with `--grep 'binds a Persian topic'`. Captures are saved to the browser runner output directory. Review before publishing.

## Enterprise redesign checkpoint

These four new reviewed Edge images were produced from the integrated redesign based on `0931bbe`. Source screenshots use a synthetic reviewer, a synthetic Telegram source and the actual isolated API. The public sign-in capture was taken with empty credentials.

| ID | Route and state | Locale and viewport | Capture |
|---|---|---|---|
| KUI-07 | Source 360 overview with synthetic metadata | Persian RTL, light, 1440 × 900 viewport | [Desktop](evidence/source-360-desktop-fa.png) |
| KUI-07 | Source access revoked, HTTP 403, metadata absent | Persian RTL, light, 1440 × 900 | [Denied](evidence/source-360-revoked-fa.png) |
| KUI-01 | Mobile modal navigation, closed with Escape in the workflow | Persian RTL, light, 390 × 844 | [Mobile navigation](evidence/workspace-drawer-mobile-fa.png) |
| KUI-02 | Public sign-in with blank credentials | English LTR, dark, 390 × 844 | [Sign-in](evidence/signin-enterprise-mobile-en-dark.png) |

Reproduce the first three via the authenticated UI audit with `KAVOSH_CAPTURE_UI_AUDIT=1`. Reproduce the final image from the public entry suite with the same environment variable. Use separate output folders to retain both sets. See the [design inventory](../ui-design/MASTER-INDEX.md) for all 20 families and remaining coverage.

KUI-16 [queued report workspace](evidence/reports-enterprise-queued-fa.png) shows grouped configuration and a persisted queued PDF in Persian RTL, light theme, at a 1280 × 720 Edge viewport. It uses a synthetic reviewer and the real isolated API. Reproduce in the authenticated PDF workflow with KAVOSH_CAPTURE_UI_AUDIT=1. The source is the report-section checkpoint based on 0dd6f5c.

## Parallel product closure checkpoint

The archive evidence workflow uses the optimized build based on `4dde08c`, an authenticated synthetic organization manager, and the isolated API and database. The archive is opened from ranked expression evidence and shows the permitted observation under the exact analytical scope. The authenticated Edge test also exercises a separate current authorization check when showing historical jobs and notification counts.

| Screen | Route, role and state | Locale and viewport |
|---|---|---|
| [Analytical archive, Persian](evidence/topic-evidence-archive-fa.png) | KUI-09, `/review`, organization manager, scoped synthetic observation | Persian RTL, light, 1280 × 720 |
| [Analytical archive, English](evidence/topic-evidence-archive-en.png) | KUI-09, `/review`, organization manager, same synthetic observation | English LTR, light, 1280 × 720 |
| [Recent job center](evidence/job-center-fa.png) | KUI-15, `/management`, organization manager, persisted queued and cancelled synthetic historical jobs | Persian RTL, light, 1280 × 720 |
| [Server-filtered job center](evidence/job-center-filtered-fa.png) | KUI-15, `/management`, follow-up to `7f5b19c`, organization manager, persisted jobs with an applied type filter and card layout | Persian RTL, light, 1280 × 720 |
| [Selected-volume budgets](evidence/historical-replay-volume-fa.png) | KUI-08/KUI-15, `/management`, follow-up to `98822f1`, manager persists per-job and organization volume limits | Persian RTL, light, 1280 × 720 |
| [Automatic analysis activity](evidence/automatic-analysis-activity-fa.png) | KUI-12, `/intelligence/[organizationId]`, follow-up to `98822f1`, actor-private queued analysis and real status totals | Persian RTL, light, 1280 × 720 |
| [Dedicated Job Center](evidence/job-center-workspace-fa.png) | KUI-15, `/jobs/[organizationId]`, follow-up to `8b4d93b`, organization manager with persisted queued and cancelled synthetic jobs | Persian RTL, light, 1280 × 720 |

Use the authenticated PGlite Edge harness with `KAVOSH_CAPTURE_UI_EVIDENCE=1` and `--grep 'binds a Persian topic'`. The archive, intelligence, job and notification families remain partial. Evidence for the eight viewport widths in the earlier dashboard audit applies to that dashboard. Cross-route assistive technology and contrast acceptance remain open.

### Post-RC.4 route evidence • migration 076

| Existing workspace | API and authorization | Browser evidence |
|---|---|---|
| Topic trend panel | saved-rules/topics/:topicId/clusters, actor-private evidence-checked history and versioned review | identity.spec.ts, topic content groups, Persian and English, disconnect and source revocation |
| /review/[organizationId] | review-cases/:id/report and reports/executions with caseId, owner-only projection checked at request, worker, publication, grant and redemption | report-execution.spec.ts, both locales and file formats |

The review package manifest distinguishes historical captures from the new controlled Edge screenshots. Full responsive and accessibility acceptance remains open.

## Release A RC.5 Ubuntu pilot

The topic trend and grouping panel uses the existing clusters endpoint. [English narrative](evidence/pilot-narrative-en.png) captured in Edge by identity.spec.ts with controlled posts. Reload and independent revocation are checked in that scenario.
