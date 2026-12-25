# HANDOFF: current state of DronaIQ

Update this file at the end of every session that changes anything: what is live, what is open, what only the owner
can do. Keep history short (the last few changes); detail belongs in the PR. This file replaces one-off handover notes
such as `claude2.md`.

_Last updated: 17 Dec 2026 (night)._

## PR #47 re-audit follow-up (18 Dec 2026)
- Real CI on `e0592cd` failed 4 tests that still expected the old HQ gate; assertions updated. An HQ role that is present but unknown is now refused (`hqCan`, `hqRoleOf` return "unrecognised"); only an absent role takes the legacy platform-admin default. Still open: rehearse 061 and 062 on a production-schema copy; RLS honours extra roles school-wide by base role.

## Branch `feat/authz-v2`: identity, authorization and governance (steps 2-6), NOT merged, migrations 061 and 062 NOT applied

Plan and audit: `docs/architecture/authz-v2.md`. One decision engine for every surface; nothing a user had before changes.

- **Engine** `lib/authz/engine.ts` (pure): tenant isolation → status → role sources (main role, extra roles, temporary
  grants, group roles, HQ support sessions) → scope/ABAC reach (school, campus, department, class/section, subject,
  student, own) → decision with a reason. `decideApproval` adds separation of duties. `dataScope` filters lists.
  Loader `lib/authz/load.ts` (server; tolerates the 061 tables being absent = fewer rights, never more).
- **Wired in**: `requireTenantPermission` (API), `requireAdmin` and `runAdminAction` (console). Fast path unchanged: the
  main role decides exactly as before (an exhaustive test compares every role × designation × permission with `canAs`);
  extra roles and grants are loaded only when it says no.
- **Migration 061** (`supabase/pending/20261217000061_authz_governance.sql`): campuses, departments, school groups and
  their schools and people, `membership_roles` (many roles, one account), `access_grants` (≤ 90 days, revocable),
  `approval_requests` + `approval_decide` (effect applied in the same transaction), `student_transfers`,
  `guardian_verifications`, `platform_admins.role` (existing super admin → owner), `platform_support_sessions`
  (≤ 8 h; write needs a second HQ person), self-approval triggers on leave, payroll and substitutions (these were
  possible before: a principal could approve their own leave), RLS helpers honour extra roles, audit triggers, and
  `authz_expire_sweep` (run by `/api/cron/daily`). Tested on real Postgres over today's schema: `tests/db/authz-governance.test.ts` (22).
- **Workflows** `lib/modules/workflows`: guardian verification, transfer, promotion request, substitute teacher,
  temporary access; leave and payroll keep their tables (guarded by triggers). API: `/api/v1/approvals`,
  `/api/v1/approvals/[id]/decision`, `/api/v1/access-grants/[id]/revoke`, `/api/v1/authz/me`.
- **Portal families** `lib/portals/families.ts`: `/portal/workspace` (every portal a person's roles open, plus requests
  and approvals) and `/portal/dept/[dept]` for examinations, admissions, finance, HR, library, transport, reception and
  medical, resolved per person. Group (trust) portal `/portal/group/[slug]`, read-only with live counts.
- **Console** Roles and access: additional roles, temporary access, campuses and departments, pinning a role to a
  campus or department. **HQ**: `/hq/team` (only the owner changes HQ roles), `/hq/groups`; HQ support replies now need
  `hq:support.reply`.
