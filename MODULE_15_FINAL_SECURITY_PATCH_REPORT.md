# Module 15 — Final Security Patch Report

Branch `fix/m15-acceptance-conditions-gemini` · base `17b3cdb` (the acceptance-conditions commit) · new migration `20261219015004_m15_notices_guardian_rls.sql`
Synthetic data and disposable PostgreSQL only (PostgreSQL 17.12 on 127.0.0.1:54331, a database created and dropped per suite). Nothing was merged or deployed.
All earlier fixes are preserved: no earlier migration, policy, function or test was removed or weakened.

## 1. The change

`transport_notices_select` (migration 042) was the one guardian policy left on `private.is_guardian_of()`. Migration 015003 had moved the five
other legacy transport tables onto `private.transport_guardian_can_read()` (Module 4, category `transport`). `015004` recreates the notices policy on the same helper.
Unchanged: the staff branch, the expiry clause, the active-assignment and date clauses, and the route-notice versus school-wide-notice semantics.
The migration is idempotent (`drop policy if exists` then `create policy`), independent of the order in which Module 4 is applied, and is added to the harness's apply-twice check.
Without Module 4 the helper returns false, so the table fails closed for guardians.

### What I could and could not demonstrate (honest finding)

The audit finding is correct about the policy text, but **I could not demonstrate an exploitable leak on the pre-fix policy in this branch**.
The old policy's sub-query reads `student_transport_assignments`, and a policy sub-query is itself filtered by that table's row level security, which 015003 already
gates through Module 4. So the old notices policy was protected transitively in every state I tested. Evidence (test 16, real Module 4 files, guardian under `category_block[transport]`):

| Policies in force | Notices read by the guardian |
|---|---|
| Fixed notices + fixed assignments (this patch) | 0 |
| Pre-fix notices + fixed assignments | 0 (transitive protection) |
| Pre-fix notices + pre-015003 assignments (the state before the acceptance fix) | **≥ 1 (leak)** |
| **Fixed notices + pre-015003 assignments** | **0 — the patch no longer depends on another table's policy** |

So the patch is defence in depth: the decision is now explicit on the table that holds the data, and it stays correct if the assignments policy is ever changed.
The last two rows are negative controls: they show the suite can fail, and that the patch adds protection that the old text did not have on its own.

## 2. Direct PostgreSQL reads (authenticated role, row level security applied)

Real Module 4 branch files applied, then the Module 15 follow-up migrations re-applied after them. Suite `tests/db/module15-guardian-rls.pg.mjs`, **17/17 PASS**.
`transport_notices` was added to the shared table list, so every guardian state below is now asserted on direct reads of the notices table, the other five legacy tables, and the parent summary:

| Guardian state | Result (notices, other legacy tables, parent summary) |
|---|---|
| verified, active, transport granted | open (1 notice; summary 1 child, 1 event, 1 notice) |
| disputed | closed |
| revoked | closed |
| suspended | closed |
| custody `no_info_access` | closed (`restricted_by_order`) |
| custody `category_block[transport]` | closed (`restricted_by_order`) |
| custody `category_block[fees]` | open (correct: not a transport block) |
| custody `no_pickup` | open (a pickup-mode restriction in Module 4; documented residual from the acceptance report) |
| transport grant withdrawn | closed (`category_not_granted`) |
| inactive guardian record | closed |
| parent of a different child, parent with no guardian record | 0 rows |

