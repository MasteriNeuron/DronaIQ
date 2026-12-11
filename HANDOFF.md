# HANDOFF: current state of DronaIQ

Update this file at the end of every session that changes anything: what is live, what is open, what only the owner
can do. Keep history short (the last few changes); detail belongs in the PR. This file replaces one-off handover notes
such as `claude2.md`.

_Last updated: 11 Dec 2026._

## In `main` (merged)

| PR | What |
|---|---|
| (this session) | Aira in Scholar Pro and Enterprise, add-on prices on the pricing page, switched on by any platform admin once bought (migration 050); Aira answers from the website notice board, transport, results and faculty; latest-notices answer |
| (this session) | Name faces: each school picks its assistant from 295 curated names, each with its own robot face (`lib/aira/name-faces.ts`); default assistant Vidya; migration 049 |
| #28 | Aira becomes a separately billed service (`aira_assistant`) that only the super admin switches on; migration 048; pricing extra "School personal assistant (Aira)" |
| #27 | `CLAUDE.md`, `HANDOFF.md` and the area guides |
| #26 | Pre-school sites: 79 designs, pre-school sign-up, contact buttons and phone bar, Aira on pre-school pages, enquiry class fix |
| #25 | Theme picker: layout links do full page loads (fixed blank swatches and colours after switching layout) |
| #24 | Aira answers from the school profile and the published website from day one |
| #23 | Aira, the school assistant, on every school website and portal (migration 047) |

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
2. **Deploy** the latest `prod-build` (command in `CLAUDE.md`, as `dronaiq_1`).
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

- Admin page to choose layout, palette, hero or pre-school design and to edit website content (the owner said the admin
  console waits). Until then pre-school-only sections (a day at school, why parents choose us, FAQ, office hours) stay
  hidden for real schools.
- Moderation in Aira is rule-based, not an AI classifier.

## Recent sessions

| Date | Work |
|---|---|
| 11 Dec 2026 | Assistant name faces (295 names and faces, default Vidya, migration 049) |
| 11 Dec 2026 | Aira as a super-admin-granted paid service (048); security review; demo hero; merged #24–#27; guides |
| 11 Dec 2026 | Aira (#23), handover in `claude2.md` (folded into this file) |
| 10 Dec 2026 | Premium heroes, palettes and plan gating (#22) |
