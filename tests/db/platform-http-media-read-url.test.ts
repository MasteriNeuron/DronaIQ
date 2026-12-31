/**
 * Assurance: /api/media/read-url signs any private key of the school for office staff. A Module 25 key is visible inside every signed link, so without a
 * guard an old link to a restricted document could be re-signed after access ended, outside the Module 25 decision and its access log.
 * Real: the route, the storage key policy and URL signing (offline), the SQL. Replaced: the staff sign-in check and the Supabase client. Synthetic data only.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb } from "./harness";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { setHttpDb } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/media/access", async () => { const { T: t } = await import("./multicampus-fixture"); return { authorizeMediaStaff: async () => ({ ok: true, tenantId: t.A }) }; });
vi.mock("@/lib/storage/mediaProvider", async (orig) => {
  const real = await orig<typeof import("@/lib/storage/mediaProvider")>();
  const media = real.createMediaProvider({ endpoint: "https://storage.invalid", region: "auto", bucket: "synthetic", accessKeyId: "synthetic", secretAccessKey: "synthetic" });
  return { ...real, getMediaProvider: () => media };
});

const A = T.A;
let db: PGlite;
let GET: (r: Request) => Promise<Response>;
const docKey = `tenants/${A}/private/assurance-restricted.pdf`;
const otherKey = `tenants/${A}/private/assurance-card-photo.jpg`;
const read = (key: string) => GET(new Request(`http://localhost/api/media/read-url?key=${encodeURIComponent(key)}`));

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); await seedMulticampus(db);
  const d = (await db.query<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, created_by) values ('${A}', 'Synthetic restricted sheet', 'general', 'office', '${U.pA}') returning id`)).rows[0]!.id;
  await db.exec(`insert into public.document_versions (tenant_id, document_id, version_no, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, status, uploaded_by, confirmed_at)
    values ('${A}', '${d}', 1, 'local_mock', '${docKey}', 'application/pdf', 100, '${"c".repeat(64)}', 'active', '${U.pA}', now())`);
  ({ GET } = await import("@/app/api/media/read-url/route"));
}, 600_000);

describe("the media read-URL route", () => {
  it("refuses a Module 25 document key, whoever asks", async () => {
    const r = await read(docKey);
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain("assurance-restricted");
  });
  it("still signs a private object that Module 25 does not manage", async () => {
    const r = await read(otherKey);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { url: string }).url).toContain("assurance-card-photo.jpg");
  });
  it("still refuses another school's key", async () => {
    expect((await read(`tenants/${T.B}/private/x.pdf`)).status).toBe(403);
  });
});

describe("the key lookup", () => {
  it("cannot be called by a signed-in or anonymous database user", async () => {
    for (const role of ["anon", "authenticated"] as const)
      await expect(as(db, { role, userId: U.pA }, () => db.query(`select public.docs_storage_key_managed_v1('${A}', '${docKey}')`))).rejects.toThrow(/permission denied/);
  });
});
