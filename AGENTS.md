# Kavosh repository instructions

Before working in this repository, read all of the following files in full.

- KAVOSH-MASTER-REQUIREMENTS.md
- docs/REQUIREMENTS-TRACEABILITY.md
- docs/IMPLEMENTATION-STATUS.md
- docs/ARCHITECTURE.md
- docs/PROVIDER-CAPABILITIES.md
- docs/ACCEPTANCE.md

Treat requirement IDs as permanent. Record product owner-approved changes and keep unresolved items visible. Update traceability and implementation status at each phase boundary. Link claims to reproducible evidence, distinguishing implementation, verification, and live integration. Keep credentials outside Git. Follow the master prompt's authorization requirements for live provider testing and production deployment.

Use native Windows and PowerShell for local development and acceptance. Read docs/adr/004-native-windows.md. Keep container deployment optional and separate. Preserve every original ID and apply the Revision 02 clauses appended to the master requirements.
Read docs/NEXT-EXECUTION-STATE.md before editing. Update it after each meaningful checkpoint with verified evidence and the next dependency-ready work.

Apply Revision 18 and later approved priorities after checking essential authorization. Prioritize authorized Telegram and Instagram monitoring, collection, source history, matching, automated intelligence, ranking and archives. Continue dependency-ready supporting work in parallel while preserving the previous directives and all requirement IDs.

Revision 20 authorizes automatic commits and pushes to https://github.com/saylarman/kavosh.git. Before each checkpoint, review staged changes and all unpublished history for secrets and private data, run relevant tests and update requirement evidence, implementation status and execution state. Commit eligible changes, fetch the verified remote, confirm that the push preserves its history, push to the intended branch and compare local and remote refs. Never force-push. Keep credentials, private content and storage artifacts out of Git. Use existing credential management. Record network, approval or authentication failures and exact unpublished state, preserve verified local commits and continue independent development. Continue immediately after successful synchronization. Production deployment requires separate authorization.

On Windows, `pwsh -NoProfile -File scripts/windows/scan-git-checkpoint.ps1` can supplement manual review by counting credential-pattern matches and sensitive paths without printing matching content.

Read docs/EXECUTION-QUEUE.md before editing. Update the active work item with verified evidence and blockers, then continue with the next dependency-ready item.
