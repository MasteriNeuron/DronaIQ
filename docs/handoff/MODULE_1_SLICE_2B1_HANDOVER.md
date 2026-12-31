# Module 1, Slice 2B.1: legacy media publication bypass closure and security reconciliation

Branch `feat/m1-website-backend`. **Base commit `6b17c9c`** (Slice 2B). **Final commit:** the commit that adds this file
(a file cannot contain its own hash; `git log -1 --format=%H` on the branch, and the owner message, give the exact SHA).
Local only. Nothing pushed, no pull request, no migration applied to any real database, no production access, no frontend change.
Migration `20261219000067_media_publication_closure.sql` is **not applied anywhere** (it replays cleanly on a real local PostgreSQL 16).

Placement note: `CLAUDE.md` asks for no new one-off handover files; this brief explicitly names this file, so it lives in
`docs/handoff/` and is linked from `HANDOFF.md` and `docs/handoff/websites.md`.

Evidence labels: OBSERVED (seen in code or run here), INFERRED, MISSING, PARTIAL, UNVERIFIED.

## 1. Legacy publication path inventory (before any change; OBSERVED in code at `6b17c9c`)

| # | Path | What it let a signed-in school editor do | Now |
|---|---|---|---|
| 1 | `POST /api/media/upload-url` | Client chose `visibility: "public"` or `"private"`; public gave a signed PUT into `tenants/<id>/public/` (served by the CDN). Staff of any role passing `authorizeMediaStaff`. | `public` refused with `403 public_upload_not_allowed`. `private` kept (CardsDesk uses it); school from the session; any other body field ignored; unknown visibility is 400. |
| 2 | `POST /api/admin/site-media` (gallery photo, logo) | Hard-coded public upload link. | Registers a **private** `gallery` asset through the lifecycle (`beginUpload`), returns `{key, url, method, headers, asset_id, visibility:"private"}`. Client path, URL, visibility and tenant ignored. |
| 3 | `POST /api/admin/upload-url` (Appendix IX PDF) | Hard-coded public PDF upload. Public disclosure documents are only shown when `document_url` is `https://`, so these objects had no public use and were pure exposure. | Registers a **private** `disclosure_document` asset. |
| 4 | `POST /api/v1/hq/media/upload-url` (platform admin) | Public upload link into any school's folder. | Retired: `410 public_upload_not_allowed`, documented in the route. Platform admins cannot register assets (`can_edit_school_site` excludes them), so there is no private equivalent. |
| 5 | `school_add_media`, `school_update_media`, `hq_add_media`, `hq_update_media` | Accepted caller-asserted `p_consent`, `p_contains_students`, `p_key`, `p_public`. A typed checkbox made student photos public. | Dropped and replaced (same names, new shapes): they take an **asset id**, derive students/consent/key from the asset record, and cannot publish unless the asset is approved, copied and (for students) consent-verified. |
| 6 | `school_set_logo` | Any key under the school's `public/` folder. | Only the reviewed public copy of an approved, copied image asset (`55000`); bad or foreign keys `22023`. |
| 7 | Direct writes to `campus_media` (PostgREST roles, service role, seed SQL) | `is_public`, `parental_consent_verified` could be set directly; only a CHECK tied the two together, and the consent flag was a self-assertion. | `BEFORE INSERT/UPDATE` trigger: see section 3. |
| 8 | Demo and provisioning seed (`20261128000010_provision_tenant.sql`) | Inserted public, consented rows. | Coerced by the trigger to non-public legacy rows. Demo galleries are empty until real assets are approved. |
| 9 | Public readers | `getPublicMedia` selected `campus_media where is_public`. Objects already in `public/` are served by the CDN whatever the database says. | Reader uses `site_public_gallery`. Existing public objects: see sections 3 and 9. |

Not changed (in scope to report, not to rebuild): announcement attachments (`lib/public-site/data.ts publicAttachmentLinks`) serve any key under the school's public folder without a registry lookup. See section 11.

## 2. `campus_media` findings (OBSERVED)

- Columns `contains_students` (default true) and `parental_consent_verified` (default false) with CHECKs `campus_media_public_requires_consent`
  and `consent_verified_at` required when verified. **The flag had no authority behind it**: it was set from a form checkbox by the caller.
