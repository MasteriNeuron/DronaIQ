# ID cards, admit cards and the gate screen

Local only. Migration `20261209000046_credentials_alumni_desk.sql` is **not applied** to any shared or live database.

## Print pages (office roles with `credentials:manage`)
| Page | What it prints |
|---|---|
| `/portal/print/cards/student/<id>` | One student's ID card, front and back |
| `/portal/print/cards/staff/<id>` | One staff member's ID card |
| `/portal/print/cards/class/<classId>?section=<id>` | A class or section, 9 per A4 with crop marks, backs mirrored for double-sided printing |
| `/portal/print/cards/staff-all` | Every staff member who has not left |
| `/portal/print/cards/admit/<termId>/<classId>?section=<id>&student=<id>` | A5 admit cards from DronaIQ's own exam terms and schedules |

Opening a page never creates data. People with no live card are listed in an orange notice and left off the sheet. Issue cards first with `POST /api/v1/credentials/bulk` (up to 500 at a time) or `POST /api/v1/credentials`. The card photo is set per card with `PUT /api/v1/credentials/<id>/photo` (a storage key, never a URL).

## School colours
Fixed themes only (the page's CSP blocks inline styles): `royal-oxford` (default), `evergreen-heritage`, `gurukul-terracotta`, `linear-slate`, `scholar-burgundy`. A school's choice is `brand_config.cards.theme`; without it the card follows the website theme. An optional `brand_config.cards.name_local` prints the school name in Hindi.

## Hindi
Cards and the gate screen use Noto Sans Devanagari (bundled in `app/fonts`). Labels are bilingual.

## Verify link
The QR holds only `https://<school>/v/<code>`. That public page shows the verdict, name, class and role. No phone, address, date of birth or ID numbers.

## Gate screen
`/portal/gate` for anyone with `credentials:scan`. USB scanners type into the always-focused box. The phone camera uses the browser's own `BarcodeDetector` (Android Chrome); other browsers fall back to typing or a USB scanner. Only this route allows the camera (`Permissions-Policy`). With no network a scan is saved and shown as "SAVED OFFLINE", never as valid, then replayed with its original time (accepted only if within 24 hours and not in the future).

## Pariksha
DronaIQ already owns a separate exam portal, **Pariksha**, which will be customised later. Nothing here touches or integrates it. Admit cards use the built-in exam module. Room and seat columns appear only when that data exists (none today).

## Card photos and storage (CSP)

Card photos live in private storage and are read and uploaded with short-lived signed links straight from the storage host. The content security policy allows only that one `https` origin (taken from `S3_ENDPOINT`) for images and uploads, and only when it is set. Nothing else was loosened.

## Alumni page

`/alumni` on a school site has the join form (English and Hindi, LinkedIn / Instagram / Google Scholar / website) and the list of alumni who were verified and agreed to be shown. Phone and email are never shown. Entries start as pending and need the school to confirm them (API: `/api/v1/alumni`, permission `alumni:manage`). The office confirms entries at `/portal/alumni`.

## Office and driver screens

| Screen | Address | Who |
| --- | --- | --- |
| Cards desk (issue, photos, school logo, print) | `/portal/cards` | `credentials:manage` |
| Alumni: confirm or reject sign-ups | `/portal/alumni` | `alumni:manage` |
| Feedback and complaints desk | `/portal/desk` | `desk:manage` (what each person can read is decided by the API; confidential cases show a restricted notice) |
| Driver: "reached stop" | `/portal/driver` | `transport:manage` |

The driver button needs a press-and-hold of about half a second, so a bump or a quick tap never messages parents. It posts to `/api/v1/transport/trips/<id>/stop-reached`, which already skips children who are on the bus or absent and never messages a parent twice for the same stop.

School logo: uploaded on the cards desk, kept as `brand_config.cards.logo_key` (a private image of this school only) and printed on every ID and admit card.

## Bus alerts: what the school must do

The events `transport.bus_approaching` and `transport.bus_arrived` now appear under Integrations, where the school switches them on. WhatsApp only sends with a template that Meta has approved: the school creates the template in the WhatsApp hub and waits for approval. Suggested wording, with four variables: `{{1}} school, {{2}} child's first name, {{3}} bus number, {{4}} stop`: "{{1}}: {{3}} is at {{4}} for {{2}}." (arrived) and "{{1}}: {{3}} will reach {{4}} shortly for {{2}}." (approaching).

## Phone alerts (web push)

Parents get a free alert on their phone when the driver marks a stop, in addition to WhatsApp. A parent turns it on with the "Get alerts on this phone" switch at the top of the parent portal; the browser asks only after that tap.

To switch it on for the platform, generate a key pair once with `npx web-push generate-vapid-keys` and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` or `https:` address) in the environment. With any of them missing, push stays off and nothing else changes. The service worker `/sw.js` is served from the platform host only (school websites are rewritten to their own pages), so the portal is where parents turn alerts on. Phones that have uninstalled or revoked are removed automatically the next time a send is refused. Each message carries a tag per bus, stop and child, so a repeat tap replaces the earlier alert instead of stacking.

## Not done yet

- Migration 046 has been checked on a throwaway in-memory Postgres (constraints, link formats, row-level security, school isolation) but has not been applied to the live database. Applying it is a separate step.