- Tests: `tests/authz-engine.test.ts` (21), `tests/authz-workflows.test.ts` (21), `tests/authz-load.test.ts` (9),
  `tests/hq-gates.test.ts` (7), `tests/db/authz-governance.test.ts` (22), `tests/db/authz-attacks.test.ts` (19, the audit's adversarial tests).

**Security remediation after the independent audit (PR #47, 17 Dec 2026).** Read this before enabling anything new:
- **Migration 062** (`supabase/pending/20261217000062_authz_hardening.sql`) is applied right after 061. Rollback for both:
  `supabase/rollback/20261217000061_062_authz_rollback.sql` (kept out of `pending`, so nothing runs it by accident; data in the new tables is lost).
- **HQ**: every HQ page, action and API route names a specific `hq:` permission (`requireHqPermission`, `requireHqPermissionApi`).
  Only `app/hq/layout.tsx` and `app/hq/team/page.tsx` use the plain platform-admin gate. `tests/hq-gates.test.ts` walks `app/hq`
  and `app/api/v1/hq` and fails if a new route has no named permission. A row without a role is `platform_admin`, which
  cannot suspend schools or manage billing; the existing production admin is the owner, so nobody loses anything.
- **Scoped access is switched off.** Temporary access can only be school-wide, and a role cannot be pinned to a campus or
  department, because the school's pages do not apply scopes yet (a scope would read as school-wide). Refused in the service,
  ignored by the loader, forbidden by the database (`access_grants_school_only`, `membership_scopes_no_role_pin`), and the
  Roles page says so. Turn it back on only together with resource-level checks in the handlers.
- **Fail closed.** A failed read of `membership_scopes` throws (`AuthzLoadError`), and every caller turns a throw into a refusal.
  Failed reads of things that only give rights (extra roles, grants, sections, children) count as empty.
- **Never lent out:** `access:grant`, `roles:assign_extra`, `org:manage`, `approvals:decide`, `console:roles.manage`
  (`NON_DELEGABLE_PERMISSIONS`; the same list in the database, held equal by a test).
- **`approval_decide` checks the decider's authority in the database**: promotions, transfers and temporary access need
  the principal or super admin; routine kinds also admin staff and accountants. Teachers, parents, students and trustees decide nothing.
- **Separation of duties** on INSERT and UPDATE for leave and payroll: approver or reviewer must be an active member of the
  same school, never the applicant or preparer, and cannot be rewritten after the decision; payroll goes
  draft → pending_approval → approved → locked with no skipping.
- **Audit trail:** the creator is recorded on creation; campuses, departments, group schools are in `dpdp_audit_logs`; groups and
  group memberships (no school) are in the append-only `group_audit_logs`.
- **Duplicate pending requests** are refused (same school, kind, requester, subject and content).

**Limits still true (disclosed on purpose):**
- Guardian verification and student transfer are **advisory only**: approving one records the decision and the audit trail, but
  does not yet restrict what an unverified guardian sees, and a transfer does not move the student (section, campus) or end
  enrolment. Staff must still do the move. `campus_change` is the same.
- RLS honours an extra role by its base role, school-wide (`private.is_tenant_member`, `private.member_role_in`). The ~385
  older `security definer` functions still read only the main role. So an extra role can be honoured by RLS where an
  older function refuses (never the other way for a pinned role: those no longer exist). Moving the old functions to the helpers is follow-up.
- A pin on a **main** role (rows in `membership_scopes` with no role id, from before 061) is not applied by the fast path
  either; the pin form is removed and the page says so.
- `has_access_grant` is defined for future policies and no policy uses it yet.
- No fee-waiver write path exists; waivers are not raised through approvals yet.

**Owner steps, in order:** review the PR → yes to merge → back up the database → yes to apply 061 → build → deploy.
The code can deploy before 061: the new screens then say the database update is pending.

**Not done yet (honest list):** department screens for examinations, library and medical (their portals show requests
only); HQ support-session screens (table and rules exist, no UI); MFA for privileged roles; moving the ~385 older
database functions that check `m.role` inline onto the helpers (they ignore extra roles: can only refuse, never
over-grant); completing an approved transfer (moving the student) is still a manual step; group people get no school
console (read-only overview only); remaining HQ pages still use the general HQ gate, not per-permission checks.

**Known risks:** `principalFor` adds two parallel reads when the main role says no (only then); the HQ groups page finds
a person by email by paging the auth user list (fine at today's size).

## Branch `fix/otp-length`: emailed code is 6 to 8 digits (18 Dec 2026, local only, NOT pushed)
- Owner correction: the 6-digit code stays (code and link, as before). The real bug: the project's email-code length is 8, so emails carried 8 digits while the forms (`maxLength 6`, `\d{6}`) and actions rejected them. Fix: `lib/auth/otp.ts` and `otp-format.ts` accept 6 to 8 digits in sign-in, sign-up and reset (main site and school sites); copy says "code", not "6-digit".
- The link-only change (PR #48) is reverted on this branch. `prod-build` currently holds the link-only build (`6c147e5`): do not deploy it; the last good build is `9da95ad`.
- Owner can also set Supabase "Email OTP length" to 6 (Auth settings, owner only) so emails show 6; the code works with either.

## In `main` (merged)

| PR | What |
|---|---|
| #38 | School sites: academics, notice and gallery tabs swap their section in place (`components/site/SoftSwap.tsx`, `data-soft="<key>"`), no page reload |
| #37 | Aira: end chat and new chat, idle question at 3 min and close 2 min later, personal questions become requests with a reference (`R-XXXXXXXX`), tricolour ribbon |
| #36 | School sites: header drop-downs, Mission and vision (`mv`) and News and achievements (`achv`) sections; migration 054 (applied 12 Dec 2026) |
| #35 | Phone menu fix (class collision with `styles/themes.css`) |
| #32-#34 | HQ website editor (migrations 052, 053), Hindi demo enquiry form, bilingual fields and Hindi demo content |
| (this session) | Aira in Scholar Pro and Enterprise, add-on prices on the pricing page, switched on by any platform admin once bought (migration 050); Aira answers from the website notice board, transport, results and faculty; latest-notices answer |
| (this session) | Name faces: each school picks its assistant from 295 curated names, each with its own robot face (`lib/aira/name-faces.ts`); default assistant Vidya; migration 049 |
| #28 | Aira becomes a separately billed service (`aira_assistant`) that only the super admin switches on; migration 048; pricing extra "School personal assistant (Aira)" |
| #27 | `CLAUDE.md`, `HANDOFF.md` and the area guides |
| #26 | Pre-school sites: 79 designs, pre-school sign-up, contact buttons and phone bar, Aira on pre-school pages, enquiry class fix |
| #25 | Theme picker: layout links do full page loads (fixed blank swatches and colours after switching layout) |
| #24 | Aira answers from the school profile and the published website from day one |
| #23 | Aira, the school assistant, on every school website and portal (migration 047) |

## Deployed 17 Dec 2026

The owner deployed build `6c0bbad` (main `60842f3`: #41 school sign-in, #42 roles step 1, #43 sections and student
details forms, #44 website content editing); checked live the same day. Migrations 055-058 applied with Supabase's own
tool (not `npm run db:migrate`: check both records before its next run). CI: "Upload smoke report" now keeps reports 1 day and
cannot fail a run (`continue-on-error`); the old 7-day reports (about 1.1 GB) expire by 19 Dec.

## Built for deploy: `prod-build` = `a30f87d` (main `f8a1f2c`, PR #45). Rollback point: `6c0bbad`.

## Branch `feat/school-support`: Help from DronaIQ (school tickets), migration 059 APPLIED 17 Dec

Schools raise tickets from the staff console (`/admin/support`, new console right `support.use`: principal, office,
accounts) and follow one conversation per ticket; the DronaIQ team answers in Founder HQ (`/hq/support/schools`),
setting the status (open, being worked on, waiting for the school, resolved, closed). New tickets and school replies
alert Telegram when configured (`lib/eklavya/telegram.ts`). Separate from Eklavya's visitor tickets. Service
`lib/modules/school-support/service.ts`; migration `supabase/migrations/20261217000059_school_support_tickets.sql`
(applied with the owner's yes). Tests: `tests/school-support.test.ts`.

## School sign-in v2 and logo (PR #45, merged)

Owner's feedback: the dark glossy sign-in looked wrong. Rebuilt like the platform's own sign-in: light page tinted
with the school's colours, a panel in the school's colours (wide screens), light card, large rounded fields and a
56 px rounded button with an arrow. Principals upload the school logo (Website content → School logo,
`components/admin/LogoUpload.tsx`); stored as `brand_config.logo` by `school_set_logo` (migration 058, applied with
the owner's yes) and shown on the sign-in pages, the student details form and the website header. School pages' tab
titles no longer carry the platform name (`app/sites/[tenantSlug]/layout.tsx`).

## Custom domains (next, waits on owner setup)

Cloudflare for SaaS (100 custom hostnames free, then $0.10 a month each) issues certificates for schools' domains.
Host header override is Enterprise-only, and MilesWeb shared hosting answers only for domains added in its panel, so
a small Cloudflare Worker must forward school domains to dronaiq.in with the original host in a signed header. Owner
first: move dronaiq.in DNS to Cloudflare (free plan), enable Cloudflare for SaaS, and ask MilesWeb whether the app has
a dedicated IP or answers for any host. Domain sales: ResellerClub API (sandbox available). Nothing built yet.

## PR #42 `feat/rbac-step1` (roles step 1): migration 055 APPLIED to production 17 Dec 2026

- Plan: `docs/architecture/rbac-audit-and-plan.md` (audit of roles, permissions and tenant isolation, six steps).
- One permission engine: the console capabilities of `lib/admin/roles.ts` are now `console:*` permissions in
  `lib/auth/rbac.ts`, with exactly the old grants (pinned by `tests/rbac-catalog.test.ts`); every existing role keeps
  exactly its rights (checked against `main`).
- `lib/auth/roleCatalog.ts`: 66 roles in 7 tiers (platform, group, school, department, teaching, non-teaching,
  community). School roles are designations on one of the 8 database roles and can only narrow it, so RLS needs no
  change. Platform and group roles are listed but not assignable yet (steps 3 and 4).
- Memberships are read in one place (`lib/auth/memberships.ts`); API routes, portals and the console check
  `canAs({ role, designation })`. Until migration 055 is applied, designation is always null: no behaviour change.
- Migration 055 (`supabase/migrations/20261217000055_membership_designations.sql`, applied with the owner's yes):
  `tenant_memberships.designation`, server-only `membership_scopes`, audit-log trigger on designation changes. All 6
  memberships have no designation, so nothing changed for anyone.
- **Roles and access** screen in the staff console (`/dashboard/roles`, owner's yes 17 Dec): the principal gives each
  person a role from the catalogue or clears it. Needs `roles.manage` (principal and school super admin; not vice
  principal). Rules in `lib/admin/roleAssign.ts`: not your own role, only active accounts, only roles that fit the base
  role, never platform or group roles. Each change is audit-logged with the actor. Tests: `tests/roles-access.test.ts`.

## Branch `feat/school-site-editor`

- **Website content** in the staff console (`/admin/website/content`, principal and office, `website.manage`; owner's
  request 17 Dec, so the "admin console waits" rule is lifted for this page): photo library, every section's text
  (notices, principal's message, admissions, faculty, gallery, header, footer) with the same editor as Founder HQ, and
  fonts (303 heading, 290 text, from the Look layer: `lkh`, `lkt`) and text size (`fsz`: s, m, l, xl; scales the
  site from the root, `public/site-layouts/base.css`, `LAYOUT_CSS_VERSION` 16).
- Migration 057 `supabase/migrations/20261217000057_school_site_content.sql` (APPLIED 17 Dec 2026 with the owner's yes): `school_set_site_block`,
  `school_add_media`, `school_update_media`, `school_delete_media` (same as migration 053 but for an active principal,
  office or school super admin of that school), and `fsz` added to `school_set_site_design`.
- Upload link `app/api/admin/site-media` (school from the session). Migrations 055-057 were applied with Supabase's own
  migration tool, not `npm run db:migrate`: check both records before the next `db:migrate`. Tests: `tests/school-site-editor.test.ts`.
- Docs to update after merge: `docs/handoff/websites.md` "Not built yet" (school editing is now built).

## Branch `feat/sections-and-student-form` (on top of `feat/rbac-step1`), NOT pushed

- **Classes & sections** tab in Students & Staff (`components/people/ClassesTab.tsx`): add any sections to one class
  or to several at once ("A-H", "1-4", or own names such as Ganga, Yamuna; Hindi works), rename, remove (only empty
  sections). Parser `lib/academics/sectionNames.ts`. Uses the existing `/api/v1/academics/sections` routes.
- **Student details forms** (migration 056, APPLIED 17 Dec 2026 with the owner's yes):
  the class teacher (or office) makes a 30-day form link per section (`/s/<slug>/student-form/<token>`, school-branded,
  works on a custom domain, token stored only as a hash) and shares it on WhatsApp; families fill it on the phone;
  check 1: the class teacher of that section (or office) marks it checked, correcting fields if needed; check 2: the
  principal or office (`admissions:enroll`), a different person, approves with the admission number, which creates the
  student, guardians and enrollment through `sis.createStudent`. Download for Excel at every step. No Aadhaar asked.
  Files: `lib/student-intake/`, `lib/modules/student-intake/service.ts`, `app/api/v1/student-intake/`,
  `components/people/IntakeQueue.tsx` (console tab "Student details" and `/portal/teacher/student-details`),
  `components/auth/StudentDetailsForm.tsx`. New permission `student_intake:verify` (teacher, office, principal).
  Tests: `tests/section-names.test.ts`, `tests/student-intake.test.ts`.

## School sign-in (merged as #41)

- **Each school's own sign-in** at `dronaiq.in/s/<slug>/login`, `/forgot-password`, `/reset-password`
  (`app/sites/[tenantSlug]/login/actions.ts`, `components/auth/SchoolAuth.tsx`, `SchoolAuthShell.tsx`,
  `school-auth.module.css`). School name, initials and the school's own palette; no platform name, no Google, no email
  code: email and password only. Strong passwords on reset (`lib/auth/password.ts`). Only people with an ACTIVE
  membership in that school get in: anyone else gets "Incorrect email or password." and is signed out, so the page never
  confirms who belongs to a school. On success the school is remembered (`dq_admin_tenant`) and each role goes to its own
  home (`postLoginDestination`). On a school's own domain the pages redirect to the platform host, because the portal's
  session cookie lives there. Every "Portal Login" link on school and pre-school sites now points there
  (`schoolLoginHref` in `components/site/types.ts`). The email reset link returns to the school's page
  (`app/auth/callback/route.ts`). Tests: `tests/school-signin.test.ts`.
- Limits: the reset email itself still comes from the single auth email template (per-school email needs our own mail
  sender). Someone who opens `/dashboard` signed out still lands on the platform's `/login`.
- In this workspace `vitest` cannot start (its native `rolldown` binary is missing and package installs are off); the new
  tests ran through an esbuild stand-in (18/18). CI runs the full suite on push.

## Earlier branch `phone-header-dock` (merged as #40 and deployed)

- **Responsive school header** (`HeaderBlock`, base.css "Responsive school header"), every layout and nav bar design:
  below 1024px one row (logo and name shrink, name at most two lines, affiliation one line; Apply and Menu never shrink);
  below 480px short labels ("Apply", "Aff. No.", menu icon only). The menu now shows wherever the link row is hidden
  (before, tablets 768-1023px had neither). CBSE Disclosure and Portal Login move from the phone utility bar into the
  menu. From 1024px the nav bar design decides (design 3 keeps its two rows). Checked: 12 layouts, 13 nav designs x 3
  colour styles, Hindi and 4 top bar designs at 320/360/375/390/430/768/1024/1440 (Chromium; iOS Safari not tested,
  WebKit could not be downloaded in the workspace).
- **Phone dock** (`components/site/PhoneDock.tsx`, base.css "Phone dock"): floating glass pill in the school's colours,
  Home, Call (or Notices), raised round Apply, WhatsApp (or Contact), Login. Contrast 4.5:1 on all 147 palettes even with
  black or the brand colour under the glass. Aira's phone button moved up to 92px; the demo picker sits left at 92px.
- **Aira request form on phones**: side-by-side fields could not shrink below an input's built-in width, so the form
  overflowed and slid left when a field was focused; fixed with `minmax(0,1fr)` and one column below 480px.
  `AIRA_CSS_VERSION` "4", `LAYOUT_CSS_VERSION` "15". Tests: `tests/site-phone-header.test.ts`.

## Merged 12 Dec 2026: the owner's 120 hero designs (PR #39, build `6dfcc58`)

- The owner's 120 hero designs (`design/owner/hero-120-designs.html`): 20 layouts × 6 finishes, ids
  `hx-<layout>-<finish>[-o<1-6>][-b<1-6>][-h<1-4>]` (overlay, buttons, highlight). `lib/site/heroes/studio.ts` (list,
  ids, the file's contrast rules run on the server from the school's palette), `components/site/hero/HeroStudio.tsx`,
  `public/site-heroes/hx.css` generated by `python3 scripts/site/hero-studio-css.py` (every rule scoped to `.site-root .hx`).
  Chosen in the demo picker ("Hero design"); saved as `brand_config.design.hero` (no migration). Premium, like the other
  hero designs. Contrast tested on all 147 palettes × 20 layouts × 6 overlays (`tests/hero-studio.test.ts`).

## Earlier (11-12 Dec 2026 sessions; merged and deployed)

- Seven more 60-design sections from the owner's files: principal's desk, academics, notice board, admissions and
  enquiry form, faculty and achievements, photo gallery, top bar (`D1`..`D60` each; `Studio2.tsx`, `Studio2Client.tsx`,
  CSS `desk, acad, notice, admf, facu, gal, topbar`). They show only the school's own data (no sample toppers or reviews).
  The converter (`scripts/site/studio-css.py`) now splits selector lists correctly, so the older studios' finishes were
  regenerated and now apply as the owner drew them. `SECTIONS_CSS_VERSION` is "4".
- **Look layer** from the owner's Look Lab v2 (`design/owner/look-lab.html`), kept apart from the section designs:
  163 card styles, 254 page backgrounds, 104 motions (reveal, loops, backdrop motion, text effects), 11 heading and 9
  text fonts, and the Look Lab colours (`lab-<n>` palettes, only those passing the site's contrast checks; premium).
  Saved as `lks, lkb, lka, lkh, lkt` (1-based positions) in `brand_config.design`. Generated by
  `node scripts/site/look-data.cjs` into `lib/site/look/{names,data,labSeeds}.ts` and `public/site-look/look.css`
  (bump `LOOK_CSS_VERSION` in `SiteFrame.tsx` when it changes). Cards = `.surface-paper/.surface-glass/.surface-spotlight`
  outside studios (`dq-*`) and the header; buttons keep the school's own button design. Fonts are only the faces the site
  already ships (CSP allows fonts from the site itself); to add one, add its .woff2 to `app/fonts`, register it in
  `app/layout.tsx` and `lib/site/look/fonts.ts`.
- Migration `20261211000052` (applied 11 Dec 2026): `school_set_site_design` accepts the seven new section keys and the five
  Look keys.
- Website content editor for the DronaIQ team, in Founder HQ: `/hq/schools/<id>/website` (linked from the schools list).
  A photo library (upload, album, caption, description, students and consent, show or hide) and an editor for every
  section and field of the site (`lib/site/editor/fields.ts` covers every key in `lib/site/blocks.ts`, a test checks it),
  English and Hindi side by side, photos picked from the library. Saves are checked against the block schema and go
  through migration `20261211000053` (applied 11 Dec 2026): `hq_set_site_block`, `hq_add_media`, `hq_update_media`,
  `hq_delete_media`, platform admins only, audited. Uploads use `POST /api/v1/hq/media/upload-url` (platform admin,
  same origin, rate limited, images only, into the school's public folder). Deployed 11 Dec 2026 (PR #32, build `0628f9f`); checked live on /demo with every new section, Look and accent choice.
- Check-up (11 Dec): section and Look stylesheets now cache for a year (always linked with `?v=`), Look fonts for a month;
  public school pages add only 5 KB of new script; `npm audit --omit=dev` clean; photo keys cannot climb out of the
  school's folder. The design pickers are about 130 KB of script (names of every design and font), on setup pages only.
- Second pass (owner: "every design, font and background implemented"):
  - Top bar: all 5 ticker modes and 6 light effects (ids `D<n>-A<1-5>-E<1-6>`, `parseTopbar`; client island `TopbarTicker`).
  - Fonts: all 303 heading and 290 text fonts of the Look Lab, self-hosted (CSP: fonts from the site only) by
    `node scripts/site/look-fonts.cjs` from Fontsource npm packages into `public/site-look/fonts` (Latin 400/700 woff2,
    13.6 MB, loaded only when picked) and `lib/site/look/fontList.ts`.
  - The file's 1,000 ready-made looks (`LOOK_PRESETS`, `lib/site/look/presets.ts`): one pick sets style, colours,
    background, motion and fonts (demo picker, sign-up, admin Website design).
  - Kicker and menu-underline text effects (mapped to `.site-kicker` and the header menu). Not ported on purpose: the
    3 dark styles and the blob backgrounds (the owner's light-only file drops them; "parallax blobs" moves only those).
  - Gallery category chips from the school's photo albums (`?album=`; only with 2+ albums). Schools cannot yet set an
    album in the admin console (its UI is left as it is): albums come from provisioning.
  - Notice board class filter was already there. `SECTIONS_CSS_VERSION` "6", `LOOK_CSS_VERSION` "2".
  - **Accent colours** option (`acc`): 42 colour families × 5 strengths = 210 (`ACCENT_SETS`, ids `<family>-<1-5>`,
    "off"; unset = Classic pastels, Subtle; old values subtle/lively still read). Soft pink, green, yellow, blue, lilac
    and gold made from the palette (`softTones`/`softBands` in `lib/site/design.ts`, contrast-tested on all 570
    palettes × 210 combinations),
    CSS in `public/site-sections/soft.css`. Notice categories keep one colour each (`categoryTone`), academic stages,
    admission steps, vision/mission, faculty initials, album chips; strengths 4 and 5 add faint section bands (not with a Look
    background). Red is left for NEW notices only.
- Known gap: one test (`desk-modules-services` complaints overdue) fails on clean `main` as well.

## PR #30 (merged 11 Dec 2026, built to `prod-build` d608ce4; rollback point 774370c; owner deploys on the server)

- Fix: links into the demo and school pages are full page loads (blank palette swatches and wrong colours after opening
  a design from the marketing site); phone menu in the school header.
- 117 nav bars, 70 button styles, numbers strip, why choose us and facilities (20 × 20 each) from the owner's design
  files, previewable on the demo with the picker.
- Nine more sections from the owner's files: admissions, events calendar and clubs as bento grids (56 layouts × 8 styles
  × 6 backgrounds each) and FAQ, campus tour, accreditations, news and alumni, contact and map, footer (60 designs
  each). Every design is choosable at sign-up (step 2, "Choose every part of your website") and on the demo picker;
  saved in `brand_config.design`. Sections show only what the school has filled in.
- All 70 button designs of the owner's file; the contact section embeds the map (CSP `frame-src` allows
  `https://www.google.com/maps` only).
- Admin console page **Website design** (`/admin/website/design`): a school's principal or office changes layout,
  colours, nav bar, buttons and every section design. Migration 051 (`school_set_site_design`) is applied to
  production (11 Dec 2026, owner's yes); a random user is refused.
- Demo content written to production with the owner's yes: clubs, admission questions and alumni for `demo-cbse`
  (`scripts/site/demo-cbse-site-extras.sql`, re-runnable).

## Production database

- Migrations 047 to 051 are applied (through Supabase's migration tool, as 047 was).
- Aira (`aira_assistant`) is on only for the demo school `demo-cbse` (as an add-on, website and portals). Since migration
  050 any platform admin switches it on in HQ once a school buys it; Scholar Pro and Enterprise include it.
  `platform_admins.is_super` (tcsshubham5@gmail.com) is kept but no longer gates Aira.
- The demo school's saved look: hero design `cinematic-fullscreen` (`brand_config.design.hero`).
- Security review (11 Dec 2026): every table has row-level security; no table is readable or writable by visitors
  or signed-in users directly; every privileged function pins its search path and is callable only by the server;
  no public storage bucket; production dependencies have no known vulnerabilities (`npm audit --omit=dev`). Supabase's
  advisor lists 8 server-only tables (row-level security on, no policies: intended) and "leaked password protection
  off", which Supabase offers only on the Pro plan.

## Waiting on the owner (Claude has no server access)

1. **Aira on the server, once, before the restart:**
   ```
   ulimit -n
   mkdir -p ~/data/aira && chmod 700 ~/data/aira
   grep -q AIRA_VISITOR_SALT ~/.dronaiq.env || echo "AIRA_VISITOR_SALT=$(openssl rand -hex 32)" >> ~/.dronaiq.env
   ```
   If `ulimit -n` is below 4000, add `AIRA_CHAT_JOURNAL=delete` and `AIRA_CHAT_MAX_OPEN=300` to `~/.dronaiq.env`.
2. **Deploy** the latest `prod-build` (command in `CLAUDE.md`, as `dronaiq_1`). Latest build 12 Dec 2026: `6dfcc58` (main `16ab770`, PRs #35-#39).
   Then, on the owner's yes, refresh the demo content (`npx tsx scripts/refresh-demo-sql.ts`; Hindi content and drop-down nav).
3. **Nightly Aira job** (crontab, 00:30 IST if the server clock is UTC):
   `30 19 * * * curl -fsS -H "Authorization: Bearer $(grep ^CRON_SECRET= ~/.dronaiq.env | cut -d= -f2-)" https://dronaiq.in/api/cron/aira >/dev/null`
4. **Check live:** `dronaiq.in/demo` (Cinematic Fullscreen hero; switch layouts in the picker: swatches stay coloured),
   `dronaiq.in/s/demo-cbse` (open Aira: admission steps, fees, phone number), `dronaiq.in/demo/preschool` (79 designs),
   `/hq/schools` (the "Services billed separately" switch, super admin only), `/pricing` (the Aira extra).
5. **Rotate the MongoDB Atlas password** that a session printed on 11 Dec (that login belongs to the other product).
6. **PC folder** `C:\Users\Hello\Downloads\dronaiq` is on an old branch (`feat/cards-gate-alumni-desk-push`). Before
   working there: `git fetch`, `git checkout main`, `git pull`. Its untracked files are source material (design kits,
   images, `claude2.md`, `.v2.bundle`); nothing uncommitted is code.

## Decisions open (owner)

1. **Aira's price** ("priced by service" on the pricing page today) and how it is invoiced.
2. **Parent AI in the Growth plan:** Aira used to come with it; now Parent AI gates only the old chatbot API. Decide what
   Parent AI offers, or drop it from Growth.
3. Aira's AI wording (`AIRA_AI_MODE=rewrite` + `DEEPSEEK_API_KEY`): better phrasing and translation, costs per question.
4. B2 lifecycle rule to delete old Aira chat backups (`tenants/*/private/aira-chats/`) after the retention period.
5. A demo pre-school account (so `/demo/preschool` can show a live Aira): needs a production database write.
6. Leaked-password protection needs Supabase Pro.

## Not built yet

- Agent tools (MCP) so an agent given a school's details fills every field, picks the design and publishes the site: the
  owner asked for this as later work. Build them on the same calls the HQ editor uses (`hq_set_site_block`,
  `hq_add_media`, `school_set_site_design`) so the agent gets the same validation and audit trail.
- Moderation in Aira is rule-based, not an AI classifier.

## Recent sessions

| Date | Work |
|---|---|
| 11 Dec 2026 | Seven section studios, Look layer, accent colours, HQ website editor (#32, migrations 052–053); Hindi demo form |
| 11 Dec 2026 | Assistant name faces (295 names and faces, default Vidya, migration 049) |
| 11 Dec 2026 | Aira as a super-admin-granted paid service (048); security review; demo hero; merged #24–#27; guides |
| 11 Dec 2026 | Aira (#23), handover in `claude2.md` (folded into this file) |
| 10 Dec 2026 | Premium heroes, palettes and plan gating (#22) |

## 17 Dec 2026, evening: CI made honest and green
- The red X's were two things: the GitHub artifact storage quota (the "Upload smoke report" step) and, hidden behind it, 8 real test failures from PRs #42-#45 (the Test step has `continue-on-error`, so it showed a green tick while the final Summary failed). All 8 fixed; the suite is 117 files / 1,849 tests, green.
- "Upload smoke report" is now `continue-on-error` with 1-day retention. GitHub still prints the quota error until old artifacts expire (they hold 7 days); it no longer fails a run. Look at the **Summary** step, not the individual ticks.
- Migration 060 applied to production: `school_support_messages` tenant FK + index, and the designation audit trigger now uses `(select auth.uid())`. Migration 055's file is unchanged; the guard test lists it as redefined by 060.
- The design save no longer clears the text size (`fsz`) set on the Website content page.
- prod-build is now `9da95ad` (main `0eca4a9`: sign-in v2, school logo, Help from DronaIQ). Rollback point: `a30f87d`. Deployed by the owner 17 Dec 2026, 19:30 IST; checked live (school sign-in title, Help from DronaIQ page).