- No link to `site_assets`, so none of the lifecycle (approval, scan state, withdrawal, retention) applied to gallery rows.
- Meaning now: the legacy boolean is **never proof**. Migration 067 clears every `parental_consent_verified`, `consent_verified_by`, `consent_verified_at`
  (nothing deleted), sets `is_public = false` on every legacy row that shows (or may show) students, and audits per school (`site.media_legacy_unpublished`).
  Authoritative consent comes only from `site_assets.consent_state = 'verified'` with a reference, written by the Module 4 port.
- **Module 4 dependency is unavailable** (`unavailableConsent` port). No API was invented. Identifiable student media therefore **fails closed**: it cannot become public.
- Non-student gallery functionality is preserved through lifecycle assets (approve, copy, publish).

## 3. All changes

Migration 067 (`supabase/migrations/20261219000067_media_publication_closure.sql`):
- `campus_media`: `asset_id` (composite FK `(tenant_id, asset_id)` to `site_assets`), `legacy_state` (`legacy_unreviewed`, `classified_no_students`, `secured`, `linked_asset`), `classified_by/at`, `secured_at`, `consent_ref`; constraints `campus_media_link_state`, `campus_media_classified_audited`, `campus_media_secured_not_public`; unique `(tenant_id, asset_id)`.
- `private.campus_media_guard()` trigger (every writer, including the service role): link immutable; unlinked inserts coerced to non-public, no consent, `legacy_unreviewed`; unlinked updates refuse consent false to true (`42501`), publication false to true (`55000`), invalid state changes, and reclassifying student rows; linked rows take students, consent and key **from the asset**, read with `for share` so a concurrent withdrawal is waited for; a row cannot become public unless the asset is approved, copied, not infected and (students) consent-verified.
- `private.campus_media_follow_asset()` trigger on `site_assets`: when an asset is withdrawn, rejected, archived, deleted or its consent is withdrawn, linked rows are taken down in the same transaction and a `website.gallery.changed` event is emitted (idempotent key).
- `private.site_asset_gallery_ok`, `site_public_gallery(tenant)` (assets: only when ok; legacy rows: only when a principal classified them `classified_no_students`).
- Principal-only (`private.site_can_approve`): `site_media_legacy_report`, `site_media_legacy_classify` (a human classification, not consent), `site_media_legacy_secure` (marks rows secured and emits `website.media.legacy_secure_requested` with the public keys, idempotent).
- `site_asset_declare_students(actor, tenant, asset, boolean)`: an editor can say YES (puts the asset behind the consent gate); only a principal can say NO; not while public.
- `school_set_logo` guard (section 1 row 6).
- Lock order is **asset first, row second** in `site_media_update`, so a withdrawal racing an edit waits instead of deadlocking (found and fixed in this slice, section 7).

Code:
- `app/api/media/upload-url/route.ts`, `app/api/admin/site-media/route.ts`, `app/api/admin/upload-url/route.ts`, `app/api/v1/hq/media/upload-url/route.ts`: section 1.
- `lib/modules/site-assets/legacy-upload.ts` (new): `registerPrivateUpload`, `resolveAssetByKey` (refuses other schools, traversal, double slashes, over-long keys, URLs), documented refusal body.
- `app/admin/(console)/website/content/actions.ts`, `app/hq/schools/[id]/website/actions.ts`: add/update/logo go through asset ids; the consent checkbox is gone from the action contracts; `55000` is shown as "public only after the principal approves it".
- `lib/site/repository.ts`: `getPublicMedia` reads `site_public_gallery`; failure returns an empty gallery.
- `lib/storage/mediaProvider.ts` `moveToPrivate`, `ports.ts`/`storage.ts` pass-through, `events.ts` handlers for `website.gallery.changed` and `website.media.legacy_secure_requested`; `service.ts` returns `key` from `beginUpload`.
- Tests updated where they asserted the old behaviour: `tests/db/site-isolation.test.ts`, `tests/hq-site-editor.test.ts`, `tests/school-site-editor.test.ts`, `tests/unit/site-assets.test.ts` (fake port).

**No frontend component was changed** (`PhotoLibrary`, `LogoUpload`, `PdfUpload` untouched). Consequences until a UI slice: the upload still works and returns a private key; adding a photo creates a gallery item that is not public until approved (the success message says so); the consent checkbox in the form is ignored; setting a logo is refused until its asset is approved; the PDF upload no longer yields a public URL (it never had a public use).

