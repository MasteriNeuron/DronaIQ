# Module 9, Slice 5 handover: Question Bank, Examination Papers and Blueprint Engine

Backend and database only. Local commit only: nothing was pushed, merged or deployed, and no hosted Supabase or production credential was touched.

## 1. Base and final commit SHAs
- Base (HEAD at start of Slice 5): `f7487866c873c39de4093fe3eb83d64c8d117da2` (Slice 4).
- Final: the commit that adds this file. Read it with `git log -1` on `feat/m09-examinations-agent02`. The SHA cannot appear inside the commit that contains it.

## 2. Branch and worktree
- Branch `feat/m09-examinations-agent02`
- Worktree `c:\Users\Hello\Downloads\dronaiq-m09-agent02`
- Untracked files that belong to other work (`.ref-snapshots/`, PNGs, `magagine/`, etc.) live in the main checkout, not this worktree, and were not touched.

## 3. Initial audit findings
- A search of migrations, `lib`, `app` and `tests` for question bank, paper, blueprint and question-version names found nothing but two permission names (`exams:question_bank_*`, `exams:paper_approve`) in `rbac.ts` and the plugin manifest. No tables, routes, services or tests existed, so nothing was duplicated or replaced.
- Module 5 already owns `curriculum_chapters`, `curriculum_topics` and `competencies` (learning outcomes, with `bloom_level`). They are referenced by foreign key and are read-only to Module 9. **Module 5 has no sub-topic table**: sub-topic is a free-text label on the question until Module 5 publishes one.
- `exam_schedules` and `exam_components` (Slice 2) supply the paper's subject, class, theory marks and sitting duration.
- Modules 1, 10 and 25 and the `exam-results-handoff.v1` contract were not modified.

## 4. Implementation summary
- Versioned, tenant-scoped question bank: 8 question types, structured content, LaTeX stored as data, explanations and answers held apart, outcomes, Bloom level, difficulty, language, source and attribution, tags, search.
- Governance: draft, in_review, approved, rejected, retired. Author, reviewer and approver must be three different people. Content is immutable after submission. Approving a new version retires the previous one and keeps it.
- Blueprints: versioned and reviewed, with static validation and a coverage check against the bank.
- Papers: deterministic generation from a recorded snapshot, multiple disjoint sets, internal choice, distribution constraints, reproducibility check, approval, publication, revision history, private artifact reference.

## 5. Migration inventory
| File | Content |
|---|---|
| `supabase/migrations/20261219000052_exams_question_bank_blueprints_papers.sql` | 10 tables, validators, triggers, RLS and the public RPCs. Additive; no earlier migration was edited. |

Scoped-table count in `tests/security/migrations-guard.test.ts`: 214 to 224. **The integration owner must reconcile this count and the migration IDs with the Module 25 branch**, which also edits that file, `rbac.ts` and `registry.ts`.

## 6. Tables and RLS evidence
`exam_questions`, `exam_question_versions`, `exam_question_answer_keys`, `exam_question_outcomes`, `exam_blueprints`, `exam_blueprint_versions`, `exam_papers`, `exam_paper_revisions`, `exam_paper_sets`, `exam_paper_items`.
- All have `tenant_id`, tenant-composite foreign keys, tenant-leading indexes, RLS enabled and forced, and SELECT-only grants to `authenticated`. Writes go through service-role RPCs.
- No policy exists for students or guardians on any of the ten tables. Tested: a student role reads zero rows from each.
- Answer keys: principal and super_admin, plus the authoring teacher or admin_staff. Another teacher and a non-author admin_staff read zero. Tested.
- Questions and versions: staff roles; teachers see only their own versions. Papers: principal-level or the generating user.
- DB constraints and triggers: no deletes (cascade-only), content frozen after draft, valid status transitions only, reviewer and approver distinct from the author at CHECK level, one open and one approved version per question, one open and one published revision per paper, one question once per set, `artifact_ref` never an http(s) URL and set once, a locked examination blocks approval and publication.

## 7. API routes and RBAC permissions
Under `app/api/v1/exams/` (`tenantRoute`, module `core.exams`): `questions` (POST create, GET search), `questions/[id]/versions`, `questions/[id]/retire`, `question-versions/[versionId]` (GET, `?key=1` for the key), `.../submit`, `.../review`, `.../decision`, `blueprints`, `blueprints/[id]/versions`, `blueprint-versions/[versionId]/{validate,submit,decision}`, `papers` (generate), `paper-revisions/[revisionId]` (GET `?set=A&key=1`), `.../{verify,approve,publish,withdraw,artifact}`.

New permissions: `exams:question_review` (management, teachers), `exams:question_approve` (principal), `exams:answer_key_read` (principal), `exams:blueprint_manage` (management), `exams:paper_generate` (management). Existing `exams:paper_approve` approves blueprints and papers; `exams:question_bank_read/manage` read and author. The service is a first gate; the database re-checks identity rules (author, reviewer, approver, key access).

## 8. Question and answer-key security model
- The answer lives in `exam_question_answer_keys`, never in the question, the version, a paper table or the paper snapshot (tested by schema inspection and by scanning the snapshot).
- Ordinary reads omit it. `get_exam_question_version` and `read_exam_paper` return it only with an explicit key flag, which the service sets only from `exams:answer_key_read`; the database also refuses the flag unless authorised (or the author for their own question). Every key read, and every paper read, writes a `dpdp_audit_logs` row without content.
- Question text is rejected if it contains script/iframe/object-style tags, event handlers, `javascript:`, `data:text/html` or control characters. Math is `{id, format:"latex", source}` data referenced by `{{id}}`. Tags are plain text only.
- The published event carries ids and counts only, never question or answer content. Logs record action and ids only.
- Paper artifacts: opaque private storage key, URLs refused. **Module 25 storage integration is not built** (see section 14).

