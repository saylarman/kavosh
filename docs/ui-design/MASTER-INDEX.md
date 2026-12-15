# Kavosh design inventory

The status column describes redesign scope. The 189 product requirements and their four acceptance dimensions remain in the requirement matrix. Browser and screenshot coverage use the existing visual audit manifest.

| ID | Family | Route or workspace | Owning components | Requirement area | Redesign status |
|---|---|---|---|---|---|
| KUI-01 | Design system and shell | Authenticated application routes | RootLayout, ApplicationShell, global theme tokens | KAV-02, KAV-15 | In progress. Organization navigation, locale, theme and mobile drawer present. Global search and shared locale integration remain. |
| KUI-02 | Authentication and account security | /sessions, /invitation, /account-action, /security | SessionsPage and identity forms | KAV-03 | Partial. Sign-in redesigned. Account recovery provides localized errors, one-time link entry and a verified reset journey. Broader visual and native delivery acceptance remain. |
| KUI-03 | Dashboards | /dashboard/[organizationId], /operations | DashboardMetrics | KAV-12 | Filters, metric cards and workload composition present. Detailed trends and drill-down remain. |
| KUI-04 | Organization, teams and users | /management | Workspace, OrganizationAdministration, OrganizationTeams | KAV-03 | In-page navigation and explicit section boundaries preserve the existing operations. Dedicated detail and editing flows remain. |
| KUI-05 | Social connections | /management | MonitoringRegistry | KAV-04 | Existing provider workflows. Focused redesign remains. |
| KUI-06 | Monitoring sources | /management | MonitoringRegistry, MonitoringJobs | KAV-05, KAV-06 | Existing registry and collection actions. List/card redesign remains. |
| KUI-07 | Source profiles | /sources/[organizationId]/[sourceId] | SourceDetails, SourceProfile, SourceCollection | KAV-08 | Source 360 overview, history, collection and suggestions panels. Further localization remains. |
| KUI-08 | Topics and matching | /management, /review | MatchingPreview, ObservationMatches | KAV-07 | Existing rule workflow. Focused redesign remains. |
| KUI-09 | Archive and search | /management, /review | ContentArchive | KAV-08, KAV-09 | Partial. Responsive filters, exact ranked term scopes and authorized analytical links are implemented. Saved analytics scopes and broader state coverage remain. |
| KUI-10 | Content and media | /intelligence/[organizationId]/observations/[observationId], archive | Observation analysis, protected media | KAV-06, KAV-08 | Existing protected operations. Detail redesign remains. |
| KUI-11 | Analytics and ranking | /intelligence/[organizationId], topic workspace | SourceRanking, topic frequency and trend panels | KAV-07, KAV-10 | Existing data-backed comparisons. Dedicated analytical layout remains. |
| KUI-12 | AI and recommendations | Source and intelligence workspaces | SourceRecommendations, observation analysis, AutomaticSettings | KAV-10 | Partial. Durable terms, history, personal rules and topic adoption are implemented. Automatic activity displays current-authorized runs. Source proposals, other recommendation kinds and topic summaries remain. |
| KUI-13 | Review cases and Kanban | /review/[organizationId] | Review board | KAV-11 | Existing workflow. Responsive redesign remains. |
| KUI-14 | Tasks, evidence and decisions | Case workspace | Review task, evidence and decision controls | KAV-11 | Existing operations. Integrated timeline and redesign remain. |
| KUI-15 | Job Center | /management, /review and module pages | MonitoringJobs and domain-specific job panels | KAV-06, KAV-07, KAV-12 | Partial. Six job kinds, server-side history filters and pagination, historical progress, details and failure codes, and cancellation and retry through supported domain routes. Expanded browser acceptance, owner filters and runtime acceptance remain. |
| KUI-16 | Reports | /reports/[organizationId] | Workload report workspace | KAV-12 | Grouped configuration and actions with navigation to saved settings, execution, artifacts and schedules. Report catalog expansion and localization remain. |
| KUI-17 | Notifications | /notifications/[organizationId] and authenticated toolbar | Notification inbox, authorized unread shortcut and preferences | KAV-12 | Partial. Additional event kinds, delivery channels and route-state coverage remain. |
| KUI-18 | AI administration | /intelligence/[organizationId]/provider, /budget | AI provider and budget forms | KAV-10 | Existing administration. Focused redesign remains. |
| KUI-19 | Storage and retention | /storage/[organizationId] | Storage workspace | KAV-13 | Existing controlled operations. Focused redesign remains. |
| KUI-20 | Operations and audit | /operations and module histories | DashboardMetrics, module audit projections | KAV-13, KAV-14 | Existing health metrics. Cross-domain history and operations remain. |

Primary evidence lives in [the UI audit](../ui-audit/README.md), [test evidence](../TEST-EVIDENCE.md) and [requirement traceability](../REQUIREMENTS-TRACEABILITY.md).