## 4. Migration inventory

| Migration | State |
|---|---|
| 063 to 066 | local, unapplied (earlier slices) |
| **067** `media_publication_closure` | local, **unapplied**. Edited in place only because it is unapplied. No new table; RLS unchanged; existing policies untouched; static `revoke ... from public, anon, authenticated` and `grant ... to service_role` lines for every new function (the migrations guard test passes). Back up before applying. |

## 5. RLS and authorization evidence (real PostgreSQL 16, `tests/db-real/module1-media-closure.sql`)

OBSERVED passing: anon and authenticated cannot call the gallery readers or writers (`42501`); a teacher cannot add, classify or secure; an editor cannot classify, secure or say "no students"; a principal of school B cannot read, link or secure school A's assets or rows; a user who edits two schools cannot link school A's asset into school B (`P0404`); school B's public gallery shows nothing of A; no service-role bypass is used anywhere (the trigger binds the service role too). Audit rows exist for add, update, classify and secure (`public.dpdp_audit_logs`). Deletion and retention paths of 066 are untouched (`school_delete_media`/`hq_delete_media` unchanged).

## 6. Consent enforcement evidence

Real PostgreSQL: direct insert or update claiming public, consented or "no students" is coerced or refused; legacy rows are not grandfathered (all unpublished and unconsented after replay); a student asset with consent missing or `source_unavailable` cannot be linked public; with `verified` plus a reference it can; consent withdrawal later takes the row down in the same transaction and emits one `website.gallery.changed` event; a stale save after withdrawal is refused. **Verified consent from a real source is UNVERIFIED**: the Module 4 adapter does not exist, so only the database behaviour with a recorded consent state was tested.

## 7. Direct storage URL, cache and rollback findings

- Before approval there is no public key and no copy: the gallery projection has no URL for the asset (tested in the DB), and the copy handler writes only after approval.
- After approval and copy the asset is served by the projection; after withdrawal, rejection, archive, delete or consent withdrawal it stops being served in the same transaction (DB tested).
- Withdrawal events delete the public copy and purge that URL; `website.gallery.changed` refreshes the home and gallery pages; the secure event moves legacy public objects to `private/` (copy, then delete; repeatable) and purges each URL. All of this is **mock tested** (fake storage, fake cache, fake purge hook): `tests/unit/media-closure.test.ts`.
- Stale page revisions: publishing a revision that names an asset is refused unless the asset is public and copied (2B), and gallery rows are filtered at read time, so restoring an old revision cannot bring back a withdrawn asset (DB tested in 2B plus the gallery projection here).
- **UNVERIFIED locally:** a real S3/CDN. Nothing here proves that a real CDN stops serving a purged URL, that the real bucket accepts the server-side copy/delete, or that an object already cached at the edge disappears. The purge hook is exercised only against a fake, and no purge is claimed to work against a real adapter.

## 8. Test results

Real PostgreSQL 16 (`bash tests/db-real/run.sh m1_test`, replays all migrations then every `tests/db-real/*.sql`): **266 PASS notices, no FAIL or ERROR**, every suite prints its "ALL ... PASSED" line (including `ALL MEDIA CLOSURE DB TESTS PASSED`).

Required test coverage:
1. Legacy route selecting public storage: `tests/unit/media-closure.test.ts` (403, storage never called). MOCKED session/storage.
2. Legacy route injecting a public URL or path: same file (body fields ignored; `beginUpload` sees only allowed fields). MOCKED.
3. Unauthorized direct DB publication: DB suite sections 1, 2 and 8 (real PostgreSQL), plus `tests/db/site-isolation.test.ts` (PGlite).
4. Direct storage URL before approval: DB suite section 3 (no public key, not in the projection); the object itself is UNVERIFIED (no real storage).
5. Public access after approval: DB suite sections 3 and 7 (lifecycle add, approve, copy, publish; re-approval).
6. Consent-missing student media: DB suite section 4.
7. Consent withdrawal revocation: DB suite section 5 (including the single event and the stale save).
8. Existing `campus_media` gallery visibility: DB suite section 2 (legacy rows hidden until a principal classifies them) and section 9 and the isolation test.
9. Cross-tenant: DB suite sections 8 and 10 and `resolveAssetByKey` unit test.
10. Public asset cache invalidation: `tests/unit/media-closure.test.ts` event handlers. MOCKED cache and purge.
11. Rollback to revisions with withdrawn assets: 2B suite (revision publish refuses non-public assets) plus the gallery projection and DB suite section 6 (asset withdrawal and deletion).
12. Regression of private/public workflows: the whole 2B asset suite still passes unchanged; `/api/media/upload-url` private path unit tested.