## 9. Blueprint and paper-generation algorithms
**Blueprint** (`config` jsonb): total marks, duration, sections with `marks`, optional `attempt`, slots `{question_type, count, marks_each, alternatives, difficulty[], bloom[], topic_ids[], outcome_ids[]}`, negative-marking mode (none, per question, fixed fraction), partial-credit policy, distribution (difficulty and Bloom percentage bands, topic mark bands). Static checks: marks reconcile per section and in total, unique section codes, `attempt` needs uniform marks, negative marking only for objective types, objective questions above 5 marks and internal choice on true/false are refused, topics and outcomes must belong to the blueprint's subject and class, duration 1 to 480. Every problem is returned with a code and message.

**Generation** (`generate_exam_paper`): the paper row is locked; an approved blueprint is required; subject and class must match the schedule; blueprint total must equal the theory component's marks; duration must fit the schedule and every non-cancelled session. A snapshot is built (eligible approved question versions per slot plus their fingerprint, difficulty, Bloom, topic, marks, content hash). Coverage is checked per slot and per (type, marks) group across sets; any shortfall returns `rejected / insufficient_coverage` with slot, needed, available and shortfall, and writes nothing. Selection (`exam_select_paper`) is a pure function of (snapshot, seed, attempt): candidates are ordered by `sha256(seed#attempt:set:slot:version)`, skipping questions and fingerprints already used in the set (and in other sets unless overlap is allowed). Distribution bands are then checked; a failed attempt tries the next, up to 10, else `rejected / distribution`. An unsupplied seed is generated once and stored. Idempotency key replays return the same revision and refuse changed inputs.

**Verification** (`verify_exam_paper_revision`) re-runs the selection from the stored snapshot and compares to the stored items; it also checks the snapshot hash and that each item's content hash still equals the immutable version. Approval and publication both require it to pass.

## 10. Test results (executed)
`tests/db/exams-m9-question-bank.test.ts`: **46 tests, all passing** on PGlite. Covered: malformed and unsafe content, every type's shape, curriculum binding, duplicate prevention, author/reviewer/approver separation (service and DB level), version immutability and retirement, unauthorised key access, RLS per role, cross-tenant denial, blueprint validation and marks reconciliation, insufficient coverage with actionable output, subject/marks/duration mismatches, multiple disjoint sets, internal choice, idempotency, reproducibility (same seed same paper, different seed different paper, generated seed reproducible), difficulty-distribution rejection, negative-marking snapshot, approval and publication, content-free event and audit, published-paper immutability against direct writes, superseding with a reason, locked-term refusal, private artifact references, SECURITY DEFINER `search_path` and grant hygiene.

## 11. Multi-connection concurrency evidence
**None.** There is no local Postgres, psql or container here, and PGlite is a single connection. Serialisation is designed in (paper-row `FOR UPDATE`, partial unique indexes for one open and one published revision, an advisory lock for question codes) and is exercised only sequentially. `tests/db/exams-m9-concurrency.pg.test.ts` holds five `it.todo` scenarios and one guard that runs only if `M9_PG_URL` names a local database. It is prepared, not executed, and counts as no evidence.

## 12. Full-suite regression
`npx vitest run`: 85 files passed, 1 failed, 1 skipped; 1696 tests passed, 1 failed, 5 todo. The single failure is `tests/desk-modules-services.test.ts > complaints service > overdue: lists open tickets past their SLA…`, which also fails on untouched `main` (`9756769`) and was not modified. `npx tsc --noEmit` is clean. `npx eslint lib app tests` reports no errors. PGlite results do not establish Supabase compatibility.

## 13. Slice 4 issues still open (not resolved here)
- Multi-connection concurrency for registration and roll numbers.
- Demoted-candidate sitting cleanup and invalidation semantics.
- Guardian authorization-path testing.
- Module 25 artifact integration.
- Event consumers.
- Module 28 campus dependency.
- Integration-owner review of the migration inventory and scoped-table count.

## 14. External integration dependencies
- Module 5: a sub-topic contract (currently a free-text label); learning outcomes are read from `competencies`.
- Module 25: private storage of paper PDFs. Only an opaque `artifact_ref` is held; no upload or signed-URL code exists.
- Module 10: untouched. `examination.paper.published` is declared but has no consumer.
- Supabase Auth and Storage behaviour remains UNVERIFIED.
- Not built: item-level marking, rubrics, OMR, proctoring, board exports (no mock claims are made).

## 15. Changed files by commit
Slice 5 commit (this one): `supabase/migrations/20261219000052_exams_question_bank_blueprints_papers.sql`; `lib/modules/exams/questionBank.ts`; 19 route files under `app/api/v1/exams/` (`questions`, `question-versions`, `blueprints`, `blueprint-versions`, `papers`, `paper-revisions`); `lib/auth/rbac.ts`; `lib/plugins/registry.ts`; `tests/security/migrations-guard.test.ts`; `tests/db/exams-m9-question-bank.test.ts`; `tests/db/exams-m9-concurrency.pg.test.ts`; `MODULE_9_SLICE_5_HANDOVER.md`.

## 16. Next recommended slice
Exam attendance, incidents and malpractice records, then item-level marks entry and rubrics tied to `exam_paper_items`. Before that, run a genuine multi-connection test against a local Postgres to close the Slice 4 and Slice 5 concurrency gaps.

Known limits of this slice: no UI; question reuse across classes is not modelled; coverage groups only by (type, marks); distribution is checked on whole sets, not repaired by search beyond reseeding; the generator tops out at six sets.
