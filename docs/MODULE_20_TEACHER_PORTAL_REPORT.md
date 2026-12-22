# Module 20: Teacher Portal, implementation report

Two branches, both pushed, not merged, nothing deployed, no migration applied to any real database. All test data is synthetic.
- `feat/m20-teacher-portal-claude`: backend, database, API, tests (based on the Module 19 branch, `2496e388`).
- `feat/m20-teacher-portal-frontend-claude`: screens and navigation only, in a separate worktree, based on the backend branch (so it contains it).

Coordination with Gemini Neon: not possible from here. No other agent session was reachable and I have no channel to it. I kept the frontend in its own worktree and branch, and left no frontend file on the backend branch, so it can be reviewed or replaced independently. Nobody else's work was merged or overwritten.

## What existed and was reused
Teacher dashboard (`/api/v1/portal/teacher`, `app/portal/teacher/*`), attendance roll call (`/attendance/sessions/mark`, role rules inside the RPC), homework and grading (`/homework`), marks entry (`/exams/schedules/[id]/marks`), staff leave (`/leave/requests`), messaging, student-detail verification, student leave review (Module 19). None was rebuilt; the new screens call them.

## Gaps found and fixed
1. **No "my classes", roster, student record, own timetable or marks progress for teachers.** New database functions and `/api/v1/teacher/*` routes. A teacher's roster shows contact details only to the class teacher; the student record has no fee, medical or custody data.
2. **Subject was never checked.** Homework creation and marks entry only checked the section, so a Maths teacher could set Science homework or enter Science marks. Now an assignment for one subject covers that subject only; the class teacher or an all-subjects assignment covers every subject. Applied in `lib/modules/homework/service.ts` and `lib/modules/exams/service.ts` (small, additive edits to those two services).
3. **Campus (Module 28) was not applied to teachers.** Teacher student reads and marks entry now require the student's current campus to be one the teacher works at (`private.teacher_campus_ok`). `GET /api/v1/students/[id]` for a teacher now also goes through this rule (a refusal is now 403 instead of 404).
4. **Lesson plans did not exist.** New table `lesson_plans` (RLS forced, service-role writes), draft, edit with version check, submit, delete draft, review by the principal or office (campus scoped), return needs a reason, teacher notified, audited.

## The one rule
`private.teacher_*` functions in migration `20261222000090_teacher_portal_m20.sql`: an active teacher membership with a staff profile; assigned to the section (and subject) this session; student enrolled in that section and at an allowed campus. Every teacher function re-checks it; the server never trusts a class, student or staff id from the client. A refusal is a generic 403 that does not say which rule refused.

## Screens (frontend branch)
`/portal/teacher/{classes,attendance,timetable,homework,marks,lesson-plans,leave}`, `/portal/principal/lesson-plans`, plus the Module 19 `/portal/teacher/student-leave`. Class picker, search, roster with today's roll call and approved-leave flags, student record dialog, roll call with save, week timetable with cover given/received, homework list and form, marks entry with limits, lesson plan list/form/submit/review, own leave apply and cancel. Loading, empty and error states, no inline styles, keyboard and screen-reader labels on controls.

## Permissions
No new permission was added (the catalog tests pin them). Reads use `portal:read`, `sis:read`, `timetable:read`, `exams:marks_read`; lesson plans use `homework:manage` (teachers) and `academics:manage` (office); the database enforces the teacher role itself.

## Test results (actual)
| Check | Result |
|---|---|
| `tests/db/teacher-m20-portal.test.ts` (PGlite, 22) | PASS |
| `tests/db/teacher-m20-concurrency.pg.test.ts` (real PG17, 4, runs all 82 migrations) | PASS |
| `tests/teacher-m20-services.test.ts` (homework and marks subject and campus rule, error mapping, 12) | PASS |
| `tests/teacher-ui.test.ts` (logic, route contract, menus, render, 35) | PASS |
| `tests/security` | PASS (326) |
| Full vitest on the frontend branch (with real PG) | 2768 pass, 6 FAIL: all baseline, same as before M20 |
| `tsc --noEmit` | PASS (both branches) |
| ESLint | PASS on all M20 files; 1 existing error in untouched `app/portal/teacher/student-details/page.tsx` (`<a>` link), also on the base |
| `scripts/check-migration-versions.mjs` | PASS (82) |
| `next build` (scratch config edits, reverted) | PASS |
| Browser click-through of the screens | NOT RUN: needs a Supabase Auth stack and signed-in session |

## Remaining external dependencies
Browser testing with a real session; Module 4/28 merge order (migration guard counts: 267 scoped tables here); teacher assignments must exist in production data for classes to appear; delivery of the lesson-plan notification is the in-app notification only. Module 27 identity is used as is (session user to staff profile); no change was needed. Module 18 and 25 are untouched: notices and documents stay on their existing pages.
