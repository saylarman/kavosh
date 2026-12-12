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

The inventory covers the 18 App Router pages. “Unreviewed” means this visual audit supplied no route-specific screenshot or assertion. Other test suites have separate purposes and results.

| Route | Visual audit classification |
|---|---|
| `/` | Public entry screenshot and heading/direction assertions. |
| `/sessions` | Public sign-in screenshot, field type and keyboard focus assertions; authentication not attempted. |
| `/management` | Link target visible on entry; route unreviewed. |
| `/review` | Link target visible on entry; route unreviewed. |
| `/review/[organizationId]` | Unreviewed. |
| `/sources/[organizationId]/[sourceId]` | Synthetic denied state screenshot and alert assertion; successful state unreviewed. |
| `/dashboard/[organizationId]` | Synthetic populated screenshots and responsive, localization and unavailable-value assertions. |
| `/operations` | Unreviewed; shares the dashboard presentation component. |
| `/reports/[organizationId]` | Synthetic empty schedule and history screenshot; execution and delivery states unreviewed. |
| `/storage/[organizationId]` | Unreviewed. |
| `/notifications/[organizationId]` | Unreviewed. |
| `/intelligence/[organizationId]` | Unreviewed. |
| `/intelligence/[organizationId]/provider` | Unreviewed. |
| `/intelligence/[organizationId]/budget` | Unreviewed. |
| `/intelligence/[organizationId]/observations/[observationId]` | Unreviewed. |
| `/security` | Unreviewed. |
| `/invitation` | Unreviewed. |
| `/account-action` | Unreviewed. |

Reproduce on Windows with `npm.cmd run build:web`, then `node node_modules/@playwright/test/cli.js test --config=playwright.ui-audit.config.ts`. The audit binds port 43291 and writes captures to ignored `test-results/ui-audit`. Review captures before copying any into tracked documentation.