New tests in that suite: **notice scoping** (route and school-wide notices reach a verified guardian; another route's notice and an expired notice never do; every closed state closes all of them; `category_block[fees]` does not hide them),
**negative controls** (section 1), and **tenant isolation and write protection** (another school's principal reads none; parent and principal can neither insert, update nor delete: SQLSTATE 42501).
The existing parity test still holds: for every state the direct-read decision equals Module 4's `authorize_guardian_access`.

## 3. Staff and legitimate notices

Test "staff are unaffected by guardian restrictions": principal and admin_staff still read all six tables while a `category_block[transport]` restriction is active (PASS).
A verified guardian reads the legitimate route notice and a school-wide notice; the parent summary returns the notice (PASS). Without Module 4 (`module15-guardian-rls-nom4`, **7/7 PASS**)
a linked parent reads no row of any legacy table including notices, the summary is empty, and staff are unaffected.

## 4. Module 4: exact branch files, and the comparison with earlier copies

Source: branch `feat/m04-parent-guardian-agent02`, `origin` and local both at **`f2810de4930554a58eeb57444b38a218555fd857`** (fetched before use). The four migrations were exported from the git objects (not from a working copy)
and their content equals the Module 4 worktree's once line endings are normalised. SHA-256 of the files the suites ran against:

```
4ec76c85ec40282b141e052c3916f3e53ffe6d9d8d6f5998c0f1528510e5d416  20261221000070_guardian_relationships_custody_access.sql
8aecb15abe37c8809bd8c069acb0f8aadcda3ebfc9529e19ed714da8e95be675  20261221000071_guardian_workflow_rpcs.sql
53254688cc4420db33584a99146156d5124702c4f47cd32d14474e1a5418cf73  20261221000072_guardian_consent_communication_resolution.sql
f9288675a6861d0ead6666c0303681493a304b51bce227b4f06c1d6f67c90be2  20261221000073_guardian_intelligence_feed.sql
```

**Comparison with the earlier copies: NOT POSSIBLE byte-for-byte.** The earlier runs used `M4_MIGRATIONS_DIR=/tmp/m4only`, a folder from another agent's environment that no longer exists
here, and its files are not in any repository. I therefore compared **contracts**, which is what Module 15 depends on, directly against the actual files:

| Contract Module 15 relies on | In the actual Module 4 files |
|---|---|
| `private.fam_access_reason(uuid, uuid, uuid, text, text)` returns `'allowed'` or a reason | present (070, line 472); reasons `no_link`, `guardian_inactive`, `link_disputed`, `link_not_verified`, `link_suspended`, `restricted_by_order`, `category_not_granted` |
| `category_block` applies only to the listed categories; `no_info_access` to all | confirmed in `fam_restricted` |
| `public.authorize_guardian_access` returns `contract = guardian-access.v1`, `allowed`, `reason` | confirmed by `module15-guardian-m4` |
| `public.check_fam_consent` returns `guardian-consent.v1`, `granted` | confirmed by `module15-guardian-m4` |
| `private.is_guardian_of` is redefined to check only the `basic` category | confirmed (070, line 524), which is why a `transport` block does not stop the old helper |
| tables and columns used by the fixtures (`fam_custody_orders`, `fam_custody_restrictions`, `fam_access_grants`, `student_guardians.verification_status / access_state`, `guardians.status`) | present |

Result against the actual files: `module15-guardian-rls` **17/17**, `module15-guardian-m4` **8/8**. Every state in section 2 gives the same decision as before. I found no contract difference that changes a result.
That is evidence the contracts agree, not proof the earlier copies were identical.

## 5. HTTP-level tests (`tests/unit/module15-transport-http.test.ts`, 15/15 PASS)

The real route handlers, auth wrapper, permission check, service and device authentication run; only the session, the database client and the plugin registry are faked.
Limit: these prove the HTTP contract. Whether a guardian may see a child's data is decided in PostgreSQL and is proven by the suites in section 2, not by these tests.

**`GET /api/v1/transport/parent/summary`** (6): asks the database about exactly the signed-in user and school; a query string or header cannot choose another actor; a school the user does not belong to is refused (400/403, no database call);
anonymous 401; a teacher, a suspended member, a suspended school and a disabled plugin are all refused before the database; a guardian refused by Module 4 receives an empty summary (200) rather than an error revealing why;
a database error `42501` becomes a plain 403 and an unknown error a plain 500 with no database text.

**`POST /api/device/transport-gps`** (9): a correctly signed ping returns 201 with tenant and vehicle taken from the vehicle row; a body naming another school, vehicle or trip is refused 400 (strict schema) and never stored;
a ping the database declines is 200; the uniform 401 for unsigned, bearer-only, tampered body, stale timestamp, another vehicle's key, a malformed vehicle id, a rotated key, a disabled device and an unknown vehicle (the ingestion function is never called);
a credential minted for another school fails; a missing or short server secret is 503, not open; an oversized body is 413 and bad JSON 422; database refusals map to 409, 422, 429 and 500 without database detail;
one noisy device is throttled after 40 pings a minute (429) while another vehicle still works.

## 6. Verification (every command was run; results as printed)

| Check | Result |
|---|---|
| `module15-guardian-rls.pg.mjs` (real Module 4 files) | **PASS 17/17** |
| `module15-guardian-m4.pg.mjs` (real Module 4 files) | **PASS 8/8** |
| `module15-guardian-rls-nom4.pg.mjs` (no Module 4) | **PASS 7/7** |
| `module15-remediation.pg.mjs` | **PASS 38/38** |
| `module15-concurrency.pg.mjs` | **PASS 5/5** |
| `module15-harness-mutation.mjs` | **PASS 6/6 mutants caught** |
| `tests/unit/module15-transport-http.test.ts` | **PASS 15/15** |
| `tsc --noEmit` | **PASS** (exit 0) |
| `eslint . --max-warnings 0` | **PASS** (exit 0, zero warnings) |
| Full `vitest run` (PostgreSQL and Module 4 environment set) | **1,585 passed, 2 failed of 1,587** |

The two failures, `desk-modules-services` (complaints SLA) and `financial-intelligence-3b` (refund prompt), are unrelated to Module 15. I reproduced both on the untouched baseline `9756769`.
Each real-PostgreSQL suite creates its own database, fails on any unexpected exception or wrong assertion count, and verifies the database was dropped.

To reproduce: `DATABASE_URL=postgres://<user>@127.0.0.1:<port>/postgres M4_MIGRATIONS_DIR=<folder with the four Module 4 files> node tests/db/module15-guardian-rls.pg.mjs` (likewise for the other suites).

## 7. Residual risks and limits

* Module 4 is not in this branch. The guardian suites need its files through `M4_MIGRATIONS_DIR`; without them they report NOT RUN (exit 2), never a false pass. Nothing here proves the production database has Module 4 applied.
* If a deployment runs Module 15 without Module 4, guardians see no transport data at all (fail closed by design). That is correct but means parents get nothing until Module 4 ships.
* `no_pickup` custody orders still leave transport data visible (a pickup-mode restriction in Module 4); unchanged from the acceptance report.
* The earlier Module 4 copies could not be recovered, so the comparison is by contract, not byte-for-byte (section 4).
* Hosted-Supabase behaviour was not exercised (no hosted access by rule); the local PostgreSQL bootstrap mirrors the Supabase roles and `auth.uid()`.

## 8. Files changed

`supabase/migrations/20261219015004_m15_notices_guardian_rls.sql` (new) · `tests/unit/module15-transport-http.test.ts` (new) · `tests/db/module15-guardian-rls.pg.mjs`, `module15-guardian-m4.pg.mjs`, `module15-guardian-fixture.mjs`, `module15-pg-harness.mjs` (extended) · this report.
