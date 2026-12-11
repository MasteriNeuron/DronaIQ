# Aira — the DronaIQ school assistant

One universal chatbot interface for every school. Each school gets its own name, avatar, colours, greeting, facts,
notices, safety settings and analytics; the layout and behaviour are the same everywhere.

## Where things live

| What | Where | Why |
|---|---|---|
| Chat messages and sessions | **One SQLite file per school** on the app server: `~/data/aira/schools/<school-id>.db` (`lib/aira/chat-store.ts`) | Free, fast, no 500 MB Supabase limit; two schools can never share a query because each file holds one school |
| Settings, school facts, notices, reports, pauses, callback requests, daily counts | Supabase (migration 047), every row locked to its school by RLS | Small, relational, needs per-school security |
| Avatars | Built-in SVGs (in code) or a validated upload ≤ 10 KB stored in the settings row | No extra requests, no external images |
| Nightly chat backup | B2: `tenants/<school>/private/aira-chats/<day>.db.gz` | Off-server copy |

The browser never chooses the school: website visitors are tied to the school of the site slug (only schools with the `aira_assistant` service, which the super admin switches on; migration 048),
portal users to their verified membership. Chat files are opened only for a canonical school UUID.

## How an answer is made

1. Rate limits: per IP (40/min), per visitor (20/min), per school (3,000/min). O(1) fixed-window counters.
2. Pause check (in memory; loaded with the school's pack).
3. Moderation (`lib/aira/moderation.ts`): threats, sexual content, hate, attempts to get another child's details and
   prompt attacks are blocked; abuse and bullying get a calm warning. Educational topics (sex education, POCSO,
   vaccination camps, reporting bullying) are allowed.
4. Answer (`lib/aira/engine.ts`): the school's facts, live notices, calendar and handbook passages, indexed in memory
   (BM25 with English, Hindi and Hinglish synonyms). "Is school closed tomorrow?" checks live closure notices and the
   calendar first; expired notices are never current; if nothing matches, Aira says so and offers the school's contact
   details and a callback. It never invents fees, dates or holidays.
5. Optional AI wording (`AIRA_AI_MODE=rewrite`): the model may only reword the facts already found; any number it adds
   that is not in the facts throws the rewrite away. Concurrency-capped, 4 s timeout, circuit breaker.
6. Messages are queued and written in one transaction per school per second; daily counts are summed in memory and
   sent to Supabase once a minute.

## Safety workflow

* Automatic flags are recorded with an excerpt as evidence. High-severity flags count straight away; milder ones wait
  for staff to confirm. Visitors can report an answer (one report per message per person, 10 a day) — reports about
  answers never count against anyone.
* At the school's threshold (default 3 confirmed flags in 30 days) the person is **paused temporarily** (default 72 h,
  never more than 30 days), the office is notified, and the person can appeal from the chat. Staff can lift a pause;
  lifting also dismisses the flags so they cannot trigger it again. Every action is in the audit log.
* Visitors are identified by a salted hash of a random cookie id, per school (not linkable across schools, no raw IP).

## Capacity (measured, `scripts/aira-load-test.ts`)

In-process run of the real `ask()` pipeline on one CPU core with the production memory cap (`--max-old-space-size=384`),
1,000 schools chatting at once, 100,000 visitors, 400,000 questions, simulated 25 ms database:

* steady state: **~11,200 questions/second**, server time per question p50 0.03 ms, p99 0.11 ms
* database round trips: 6 per school per 5 minutes (6,000 for 400,000 questions)
* memory: JS heap 141 MB, process 623 MB (below the 800 MB watchdog)

Network time, TLS and Next.js request handling come on top; run the HTTP mode against staging for end-to-end numbers:
`npx tsx scripts/aira-load-test.ts --url https://<staging> --slugs <school-slugs> --concurrency 200 --seconds 30`.

## Scaling beyond one server

Because each school's chats live in its own file, scaling out needs no rewrite:

1. Move to one or more VPS nodes. Put a load balancer in front that routes by school (the site slug or the portal
   tenant) using consistent hashing, so a school's file lives on one node.
2. Set `AIRA_CHAT_DIR` on each node; move a school by copying its file (or restoring its B2 backup) and updating the
   routing table.
3. Everything else is already stateless per request (Supabase for settings, B2 for backups).

## Admin

`/portal/principal/aira` (office roles with `chatbot:admin`): Branding & look (name and face: 295 curated names, each with its own
robot face, or an upload; greeting, persona; 429 checked themes, "match my website"), School information (contact details and answers), Notices (20
categories, priority, publish/expiry, public or signed-in only), Safety, Requests, Insights (questions Aira could not
answer, most-asked topics, daily counts).
