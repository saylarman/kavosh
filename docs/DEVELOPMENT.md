# Development

Start with the [native setup](NATIVE-WINDOWS-SETUP.md). The root npm lockfile covers the application and shared package workspaces. Build all services with `npm run build` and run the local suites with `npm run test:all`. API-only work can start with `npm run dev:api`. Provider credentials and service configuration belong in the ignored environment file. Keep synthetic test and development databases separate. Container deployment is described separately in ADR 004.
For a quick, disposable database check use `npm run test:isolated` and `npm run test:e2e:isolated`. These use PGlite. Run the authenticated native acceptance with `pwsh -File scripts/windows/test-e2e.ps1 -Authenticated` after provisioning a dedicated test database.

The isolated browser runner provisions a disposable local file store when no storage root is specified and removes its own directory after the run. Set `PLAYWRIGHT_BROWSER_CHANNEL=msedge` when using the installed Windows Edge browser.

Revision 20 authorizes verified checkpoint pushes to [Kavosh on GitHub](https://github.com/saylarman/kavosh.git). Follow the repository instructions for history review, sensitive-data checks, fast-forward updates and remote ref verification. Keep development moving locally if synchronization is blocked.

The Windows checkpoint helper `pwsh -NoProfile -File scripts/windows/scan-git-checkpoint.ps1` checks staged changes and commits absent from fetched origin refs. It reports counts and can complement manual review of credentials, private data and configuration.