Concurrency (`bash tests/db-real/concurrency.sh m1_t2`, parallel `psql` sessions on real PostgreSQL): five rounds of `school_update_media(public=true)` against `site_asset_withdraw` on the same asset: **public rows on a withdrawn asset 0, served 0, withdrawal completed (not aborted) in every round**; plus a separate 25-round diagnostic run with the same result. **A real defect was found and fixed here**: the first version deadlocked occasionally (media row locked first, asset second, versus withdrawal asset first, rows second). Safety held (the withdrawal aborted, nothing was exposed that was not already approved) but a withdrawal must not fail, so `site_media_update` now locks the asset first. The earlier "0/0" report in this slice did not check that the withdrawal had completed; the script now prints the asset state.

Static checks: `tsc --noEmit` clean, eslint on the whole repo 0 errors and 13 warnings (the same 13 as before this slice). Full vitest: **124 files, 1,992 tests passed** (previous baseline 123 files, 1,974 tests; this slice added 1 file and 18 tests, and updated 3 tests that asserted the old public-upload behaviour). Production build: UNVERIFIED (Google Fonts is blocked in this sandbox).

## 9. Existing public objects (not silently grandfathered)

Rows: all unpublished by the migration. Objects: files already in `tenants/<id>/public/` stay world-readable at their CDN URL until a principal runs `site_media_legacy_secure` (which emits the move event). No automatic production storage change is made by the migration. This is deliberate and is the main operational step after deploy: **run the report and secure per school, then confirm the move events were processed.**

## 10. Unresolved external integrations

Module 4 consent adapter (MISSING), Module 30 malware scanner (MISSING; assets stay `pending`), Module 37 retention, Module 25 vault, a real CDN purge adapter (PARTIAL: Cloudflare purge hook exists, untested against Cloudflare).

## 11. Remaining security limitations

1. Legacy public objects remain world-readable until secured (section 9).
2. Announcement attachments and any previously approved disclosure/attachment keys uploaded through the old routes are not lifecycle-registered; `publicAttachmentLinks` serves any key under the school's public folder without a registry check. Proposed for a later slice.
3. Consent is unverifiable until Module 4 exists, so student photos cannot be public at all.
4. Platform admins cannot upload for a school any more (by design); a UI for HQ is a later slice.
5. The unchanged frontend components still show a consent checkbox that is ignored.
6. An editor can declare "students shown"; only a principal can declare "no students", but that declaration is a human assertion, not proof (recorded in the asset history).
7. Server-side file content is checked by the 2B pipeline (type, size, dimensions, sniffing); no malware scan, no EXIF stripping.

## 12. Exact changed files (relative to `6b17c9c`)

New: `supabase/migrations/20261219000067_media_publication_closure.sql`, `lib/modules/site-assets/legacy-upload.ts`, `tests/db-real/module1-media-closure.sql`, `tests/unit/media-closure.test.ts`, `docs/handoff/MODULE_1_SLICE_2B1_HANDOVER.md`.
Modified: `app/admin/(console)/website/content/actions.ts`, `app/api/admin/site-media/route.ts`, `app/api/admin/upload-url/route.ts`, `app/api/media/upload-url/route.ts`, `app/api/v1/hq/media/upload-url/route.ts`, `app/hq/schools/[id]/website/actions.ts`, `lib/modules/site-assets/{events,ports,service,storage}.ts`, `lib/site/repository.ts`, `lib/storage/mediaProvider.ts`, `tests/db-real/concurrency.sh`, `tests/db/site-isolation.test.ts`, `tests/hq-site-editor.test.ts`, `tests/school-site-editor.test.ts`, `tests/unit/site-assets.test.ts`, `HANDOFF.md`, `docs/handoff/websites.md`.

Module 1 is **not** declared complete. Next planned slice is 2C (versioned enquiry forms); it has not been started.
