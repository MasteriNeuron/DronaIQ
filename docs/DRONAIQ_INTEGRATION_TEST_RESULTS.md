# DronaIQ — Integration Test Results

Branch `integration/dronaiq-platform-hardening-claude`. All results are from this machine on PGlite unless stated. Nothing was run against a hosted database or a real provider.

| Check | Result |
| --- | --- |
| `tsc --noEmit` | **PASS** (exit 0) |
| `next build` (temporary turbopack root, config restored) | **PASS** (exit 0) |
| Migration versions (`scripts/check-migration-versions.mjs`) | **PASS**: 110 distinct, 0 problems |
| Migration guard (`tests/security/migrations-guard.test.ts`) | **PASS**: 588 tests; 560 tenant-scoped tables (534 + 26 from M4), forced RLS, tenant keys |
| ESLint, files written in this pass | **PASS**, zero warnings |
| ESLint, whole repository | **FAIL** (1 error, 17 warnings), **all in files not written in this pass**: `app/portal/teacher/student-details/page.tsx` (error), Aira components and routes, `SitePreview.tsx`, two older test files. Present on `main` (`ba136a8e` etc.). Two unused imports in M4's contact-change routes (arrived with the M4 merge) were removed. "Zero warnings repository-wide" is **not achieved** and not caused here. |
| Full suite (`vitest run`) | 187 files passed, 6 failed, 25 skipped; **3957 tests passed, 7 failed, 198 skipped** |
| Real PostgreSQL concurrency suites (`*.pg.test.ts`) | **NOT RUN** in this pass (skipped by design without `LIB_PG_URL`/`FAM_PG_URL`); they are reported as skipped, not passed |
| Browser / frontend QA | **NOT RUN** (no frontend was changed) |

## The 7 failures

Five are the baseline carried from M38 (unchanged): `desk-modules-services` (SLA overdue), `hero-studio`, `site-nonce-navigation`, `site-phone-header` ×2. The sixth baseline item, `financial-intelligence-3b`, is date dependent and passed today.
Two are **inherited from M35's frontend**, merged in unchanged and not editable here: `tests/unit/admin-core.test.ts` (25 console pages, 13 expected, the new ones do not call `requireAdmin("<path>")`) and `tests/unit/site.test.ts`
(14 M35 files use inline `style=`). They are real defects of the M35 frontend, not of the tests. Not re-run on the M35 branch itself.

## New tests (all PASS)

| File | Tests | Covers |
| --- | --- | --- |
| `platform-document-gate.test.ts` | 11 | M25 honours M34 case and support documents, M38 restricted, M37 confidential; grant/revoke immediacy; shares cannot widen; refusal logged |
| `platform-facilities-helpdesk.test.ts` | 6 | M23 link/create, idempotency, statuses independent, cross-campus, duplicate, made-up id, no service configured |
| `platform-it-assets-helpdesk.test.ts` | 5 | M36 link/create, no device data in the ticket, authorisation, duplicate, DB guard |
| `platform-m35-m4-pickup.test.ts` | 5 | custody no-pickup (direct and via authorisation, audited), lifted restriction, disputed/suspended link, protective hold |
| `platform-sensitive-events.test.ts` | 4 | sensitive event families cannot feed M30 or M29 |
| `platform-document-link-guard.test.ts` | 3 | M33, M36, M37 document links |
| `platform-safeguarding-references.test.ts` | 2 | no function outside M34 reads `sg_*`/`sup_*` except reviewed contracts; M34 notices carry no narrative |
| `platform-permission-sweep.test.ts` | 7 | every read function of 16 module prefixes as 6 roles without a duty (see limits in the security review) |

## Existing tests changed (why)

Each changed because the behaviour it described is now stricter or because M4 is now installed; none was loosened.
`medical-m22` (escalation into safeguarding now refused 22023; principal gets P0404), `reception-m21` (`guardian_verified`), `hostel-m31` (a made-up desk ticket is now refused; a real one is linked), `library-m16-remediation` and `family-m19-portals`
(stand-ins set the real M4 function aside and restore it), `alumni-m33` and `it-assets-m36` (the linking user owns the document, since M25 now decides), `migrations-guard` (counts and the M4 table list), `tests/db/pgReal.ts` and `rpcAdapter.ts` (union of the M4 and later helpers).

## Business journeys

The ten requested journeys were **not all built end to end**. Covered across success, invalid input, unauthorised actor, duplicate and retry by the new tests: facility request to helpdesk ticket; IT fault to helpdesk ticket;
safeguarding document confidentiality; extended-day pickup against custody; sensitive events; document linking. Cross-campus is covered for facilities, IT, documents and pickup. Partial failure (for example the helpdesk having no service) is covered for M23 and M36.
Not driven as joint journeys: hostel to mess, student support to compliance evidence, alumni giving to finance, admissions to fees, report card to documents.

## Update after the P0 follow-up

Re-run after adding migration `20261231000320`: `tsc` PASS; version check PASS (111 distinct); documents, unit, security, M34 and M17-M28 suites 1430 passed, 2 failed (the two inherited M35 frontend guards). The 7-failure full-suite figure above was taken before this follow-up; the full suite was not re-run end to end afterwards.
