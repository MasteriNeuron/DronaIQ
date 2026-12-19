# Module 1 (Website and Digital Presence): final completion report

Branch `feat/m1-website-backend`, started from `aed1b85`. Backend only. All checks ran on a local PostgreSQL 16 and local test doubles; nothing was applied to any hosted database, nothing deployed.

Labels: OBSERVED = ran and saw it. UNVERIFIED = could not be run here.

## Verdict: BACKEND COMPLETE

Every capability in the final brief is implemented and tested locally. Four items depend on other modules or on providers that do not exist yet; each fails closed and is listed under "External dependencies". One routing follow-up is listed under "Open follow-ups". No known publication bypass remains (OBSERVED: the legacy media bypass is closed by 067/068, and public attachments are registry-only).

## What was added in this final run (migrations 068 to 071; 063 to 067 were reported earlier)

| Migration | Capability |
|---|---|
| 068 | Public attachment links are served only from the verified-asset registry. Per-school legacy public-file cutover: plan, execute, cancel, roll back (bytes only), status; principal-only. |
| 069 | Versioned forms (draft and published versions, immutable once published), consent wording versions, immutable consent records, campaigns and attribution, abuse control (honeypot, minimum dwell time, link count, per-address and per-school rate limits, 24 h duplicate suppression), recoverable hand-off to the Admissions CRM through the event outbox, health, reconcile, requeue, retention purge of answers. |
| 070 | Custom domains: registration, DNS TXT ownership proof, routing check, certificate status, activation, renewal window (21 days), suspension after 3 bad checks, expiry of unproven claims (14 days), safe retry (1 per minute), append-only history, one holder per proven name, canonical (primary) address, adoption of existing verified domains. |
| 071 | Privacy-safe analytics: off by default; no IP, user agent, cookie or identifier stored; daily counters; daily-rotating one-way visitor hash kept at most 2 days; consent-required mode; Do Not Track and Global Privacy Control honored; daily cardinality cap; retention 30 to 730 days; summary and top-N reports. |

## Routes added in this run

Staff (`console:website.manage`, plugin `core.rbac`; the database enforces the real role):
`/api/v1/site/forms` (GET, POST), `forms/versions/[id]/publish`, `forms/[id]/retire`, `campaigns`, `enquiries/report`, `enquiries/health`, `enquiries/requeue`, `enquiries/[id]`, `legacy-cutover` and `legacy-cutover/[id]/[action]`, `domains` (GET, POST), `domains/[id]` (DELETE), `domains/[id]/retry`, `domains/[id]/primary`, `domains/[id]/history`, `analytics/summary`, `analytics/top`, `analytics/settings` (GET, PUT).
Public: `/api/public/[tenantSlug]/forms/[formKey]` (GET, POST), `/api/public/[tenantSlug]/enquiry` (now through the durable path), `/api/public/[tenantSlug]/analytics` (POST, always 204).
Cron (bearer `CRON_SECRET`): `/api/cron/site-forms` (every 5 min), `/api/cron/site-domains` (every 5 min), `/api/cron/site-analytics` (daily); `/api/cron/site-schedule` from earlier work (every minute).

## Permissions

Principal (or super admin) only: publish a form version, register or remove a domain, make a domain primary, retry a domain, change analytics settings, run or cancel a legacy cutover, read a full submission (audited). Editors (principal, admin staff): save form drafts, manage campaigns, read lists, reports, domain status and analytics. Every function is `security definer` with `search_path = ''`, executable by `service_role` only; every table has row level security enabled and forced; anon and authenticated roles have no table or function access (OBSERVED in the DB tests).

## Test results (OBSERVED, final run)

- Migration replay on a fresh PostgreSQL 16: 67 migrations replayed, no error.
- Real-database suites, all passing: 2B, attachments and cutover, media closure, 2A.1, Module 1 core, forms and CRM, domains, analytics (about 460 checks across 8 files; counted from the test sources).
- Concurrency (`tests/db-real/concurrency.sh`): parallel publish, scheduler, circular and disclosure approval, asset completion/approval/withdrawal (5 rounds, no deadlock, no public row on a withdrawn asset), two schools racing for one domain name (exactly one holder), 20 parallel analytics hits (20 counted).
- Full `vitest`: 128 files, 2,046 tests, all passing (includes the migration guard for tenant isolation, forced RLS, tenant-leading indexes and the function revoke/grant pattern).
- `tsc --noEmit`: 0 errors. `eslint .`: 0 errors (13 older warnings in files this module did not touch).

## External dependencies (fail closed, documented)

| Dependency | State | Behaviour while missing |
|---|---|---|
| Module 4 (student consent) | not built | Identifiable student media cannot be published; the consent port returns "unavailable". |
| Module 30 (malware scanner) | not built | Uploads stay `scan pending`; nothing is promoted to public. |
| Module 37 (retention policy) | not built | Form answers get no automatic erase date (`purge_after` is set only by policy); analytics retention is the school's own 30 to 730 day setting. |
| Module 25 / 28 | not built | No effect on Module 1 behaviour. |
| Certificate provider (TLS) | no adapter | `unavailableTls`: a domain never becomes active; status shows `tls_provider_unavailable`. A deployment installs an adapter with `installTlsPort`. |
| DNS routing target | env `DOMAIN_CNAME_TARGET` and/or `DOMAIN_A_RECORDS` | Routing is "undeterminable", which never counts as a pass and never counts against an active domain. |
| CDN purge | optional (`CLOUDFLARE_*`) | Only the Next.js cache is refreshed. Purge is tested against a fake only (UNVERIFIED against the real service). |
| CAPTCHA or challenge | not built | Abuse control uses the honeypot, dwell time, link count and database rate limits. |

UNVERIFIED in this sandbox: real object storage and CDN behaviour, real DNS and certificate issuance, the production build (fonts cannot be fetched here), and real mail or CRM delivery beyond the event outbox.

## Open follow-ups (not publication bypasses)

1. Redirecting a school's secondary active domain to its primary: the decision function (`decideHost`) and the database lookup (`site_domain_resolve`) exist and are tested, but `proxy.ts` and the tenant store still resolve only the primary domain (they read `tenants.custom_domain`, which the lifecycle keeps equal to the primary active domain). Secondary domains are therefore not served at all (no duplicate content), instead of redirecting. Wiring the redirect into `proxy.ts` is a small edge change that needs the owner's yes.
2. Frontend consoles for domains, forms, analytics and cutover are out of scope for this backend module.

## Migration and cutover instructions (nothing has been applied)

1. Back up the production database first (`docs/backup.md` of the platform; the plan has no automatic backups).
2. Apply 063 to 071 in order. Each is additive; the guard test forbids editing an applied one. 070 adopts each school's existing verified domain as an active primary domain, and 069 backfills nothing destructive.
3. Set env names (values on the server only): `AUDIT_IP_HASH_SECRET` (already required), `DOMAIN_CNAME_TARGET` and/or `DOMAIN_A_RECORDS`, optional `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN`.
4. Schedule the three crons above (see `docs/DEPLOY_MILESWEB.md`).
5. Legacy public files: for each school the principal runs the cutover plan (`/api/v1/site/legacy-cutover`), reviews it, then executes. Roll back restores bytes only. Until a school is cut over, its legacy files are not shown as attachments.
6. Analytics stays off for every school until its principal turns it on.
7. Deploy only after the owner says yes (build for MilesWeb, owner pulls `prod-build`).

## Final SHA

Recorded in the commit message trail below and in the branch head at push time. See `git log -1 feat/m1-website-backend`.
