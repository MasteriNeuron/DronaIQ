# Module 9, Slice 5 final handover

Branch `feat/m09-examinations-agent02`. Slice 5 commit `0cce4afc3f86a833c16d214c2baf221aa8ec1230`. Base `f7487866c873c39de4093fe3eb83d64c8d117da2`.
The detailed design handover is `MODULE_9_SLICE_5_HANDOVER.md` in the repo root. This file reports evidence only. Nothing below was re-run for this report; results come from the runs made while building the slice.

## 1. Features implemented
- **Question bank**: tenant-scoped, linked to Module 5 subject, class, topic and learning outcomes (read-only references); source and attribution, tags, language, difficulty, Bloom level, metadata search.
- **Question types**: mcq, msq, true_false, numerical, short_answer, long_answer, fill_blank, match_following. Per-type shape validation; marks and negative marks; maths stored as LaTeX data; unsafe markup rejected.
- **Versioning and governance**: draft, in_review, approved, rejected, retired. Content frozen after submission; new version for any change; approving retires the earlier version and keeps it. Author, reviewer and approver must be three different people. Duplicates refused at submission.
- **Blueprint engine**: versioned, approved by someone other than the author. Section and total marks reconciliation, optional and internal-choice questions, negative-marking and partial-credit policy, distribution bands, unsuitable-combination rules, coverage check against the bank.
- **Paper generation**: deterministic from a recorded seed and snapshot; multiple disjoint sets; no duplicate questions; verification by re-derivation; approval, publication, withdrawal, superseding with a reason; private artifact reference; content-free event `examination.paper.published`.

## 2. Migration and tables
`supabase/migrations/20261219000052_exams_question_bank_blueprints_papers.sql` (20 public RPCs). Tables: `exam_questions`, `exam_question_versions`, `exam_question_answer_keys`, `exam_question_outcomes`, `exam_blueprints`, `exam_blueprint_versions`, `exam_papers`, `exam_paper_revisions`, `exam_paper_sets`, `exam_paper_items`. Scoped-table count 214 to 224.

## 3. API routes and permissions
19 route files under `app/api/v1/exams/`: `questions`, `questions/[id]/versions`, `questions/[id]/retire`, `question-versions/[versionId]` (+ `submit`, `review`, `decision`), `blueprints`, `blueprints/[id]/versions`, `blueprint-versions/[versionId]/{validate,submit,decision}`, `papers`, `paper-revisions/[revisionId]` (+ `verify`, `approve`, `publish`, `withdraw`, `artifact`).
New permissions: `exams:question_review`, `exams:question_approve`, `exams:answer_key_read`, `exams:blueprint_manage`, `exams:paper_generate`. Reused: `exams:question_bank_read`, `exams:question_bank_manage`, `exams:paper_approve`.

## 4. Security, RLS and tenant isolation
RLS enabled and forced on all ten tables; authenticated has SELECT only; writes via service-role RPCs. No student or guardian policy exists. Answer keys are in their own table, readable by principal-level roles and the authoring user only, never copied into paper tables or snapshots, and every key and paper read is audited. Database triggers block deletes, post-submission edits, invalid transitions and any write to published paper content.
Executed evidence (PGlite): students read 0 rows from every table; another teacher and a non-author admin_staff read 0 answer keys; tenant B cannot read, submit, retire or reference tenant A questions; direct authenticated writes return 42501; all added SECURITY DEFINER functions pin an empty `search_path` and are not executable by anon or authenticated.

## 5. Test results (executed)
| Check | Result |
|---|---|
| `tests/db/exams-m9-question-bank.test.ts` | 46 passed, 0 failed |
| `tests/security/migrations-guard.test.ts` | passed (224 scoped tables) |
| Those two files together | 293 passed |
| Full suite `npx vitest run` | 85 files passed, 1 failed, 1 skipped; 1696 tests passed, 1 failed, 1 skipped, 5 todo |
There are no separate unit tests for `questionBank.ts`; its permission gates are exercised inside the database suite (student, parent, accountant, teacher and admin_staff denials).

## 6. TypeScript and ESLint
`npx tsc --noEmit`: no errors. `npx eslint lib app tests`: 0 errors; 2 warnings in the new test file were fixed afterwards and that file re-linted clean. The final repo-wide eslint run was not repeated after that fix.

## 7. Failures, skipped, unverified
- **Failed (pre-existing, not caused by Slice 5)**: `tests/desk-modules-services.test.ts` "complaints service > overdue: lists open tickets past their SLA with an escalation level". It fails identically on untouched `main` (`9756769`); not modified.
- **Skipped / todo**: `tests/db/exams-m9-concurrency.pg.test.ts` has one guard that runs only if `M9_PG_URL` is set (not set) and 5 `it.todo` scenarios. None executed.
- **Unverified**: Supabase Auth and Storage behaviour; real Supabase RLS and function-grant behaviour (PGlite is not Supabase); Module 25 storage of paper artifacts (only an opaque reference exists); any event consumer.

## 8. Concurrency evidence
**None executed.** No local Postgres, psql or container exists here and PGlite is one connection. Locking (paper row `FOR UPDATE`, one-open and one-published partial unique indexes, advisory lock for question codes) is designed in and tested only sequentially. The five prepared scenarios are listed in the skipped test file. Slice 4 concurrency for registration and roll numbers is also still unverified.

## 9. Changed files and commit
Commit `0cce4afc3f86a833c16d214c2baf221aa8ec1230` (27 files, +2315 / -4): the migration; `lib/modules/exams/questionBank.ts`; `lib/auth/rbac.ts`; `lib/plugins/registry.ts`; `tests/security/migrations-guard.test.ts`; `tests/db/exams-m9-question-bank.test.ts`; `tests/db/exams-m9-concurrency.pg.test.ts`; `MODULE_9_SLICE_5_HANDOVER.md`; and 19 routes: `app/api/v1/exams/{questions/route.ts, questions/[id]/retire, questions/[id]/versions, question-versions/[versionId]/route.ts, .../submit, .../review, .../decision, blueprints/route.ts, blueprints/[id]/versions, blueprint-versions/[versionId]/validate, .../submit, .../decision, papers/route.ts, paper-revisions/[revisionId]/route.ts, .../verify, .../approve, .../publish, .../withdraw, .../artifact}`.
This report is a later, docs-only commit.
Repository state checked: no tracked or staged changes before this file was added; no remote-tracking ref exists for the branch (never pushed); nothing merged. Untracked files in the worktree are not mine and were not touched.

## 10. Remaining Module 9 gaps and next slice
Open: exam attendance, incidents and malpractice; item-level marking and rubrics; re-evaluation, retotalling, supplementary exams; OMR and external adapters (none exist, none claimed); board exports; event consumers; performance measurement; independent review; real multi-connection concurrency tests; the seven Slice 4 follow-ups (concurrency, demoted-candidate sitting cleanup, guardian path test, Module 25 artifacts, consumers, Module 28 campus, migration-inventory and count review); reconciliation of `rbac.ts`, `registry.ts`, the guard-test count and migration IDs with the Module 25 branch; a Module 5 sub-topic contract.
Recommended next slice, after integration-owner approval: a genuine parallel-connection test run against a local Postgres, then attendance and incidents, then item-level marks and rubrics tied to `exam_paper_items`.
