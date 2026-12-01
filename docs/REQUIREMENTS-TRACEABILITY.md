# Requirements traceability

An em dash means evidence is pending. Implementation, verification, and integration are recorded independently.

| ID | Phase | Schema | Service | API | UI | Authorization | Jobs / events | Tests | Evidence | Implementation | Verification | Integration | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| KAV-00-001 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-002 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-003 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-004 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-005 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-006 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-007 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-008 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-009 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-010 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-011 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-012 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-013 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-014 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-015 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-016 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-00-017 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-001 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-002 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-003 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-004 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-005 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-006 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-007 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-008 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-01-009 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-02-001 | 00 | — | — | — | — | — | — | — | docs/IMPLEMENTATION-STATUS.md; 0da1fde | Implemented | Verified inventory | N/A | VERIFIED |
| KAV-02-002 | 00 | — | — | — | — | Design matrix | — | — | docs/ARCHITECTURE.md; docs/PROVIDER-CAPABILITIES.md; docs/ACCEPTANCE.md | Partial | Pending | Pending | PARTIAL |
| KAV-02-003 | 00 | compose.yaml | Toolchain and CI | Health smoke test | Entry smoke test | — | — | tests/ | package.json; .github/workflows/verify.yml | Partial | Build, browser and API smoke tests passed | Native Compose pending | PARTIAL |
| KAV-02-004 | 00 | — | — | — | — | — | — | — | docs/ARCHITECTURE.md | Implemented | Documented | N/A | IMPLEMENTED |
| KAV-02-005 | 00 | — | — | — | — | — | — | — | 0da1fde predates application sources | Implemented | Verified commit order | N/A | VERIFIED |
| KAV-03-001 | 01 | prisma/schema.prisma; identity migration | Database adapter | — | — | Tenant-scoped membership constraints | — | Pending | prisma/ | Partial | SQL applied in PGlite | Pending | PARTIAL |
| KAV-03-002 | 01 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-03-003 | 01 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-03-004 | 01 | Organization and team membership | Membership scope projection | GET /api/v1/sessions/scopes | /management; /review | Scope results are restricted to session user | — | Browser smoke; HTTP integration | apps/web/app/workspace.tsx | Partial | Navigation and scoped API tested independently | Native end-to-end pending | PARTIAL |
| KAV-03-005 | 01 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-03-006 | 01 | Identity tenant foreign keys | Membership projection | GET /api/v1/sessions/scopes | — | Queries by authenticated user and tenant-scoped relations | — | tests/integration/sessions.test.mjs | apps/api/src/identity/sessions.ts | Partial | Verified for session scope in PGlite | Native PostgreSQL pending | PARTIAL |
| KAV-03-007 | 01 | Identity migration | Credential hashing and session lifecycle | /api/v1/sessions | /sessions | Owner scope and disabled-user enforcement | Session audit events | tests/unit/credentials.test.mjs; tests/integration/sessions.test.mjs | apps/api/src/identity/ | Partial | Credential and session integration tests passed in PGlite | Pending | PARTIAL |
| KAV-03-008 | 01 | Session | Session lifecycle | /api/v1/sessions | /sessions | Secure HttpOnly cookie and exact-origin checks | Session audit events | tests/integration/sessions.test.mjs | apps/api/src/identity/sessions.ts | Implemented | Cookie flags, origin and revocation tested in PGlite | Native browser login pending | IMPLEMENTED |
| KAV-03-009 | 01 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-03-010 | 01 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-03-011 | 01 | Identity migration | Session lifecycle | /api/v1/sessions | — | Owner and membership scope | — | tests/integration/sessions.test.mjs | Owner, cross-tenant scope and revocation tests authored | Partial | Owner, cross-tenant scope and revocation passed in PGlite; privilege escalation tests pending | Pending | PARTIAL |
| KAV-04-001 | 02 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-04-002 | 02 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-04-003 | 02 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-04-004 | 02 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-04-005 | 02 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-04-006 | 02 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-04-007 | 02 | — | — | — | — | — | — | — | docs/PROVIDER-CAPABILITIES.md with first-party sources | Partial | Documentation reviewed | N/A | PARTIAL |
| KAV-04-008 | 02 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-04-009 | 02 | — | — | — | — | Authorized sandbox accounts required | — | Live acceptance pending | docs/PROVIDER-CAPABILITIES.md | Pending | Pending | Blocked: authorized accounts and credentials | BLOCKED |
| KAV-05-001 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-05-002 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-05-003 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-05-004 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-05-005 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-05-006 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-05-007 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-05-008 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-05-009 | 03 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-001 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-002 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-003 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-004 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-005 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-006 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-007 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-008 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-009 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-010 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-011 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-012 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-013 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-014 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-015 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-06-016 | 04 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-07-001 | 05 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-07-002 | 05 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-07-003 | 05 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-07-004 | 05 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-07-005 | 05 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-07-006 | 05 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-07-007 | 05 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-08-001 | 06 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-08-002 | 06 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-08-003 | 06 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-08-004 | 06 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-08-005 | 06 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-08-006 | 06 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-08-007 | 06 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-09-001 | 07 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-09-002 | 07 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-09-003 | 07 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-09-004 | 07 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-09-005 | 07 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-09-006 | 07 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-001 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-002 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-003 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-004 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-005 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-006 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-007 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-008 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-009 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-010 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-10-011 | 08 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-11-001 | 09 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-11-002 | 09 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-11-003 | 09 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-11-004 | 09 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-11-005 | 09 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-11-006 | 09 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-11-007 | 09 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-11-008 | 09 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-001 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-002 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-003 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-004 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-005 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-006 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-007 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-008 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-12-009 | 10 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-13-001 | 11 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-13-002 | 11 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-13-003 | 11 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-13-004 | 11 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-13-005 | 11 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-13-006 | 11 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-13-007 | 11 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-13-008 | 11 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-14-001 | 12 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-14-002 | 12 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-14-003 | 12 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-14-004 | 12 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-14-005 | 12 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-14-006 | 12 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-14-007 | 12 | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-15-001 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-15-002 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-15-003 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-15-004 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-15-005 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-15-006 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-15-007 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-001 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-002 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-003 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-004 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-005 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-006 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-007 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-008 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-009 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-010 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
| KAV-16-011 | All | — | — | — | — | — | — | — | — | Pending | Pending | Pending | NOT_STARTED |
