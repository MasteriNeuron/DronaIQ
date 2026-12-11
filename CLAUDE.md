@AGENTS.md

# DronaIQ: guide for Claude sessions

DronaIQ is a multi-tenant school platform for Indian schools: every school gets a public website, role portals
(principal, teacher, parent, student and more), an admin console and paid add-ons. One Next.js 16 app, one Supabase
database (Mumbai), deployed to MilesWeb.

**Start every session by reading `HANDOFF.md`** (what is live, what is open, what the owner must do). Before you end a
session that changed anything, update `HANDOFF.md`. Do not write new one-off handover files (`claude2.md` and the like):
`HANDOFF.md` is the one place.

## Rules the owner has set (do not break them)

1. **Show before you ship.** Build and check locally, send previews, and push, open a PR, merge or deploy only after
   the owner says yes in the chat. Production database writes need the same explicit yes.
2. **DronaIQ and GateIQ are separate products.** Never mention, link or share code with GateIQ from DronaIQ, and
   never mention DronaIQ anywhere in GateIQ. They share a MilesWeb plan but run under different accounts: DronaIQ
   under `dronaiq_1`, GateIQ under `gateiq_i1`. Never run DronaIQ git, npm or pkill commands as `gateiq_i1`.
3. **Secrets:** never print, repeat or commit them. Server secrets live only in `~/.dronaiq.env` on the server or in
   the MilesWeb panel, never in GitHub variables, chat or files. Never set `DQ_UI_FIXTURES` (or `AIRA_PREVIEW`) in
   production.
4. **Honest pages:** no invented reviews, quotes or statistics; every count must be true. Do not name infrastructure
   vendors (hosting, database, storage, AI provider) on public pages.
5. **Colours:** the marketing site keeps navy, saffron, ivory and gold. Redesigns keep each portal's colours and logo.
6. **Eklavya** (the public guide on the marketing site): no OTP or Google sign-in, but strict input validation.
7. **School admin console** (`app/admin`): leave its interface as it is unless the owner asks ("we will do it later").
8. **Content Security Policy:** inline `style` attributes are blocked (a test forbids `style={{`). Dynamic CSS goes in
   a `<style nonce>` element (read `x-nonce` from `headers()`), or in classes and static files. A link that changes a
   page's colours must be a plain `<a>`, not `next/link` (a client-side page brings a new nonce that the loaded page
   rejects).

## Map

| Area | Where | Guide |
|---|---|---|
| School websites (blocks, 12 layouts × 147 palettes, 33 hero designs, premium looks, theme picker) and pre-school sites (79 designs) | `app/sites`, `components/site`, `lib/site`, `public/site-*`, `public/preschool` | `docs/handoff/websites.md` |
| Aira, the school assistant (website and portals) | `lib/aira`, `components/aira`, `components/aira-admin`, `app/api/v1/aira` | `docs/AIRA.md`, `docs/handoff/aira.md` |
| Role portals and the school admin console | `app/portal`, `app/admin`, `components/portal*` | `docs/handoff/portals.md` |
| Add-ons (plugins), entitlements, plans, sign-up and provisioning | `lib/plugins`, `lib/entitlements`, `lib/plans`, `lib/onboarding`, `lib/provisioning`, `app/onboarding`, `app/hq` | `docs/handoff/plugins-and-plans.md` |
| Database, migrations, row-level security | `supabase/migrations`, `lib/supabase`, `lib/db` | `docs/handoff/database.md` |
| Marketing site, Eklavya, SEO | `app/(marketing)`, `lib/marketing`, `lib/eklavya`, `lib/seo` | `docs/handoff/marketing.md` |
| Deploying to MilesWeb | `.github/workflows`, `scripts/build.cjs`, `scripts/start-server.mjs` | `docs/DEPLOY_MILESWEB.md` and "Deploy" below |

Folders with a guide also carry a small `CLAUDE.md` that loads it when you work there.

## Commands

```
npm run dev         # local server
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest (some suites need a database: CI runs them)
npm run build       # production build (scripts/build.cjs)
```

CI (`Verify branch`) runs typecheck, lint, tests and the build on every pushed branch. GitHub GraphQL is not
reachable from Claude sessions: use REST through `gh api` (open a PR with `gh api repos/MasteriNeuron/DronaIQ/pulls
-f title=... -f head=... -f base=main -f body=...`, merge with `gh api -X PUT .../pulls/<n>/merge -f merge_method=squash`).

## Deploy (only after the owner says yes)

1. Merge to `main`.
2. Run **Build for MilesWeb** (workflow `build-for-milesweb.yml`, `workflow_dispatch`): it builds and force-pushes the
   result to the `prod-build` branch. It does not deploy.
3. The owner runs this on the server as `dronaiq_1` (Claude has no server access):
   ```
   cd ~/deploys/current && git fetch -q origin prod-build && git reset --hard FETCH_HEAD && rm -rf .next/cache && git log --oneline -1 && pkill -u dronaiq_1 -f 'node scripts/start-server.mjs'; sleep 20; ps -u dronaiq_1 -o pid,lstart,args | grep -i [n]ode
   ```
4. Check the live site on a laptop and a phone.

## Working habits that paid off

- Reproduce a live bug in a real browser before fixing it (the built-in browser can open dronaiq.in), and read the
  console: CSP violations explain most "invisible" UI.
- Check what is on `main` before building: another session may have shipped the same feature (Aira replaced the old
  website chatbot work in December 2026).
- Write a test for each bug fixed. Keep generated files (pre-school templates, colour maps) reproducible from a script
  in `scripts/`.
