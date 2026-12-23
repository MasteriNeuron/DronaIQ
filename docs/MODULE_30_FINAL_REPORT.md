# Module 30: Integrations and External Services: Final Report

Branch `feat/m30-integrations-claude`, built on the M29 branch (`1678ea70`, which carries M26 to M29). Backend only; Gemini Neon builds the screens.
Not merged, not deployed, migration not applied to any hosted database. **No real provider was contacted at any point.** Every provider
reply in the tests comes from a mock in `lib/modules/integrations/mocks.ts`.

## 1. What this module is, and is not

M30 owns **reusable provider connectivity**: which external providers a school or campus has connected, their credentials, address and
webhook safety, rate limits and quotas, health and incidents, inbound and outbound webhooks, field mappings and background sync
scheduling. It does **not** decide what an event means or what to do about it.

| Concern | Owner | What M30 does about it |
| --- | --- | --- |
| Message delivery and its queue | M18 (`comms_outbox_enqueue_v1`) | Nothing. M18 providers stay in `comms_channel_configs`; the catalogue lists them as `managed_by_owner` and M30 refuses to create a second connection for them. |
| Workflow execution | M29 | Nothing. M30 emits `integration.*` events M29 can use as triggers; an external workflow action is "emit a `wf.*` event, subscribe to it". M29's dispatcher is untouched. |
| Payments and fees | M11 | Holds gateway credentials, verifies webhooks with M11's own verifier functions, fetches settlement rows. M11 still creates orders and settles. |
| Ledger posting | M12 | Nothing. |
| Documents and signing | M25 | Provides an implementation of M25's own `SignatureProvider` interface. M25 stays fail-closed until it chooses to use it. |
| Identity and permissions | M27 | Uses M27 membership and roles (`private.iam_actor`). No new permission. |
| Campus and trust | M28 | Uses campus scope (`private.campus_scope_state`, `campus_allows_user`). |

## 2. Reuse versus added

