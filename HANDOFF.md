# HANDOFF: current state of DronaIQ

Update this file at the end of every session that changes anything: what is live, what is open, what only the owner
can do. Keep history short (the last few changes); detail belongs in the PR. This file replaces one-off handover notes
such as `claude2.md`.

_Last updated: 11 Dec 2026._

## In `main` (merged)

| PR | What |
|---|---|
| #26 | Pre-school sites: 79 designs, pre-school sign-up, contact buttons and phone bar, Aira on pre-school pages, enquiry class fix |
| #25 | Theme picker: layout links do full page loads (fixed blank swatches and colours after switching layout) |
| #24 | Aira answers from the school profile and the published website from day one |
| #23 | Aira, the school assistant, on every school website and portal (migration 047) |
| #22 | 33 premium hero designs, 147 palettes, premium plan gating, phone fixes |

Migration 047 is applied to production. **Build for MilesWeb** must have run on the final `main`: check that
`prod-build`'s latest commit reads `build <main commit>`.

## Waiting on the owner (Claude has no server access)

1. **Deploy** the latest `prod-build` (command in `CLAUDE.md`, as `dronaiq_1`).
2. **Aira on the server, once:**
   ```
   ulimit -n
   mkdir -p ~/data/aira && chmod 700 ~/data/aira
   grep -q AIRA_VISITOR_SALT ~/.dronaiq.env || echo "AIRA_VISITOR_SALT=$(openssl rand -hex 32)" >> ~/.dronaiq.env
   ```
   If `ulimit -n` is below 4000, add `AIRA_CHAT_JOURNAL=delete` and `AIRA_CHAT_MAX_OPEN=300` to `~/.dronaiq.env`.
   Run these before the deploy's restart.
3. **Nightly Aira job** (crontab, 00:30 IST if the server clock is UTC):
   `30 19 * * * curl -fsS -H "Authorization: Bearer $(grep ^CRON_SECRET= ~/.dronaiq.env | cut -d= -f2-)" https://dronaiq.in/api/cron/aira >/dev/null`
4. **Check live:** `dronaiq.in/demo` (switch layouts in the picker: swatches stay coloured), `dronaiq.in/s/demo-cbse`
   (open Aira: admission steps, fees, phone number), `/portal/principal/aira`, `dronaiq.in/demo/preschool`.
5. **Rotate the MongoDB Atlas password** that a session printed on 11 Dec (that login belongs to the other product).
6. **PC folder** `C:\Users\Hello\Downloads\dronaiq` is on an old branch (`feat/cards-gate-alumni-desk-push`). Before
   working there: `git fetch`, `git checkout main`, `git pull`. Its untracked files are source material (design kits,
   images, `claude2.md`, `.v2.bundle`); nothing uncommitted is code.

## Decisions open (owner)

1. Aira in every plan, or only with Parent AI (Growth and above) as now?
2. Aira's AI wording (`AIRA_AI_MODE=rewrite` + `DEEPSEEK_API_KEY`): better phrasing and translation, costs per question.
3. B2 lifecycle rule to delete old Aira chat backups (`tenants/*/private/aira-chats/`) after the retention period.
4. A demo pre-school account (so `/demo/preschool` can show a live Aira): needs a production database write.

## Not built yet

- Admin page to choose layout, palette, hero or pre-school design and to edit website content (the owner said the admin
  console waits). Until then pre-school-only sections (a day at school, why parents choose us, FAQ, office hours) stay
  hidden for real schools.
- Moderation in Aira is rule-based, not an AI classifier.

## Recent sessions

| Date | Work |
|---|---|
| 11 Dec 2026 | Merged #24, #25, #26; added `CLAUDE.md`, `HANDOFF.md` and the area guides in `docs/handoff/` |
| 11 Dec 2026 | Aira (#23), handover in `claude2.md` (folded into this file) |
| 10 Dec 2026 | Premium heroes, palettes and plan gating (#22) |
