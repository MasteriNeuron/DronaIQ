# Aira, the school assistant (short guide)

The full design is in `docs/AIRA.md`. What a session needs first:

- One assistant on school websites (`SiteFrame`, pre-school home pages, the old aurora design) and in the portals, for
  schools with the **`aira_assistant` add-on**: included in Scholar Pro and Enterprise; other plans buy it
  (`AIRA_PRICING` in `lib/plans/catalog.ts`: ₹9,999/yr website only, ₹24,999/yr website and portals up to 1,000
  students, ₹39,999 above). Any platform admin switches it on in HQ once bought (`hq_set_aira`, scope `website` or
  `complete`, migration 050); a plan change never removes an add-on the school bought (`config.granted_by`). The
  website-only scope keeps it off the portals. Schools without it see the prices on `/portal/principal/aira`. Mount with `components/aira/AiraMount.tsx` (pass the site palette so Aira matches
  the school; pre-schools pass `defaultStyle="playful"`). Other parts of a page open it with the `aira:open` event.
- Answers come only from the school's own data: Aira settings and facts (admin page `/portal/principal/aira`), notices,
  calendar, knowledge base, the school profile and its published website blocks (`lib/aira/site-facts.ts`: admissions,
  academics, principal, transport, results, faculty, "at a glance", and the notice board and header announcements as
  notices when the school has posted none in DronaIQ). It never
  guesses: with no match it gives the contact details and a callback offer.
- Chats are stored in one SQLite file per school on the server (`~/data/aira/schools/<id>.db`), backed up nightly to
  B2 by `app/api/cron/aira`. Supabase keeps settings, facts, safety rows and daily counts (migration 047).
- AI wording is off by default; `AIRA_AI_MODE=rewrite` plus `DEEPSEEK_API_KEY` turns it on (costs per question).
- `AIRA_VISITOR_SALT` must be set on the server. `AIRA_PREVIEW` must never be set in production.
- Each school names its assistant: 295 curated names, each with its own robot face whose accessory matches the name's
  meaning (`lib/aira/name-faces.ts`, avatar key `nf-<name>`, migration 049). New schools start as Vidya. "Aira" stays the
  service's name in code, plans and HQ; visitors see the school's chosen name. The older 30 avatars still resolve.
- The old website chatbot (`components/chatbot`, `/api/v1/chatbot/public/ask`) is superseded: build on Aira.