**Reused, not rebuilt:** `domain_events` and `emit_domain_event` (read with M30's own cursor), `tenant_memberships` and M27/M28 helpers,
`private.notify` for in-app incident alerts, `verifyRazorpaySignature` / `verifyCashfreeSignature` (M11) and `verifyMetaSignature` (M18) for
inbound schemes, `ApiError`, `tenantRoute`, `cronAuthorized`, the `call` RPC seam, the AES-256-GCM approach of `provider-crypto.ts`
(a new key and a stricter format; the AI key store is untouched).

**Added:** migration `20261226000170_integrations_m30.sql` (13 `int_*` tables, 44 public `int_*` functions, 13 private helpers) and
`lib/modules/integrations/` (`crypto`, `ssrf`, `webhook`, `mapping`, `catalogue`, `schemas`, `service`, `worker`, `inbound`, `adapters`, `mocks`, `http`),
29 route files under `app/api/v1/integrations/**`, the public receiver `app/api/integrations/hooks/[endpointId]`, and cron `app/api/cron/integrations`.

## 3. Rules the database enforces

* **Tables:** `int_connections`, `int_credentials`, `int_webhook_endpoints`, `int_inbound_events`, `int_subscriptions`, `int_deliveries`,
  `int_mappings`, `int_sync_jobs`, `int_sync_runs`, `int_usage`, `int_incidents`, `int_events`, `int_event_cursor`. All tenant scoped, RLS forced,
  no client privileges; every function is granted to `service_role` only. `int_events` is append-only (update, delete and truncate refused).
* **Who may configure:** `super_admin` and `principal` with no designation. **Who may look:** also `admin_staff`; the `accountant` sees only
  `payment_gateway` and `settlement` connections, never credentials or the audit log. A campus-scoped administrator only sees and changes
  connections of their own campuses and cannot create a school-wide one.
* **One connection** per provider, environment and campus (deactivated ones do not count). **Sandbox and production are separate connections.**
* **Production needs a second administrator.** Activating a production connection makes it `pending_approval`; someone else must approve. Approving
  your own returns `{denied: "self_approval"}` (HTTP 403) and writes a security audit event. Activation always needs an active credential and a
  successful test; changing the address or config of a working connection suspends it until it is tested again.
* **Credentials:** the server encrypts (AES-256-GCM, authenticated data = school, connection, kind). The database accepts only
  `v2.<keyid>.<iv>.<tag>.<ct>`, so plaintext cannot be stored. Rotating or revoking overwrites the old ciphertext with `redacted`. Only the service-only
  `int_credential_runtime_v1`, `int_endpoint_runtime_v1` and `int_delivery_claim_v1` return ciphertext; no route does. A secret is never in an API
  response, an audit row, a domain event or an error. Audit rows redact keys named like secrets in configs.
* **Rate and quota:** `int_consume_v1` is atomic: a per-minute rate and an India-time daily quota, both checked under row locks; nothing is counted when either refuses.
  Refusals are counted. Calls are counted once.
* **Health:** three consecutive failures mark a connection `down`, open one incident (a unique index allows one open per connection), emit
  `integration.health.down` and send an in-app alert to the administrators; the next success resolves it and emits `integration.health.recovered`.
* **Outbound:** a subscription needs a `webhook_secret` credential and a public https URL (no IP literal, no userinfo, no `localhost`). Event families
  `iam.*`, `dpdp.*`, `consent.*` and `integration.*` can never be sent out. Only the allowlisted `payload_fields` travel, inside
  `{id, type, occurred_at, data}`. A subscription only sees events created after it. Deliveries are claimed with `skip locked` leases; attempts count at claim;
  back-off doubles from one minute up to six hours (or the receiver's Retry-After); six attempts then a dead letter, which an administrator can requeue or discard with a reason.
* **Inbound:** a provider event id is recorded once; a replay only increments `duplicates`. Rejected calls are counted and audited at most once a minute per endpoint.
* **Mappings** are versioned and immutable. **Sync jobs** have a schedule (15 minutes to 30 days), a lease, a cursor, retry with back-off, and stop (`paused`, `integration.sync.dead`) after five failures.

## 4. Rules the TypeScript layer enforces

* **Address guard** (`ssrf.ts`): https only, no credentials in the address, standard port only, no IP literals or local names, every resolved address must be public
  (private, loopback, link-local, metadata `169.254.169.254`, carrier-grade, multicast and mapped IPv6 are refused), the host must be on the provider's allowlist
  for that environment, redirects are not followed, 10 second time limit, reply size capped. Sandbox connections may not use a production host.
* **Signatures** (`webhook.ts`): generic `X-DronaIQ-Signature: v1=hmac_sha256("<timestamp>.<raw body>")` with `X-DronaIQ-Timestamp` inside a window (default 5 minutes,
  30 to 900 s); `razorpay`, `cashfree` and `meta` reuse the owning modules' verifiers. The event id is taken only from the **signed body** (an unsigned header could be swapped to defeat replay protection).
* **Receiver order** (`inbound.ts`): size limit, find the endpoint (unknown, disabled or inactive: the same 404), decrypt, verify on the raw bytes, parse, rate limit, record once.
* **Mapping engine** (`mapping.ts`): fixed transforms only (`copy trim upper lower number boolean date_iso default map phone_in`); no expressions; `__proto__`, `constructor` and `prototype` refused.
* **Connection test:** the permission is checked in the database before any quota, credential or network use. Failures are recorded as failures; a reachability-only provider says so and does not claim its credentials were verified.

## 5. Provider catalogue and contracts

The catalogue is code (`catalogue.ts`), so a school cannot add a provider or widen an allowed host. `GET /api/v1/integrations/catalogue` returns it.
`custom_*` provider keys (kind `http_api` or `webhook_out`, owner M30) let a school connect its own API.

| Provider key | Owner | Status | Contract |
| --- | --- | --- | --- |
| `razorpay` | M11 | adapter_ready | Basic auth; hosts `api.razorpay.com`; probe `GET /v1/payments?count=1`; inbound scheme `razorpay` (M11's verifier). |
| `cashfree` | M11 | adapter_ready | `x-client-id` + `x-client-secret`; sandbox `sandbox.cashfree.com`, live `api.cashfree.com`; reachability test only; inbound scheme `cashfree`. |
| `settlement_bank` | M11 | contract_only | `GET /settlements?from=&to=` returns `{settlements:[{id, amount_minor, currency, settled_at, reference}]}`. Adapter `fetchSettlements`. |
| `msg91`, `meta_whatsapp`, `resend`, `web_push` | M18 | managed_by_owner | M18 sends through its outbox and `comms_channel_configs`. Not duplicated. |
| `gps_partner` | M15 | managed_by_owner | Positions arrive at `/api/integrations/gps/[tenantSlug]/ingest` with derived credentials. Not duplicated. |
| `object_storage` | M25 | managed_by_owner | M25's `DocumentStorage`. Not duplicated. |
| `esign_provider` | M25 | contract_only | `POST /sign {document_sha256, signer_ref, reason}` returns `{signature_id, signed_at, certificate_serial}`. `createConnectionSignatureProvider` implements M25's `SignatureProvider`; a mock answer is flagged `isMock: true`, `mock_local`. |
| `malware_scanner` | M1 | contract_only | `POST /scan {url}` returns `{status: clean\|infected\|error, findings[], scanned_at}`. Adapter `scanWebsite`. |
| `tls_monitor` | M1 | contract_only | `POST /tls/check {host}` returns `{valid, expires_at, issuer, days_left}`. Adapter `checkTls`. |
| `domain_verifier` | M1 | contract_only | `POST /domains/verify {domain, token}` returns `{verified, method, checked_at}`. Adapter `verifyDomain`. |
| `bgv_provider` | M14 | contract_only | `POST /checks` returns `{check_id, status}`; `GET /checks/{id}` returns `{status, result}`. Adapters `createBackgroundCheck`, `getBackgroundCheck`. M14 keeps the consent and the decision. |
| `generic_webhook_out` | M30 | adapter_ready | Signed delivery of school events to an https URL. |
| `generic_http` | M30 | adapter_ready | A school-owned API; reachability test. |

**Honest status of M1 and M14:** the repository had no implementation for website malware scanning, domain verification, TLS monitoring or background verification,
and no vendor is chosen. M30 fixes the request and reply contract and ships a mock that proves the contract. A real vendor needs a thin adapter that matches it.

## 6. API contract for Gemini Neon

All routes are under `/api/v1/integrations`, behind the school session. The route gate is the `invites:manage` permission (plugin `core.rbac`); the database then applies
the real role rules above. Request bodies are strict JSON objects: unknown fields are refused. The school and the person always come from the session, never from the body.
Replies are `Cache-Control: no-store`. Lists are bare JSON arrays or objects as noted.

| Method and path | Who | Body or query | Reply |
| --- | --- | --- | --- |
| `GET /catalogue`, `GET /catalogue/{key}` | staff | none | providers: `key, name, kind, owner_module, status, auth_types, inbound_scheme, hosts, test, operations, notes` |
| `GET /connections` | view | `kind, status, environment, owner_module` | connection list (no secrets) |
| `POST /connections` | configure | `provider_key, environment, label, campus_id?, base_url?, config?, rate_per_minute?, daily_quota?, kind?` (`kind` only for `custom_*`) | the connection, `status: draft` |
| `GET /connections/{id}` | view | none | connection plus `credentials[]` (kind, version, last4, status, expiry), `open_incident`, counts |
| `PATCH /connections/{id}` | configure | `label, base_url, config, rate_per_minute, daily_quota, expected_updated_at` | connection (suspended if address or config changed on a working one) |
| `POST /connections/{id}/status` | configure | `action: activate\|suspend\|resume\|deactivate`, `reason` (required for suspend and deactivate) | connection; production activation returns `pending_approval` |
| `POST /connections/{id}/decision` | second admin | `approve: boolean`, `note` (required to reject) | connection; `403` if you are the requester |
| `POST /connections/{id}/test` | configure | none | `{ok, latency_ms, http_status, note, mocked}`; `429` when the rate limit is reached |
| `GET/POST /connections/{id}/credentials` | view list / configure set | set: `kind: api_key\|oauth_token\|client_secret\|basic\|webhook_secret`, `secret`, `expires_at?` | credential status only: `kind, version, last4, status, expires_at`. **The secret is never returned.** |
| `POST /connections/{id}/credentials/revoke` | configure | `kind`, `reason` | credential status |
| `GET/POST /connections/{id}/endpoints` | view / configure | create: `scheme: hmac_sha256\|razorpay\|cashfree\|meta`, `event_types[]`, `tolerance_seconds` | the endpoint row (`id, scheme, event_types, tolerance_seconds, status`); its public receiver URL is `{site origin}/api/integrations/hooks/{id}`, built from the `id` |
| `GET /endpoints`, `POST /endpoints/{id}/status` | view / configure | `action: enable\|disable` | endpoint |
| `GET/POST /connections/{id}/subscriptions` | view / configure | create: `name, target_url, event_types[], payload_fields[], campus_id?` | subscription with pending count |
| `GET /subscriptions`, `POST /subscriptions/{id}/status` | view / configure | `action: pause\|resume\|delete` | subscription |
| `GET /deliveries` | view | `status, subscription_id, connection_id, from, to, limit, offset` | deliveries with attempts, last status, last error |
| `POST /deliveries/{id}/requeue`, `/discard` | configure | `reason` (3 to 300 chars) | delivery (dead letters only) |
| `GET /inbound` | view | `connection_id, status, from, to, limit, offset` | received events (no payload body) |
| `GET/POST /connections/{id}/mappings` | view / configure | `name, direction, rules[]` | new immutable version |
| `POST /mappings/preview` | configure | `rules[], sample` | `{ok, result}` or `{ok:false, field, error}`; nothing stored or sent |
| `GET /sync`, `GET/POST /connections/{id}/sync` | view / configure | `name, resource, direction, schedule_minutes?, mapping_name?, status` | sync jobs with last run |
| `POST /sync/{id}/run`, `GET /sync/{id}/runs` | configure / view | none | run queued / run history |
| `GET /health`, `GET /incidents`, `GET /usage?days=`, `GET /events` | view (`/events` configure only) | filters as listed in `schemas.ts` | health summary, incidents, per-connection usage (`calls, failures, throttled, rejected, avg_latency_ms, used_today, daily_quota`), audit history |

**Error codes:** `400 invalid_request` (shape), `401` (session), `403 forbidden` (role, campus, plugin, or `self_approval`), `404 not_found` (also for another school's id),
`409 conflict` (duplicate connection, wrong state, `managed_by_owner`, `no_test_operation`), `422 invalid_value` or `host_not_allowed`, `429 rate_limited` (with a retry time),
`500 server_error`. Messages never contain a secret or a database detail.

**Public receiver** `POST /api/integrations/hooks/{endpointId}`: no login, the signature is the authentication. `200 {received:true, duplicate?, ignored?}`, `401` bad, missing or stale signature,
`400` bad body or no event id, `404` unknown, disabled or inactive endpoint (one answer for all three), `413` over 256 KB, `429 + Retry-After`, `503` the secret cannot be read.

**Events M29 can trigger on:** `integration.inbound.received`, `integration.delivery.dead`, `integration.health.down`, `integration.health.recovered`, `integration.sync.dead`,
`integration.connection.status_changed`. Payloads carry ids and names only, never a provider payload or a secret.

**Cron** `GET /api/cron/integrations` every minute (`Authorization: Bearer <cron secret>`): ingest events, deliver, run due sync jobs, housekeeping. Safe to overlap.

## 7. Configuration

* `INTEGRATION_CREDENTIAL_KEY` (required to store any credential): 32 random bytes, base64. `INTEGRATION_CREDENTIAL_KEY_ID` (default `k1`).
  To change the key, put the old one in `INTEGRATION_CREDENTIAL_KEY_PREV` with `INTEGRATION_CREDENTIAL_KEY_PREV_ID`, set the new one as current, and re-enter credentials; remove the previous key afterwards.
  If a key is lost its credentials must be entered again. Keep an offline copy.
* Add the cron row from `docs/DEPLOY_MILESWEB.md`. The deployment's outbound firewall should also block private address ranges (second layer behind the address guard).

## 8. Test results

Synthetic data and mocks throughout. **A pass means the contract and the safety rules hold, not that a real vendor works.**

| Check | Result |
| --- | --- |
| PGlite migration replay and database rules (`tests/db/integrations-m30.test.ts`): registration, configuration, credential encryption, rotation and revocation, production second-admin approval, rate and quota, tenant and campus isolation, role limits, audit append-only and no secrets in it, no client access | PASS, 23 |
| Service, workers and receiver on PGlite with mocked providers (`tests/db/integrations-m30-service.test.ts`): server-side encryption, connection tests (good, outage, timeout, refusal, unsafe address), health and incident, M1, M11, M14, M25 contracts, signed delivery, retry, dead letter, permanent failure, lease expiry, unreadable credential, cron isolation, receiver (signature, replay, stale, size, rate limit, hidden endpoints, Razorpay scheme), M29 events, sync | PASS, 24 |
| Unit tests (`tests/unit/integrations-m30.test.ts`): crypto binding and key change, address guard, signatures and replay window, mapping engine, classification, catalogue honesty, strict schemas | PASS, 17 |
| Real PostgreSQL 17 on a local disposable server (`tests/db/integrations-m30-concurrency.pg.test.ts`), three runs: whole chain replays, tables and functions locked down, racing rate limit and quota never exceed, one claim per delivery, one record per replayed event, one decision, one active credential, one incident, school isolation | PASS, 8 each run |
| Security guards: 357 scoped tables (344 plus the 13 `int_*` tables) | PASS (416 in `tests/security`) |
| `tsc --noEmit`, ESLint on changed paths | PASS |
| `scripts/check-migration-versions.mjs`: 89 distinct versions | PASS |
| `next build` (with a worktree-only turbopack root, reverted afterwards) | PASS |
| Full suite | 5 failed, 3187 passed, 124 skipped. The 5 failures are the base's known ones (desk-modules SLA, hero-studio, site-nonce-navigation, 2 in site-phone-header), none in M30 code |
| M4, M17 and M21 adapters against seeded records | NOT RUN (not part of M30) |
| Any real provider (Razorpay, Cashfree, MSG91, Meta, Resend, any scanner, bank, e-sign or background-verification vendor) | EXTERNALLY UNVERIFIED |
| Hosted Supabase (migration applied, RLS in the hosted project, cron row, key) | EXTERNALLY UNVERIFIED |
| Real 429 / timeout behaviour of a real receiver or vendor | EXTERNALLY UNVERIFIED (mocked) |

Two defects found and fixed during this work, both worth knowing: a health record was counting a call on top of the rate limiter's own count (each provider call used two units of quota), and the
generic webhook scheme first read the event id from an unsigned header, which would have let a captured request be replayed under a new id (the id now comes from the signed body only).

## 9. Limits and remaining dependencies

* **No real vendor** exists for M1 (malware, domain, TLS) or M14 (background verification); contracts and mocks only. Choosing and contracting a vendor is a business decision.
* **M18 and M15 stay on their own configuration.** M30 documents their contracts and refuses to duplicate them. Moving M18 onto M30's credential store is a later, separate migration of that module.
* **The existing env-based webhooks** (`/api/webhooks/payments`, `/api/webhooks/whatsapp`) are not rewired; they keep working unchanged. School-level endpoints are an addition.
* **DNS rebinding:** the address guard resolves the name and checks every address, but the connection resolves again. The outbound firewall is the second layer.
* **Rate refusals while delivering** use up an attempt (attempts count at claim). With six attempts and back-off this is rare; a higher per-connection rate avoids it.
* **Sync handlers** are supplied by the owning module (`registerSyncHandler`). M30 ships none; a job with no handler fails honestly and goes dead after five failures.
* **Viewer roles at route level:** the route gate is `invites:manage`, so the accountant's payment-connection view works in the database but needs a finance-facing route (not built) to be reachable.
* **Inbound Meta subscription challenge** (`GET`) is M18's route; M30's `meta` scheme verifies POST signatures only.
* **Retention:** audit and delivery history are kept; usage counters older than a few days are purged by the sweep. A longer retention policy is a later decision.
