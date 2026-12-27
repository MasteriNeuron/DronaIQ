/**
 * HQ school photo upload, end to end below the browser: the real route, the real asset service and the real database functions.
 * Storage and sign-in are recording fakes.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { buildProvisionPayload } from "@/lib/provisioning/provision";
import { demoCbseInput } from "@/lib/provisioning/demo";

const HQ = "20000000-0000-4000-8000-0000000000e1";
const HQ2 = "20000000-0000-4000-8000-0000000000e2";
const PRINCIPAL = "20000000-0000-4000-8000-0000000000e3";

const state = vi.hoisted(() => ({
  db: null as unknown as PGlite, user: "" as string, aal: { current: "aal1", next: "aal1" },
  files: new Map<string, Uint8Array>(), links: [] as string[],
}));

/** PostgREST-like rpc over PGlite, as service_role, with named arguments. */
async function rpc(fn: string, args: Record<string, unknown> = {}) {
  const keys = Object.keys(args);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
  try {
    const res = await as(state.db, { role: "service_role" }, () => state.db.query<{ r: unknown }>(sql, keys.map((k) => args[k] as never)));
    return { data: res.rows[0]?.r ?? null, error: null };
  } catch (e) {
    return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
  }
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user, email: "hq@example.test" } : null }, error: null }) } }) }));
vi.mock("@/lib/auth/session", () => ({ getAssuranceLevel: async () => state.aal }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc,
    from: (t: string) => ({ select: () => ({ eq: (c: string, v: string) => ({ maybeSingle: async () => ({ data: (await state.db.query(`select * from public.${t} where ${c} = $1`, [v])).rows[0] ?? null, error: null }) }) }) }),
  }),
}));
vi.mock("@/lib/storage/mediaProvider", () => ({
  getMediaProvider: () => ({
    presignUpload: async ({ tenantId, visibility }: { tenantId: string; visibility: string }) => {
      const key = `tenants/${tenantId}/${visibility}/${crypto.randomUUID()}.png`;
      return { key, url: `https://storage.example.test/${key}`, method: "PUT", headers: {} };
    },
    headObject: async ({ key }: { key: string }) => { const f = state.files.get(key); if (!f) throw new Error("missing"); return { size: f.length }; },
    readObject: async ({ key }: { key: string }) => state.files.get(key)!,
    presignRead: async ({ key }: { key: string }) => { state.links.push(key); return `https://storage.example.test/read/${key}`; },
  }),
}));

let tA = "", tB = "";
const png = () => { const b = new Uint8Array(40); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); const d = new DataView(b.buffer); d.setUint32(16, 800); d.setUint32(20, 600); return b; };
const headers = { "Content-Type": "application/json", Origin: "https://app.example.test", Host: "app.example.test", "Sec-Fetch-Site": "same-origin" };

async function begin(tenantId: string, body: Record<string, unknown> = { contentType: "image/png", size: 40 }, h: Record<string, string> = headers) {
  const { POST } = await import("@/app/api/v1/hq/schools/[tenantId]/site-media/route");
  return POST(new Request("https://app.example.test/x", { method: "POST", headers: h, body: JSON.stringify(body) }), { params: Promise.resolve({ tenantId }) });
}
async function view(tenantId: string, asset: string) {
  const { GET } = await import("@/app/api/v1/hq/schools/[tenantId]/site-media/route");
  return GET(new Request(`https://app.example.test/x?asset=${asset}`), { params: Promise.resolve({ tenantId }) });
}
const service = async () => (await import("@/lib/modules/site-assets/runtime")).createRuntimeAssetService();
const one = async <T>(sql: string, p: unknown[] = []) => (await state.db.query<T>(sql, p as never)).rows[0]!;

beforeAll(async () => {
  state.db = await createDb();
  const make = async (payload: unknown) => (await as(state.db, { role: "service_role" }, () => state.db.query<{ id: string }>(`select public.provision_tenant($1::jsonb) id`, [JSON.stringify(payload)]))).rows[0]!.id;
  tA = await make(buildProvisionPayload(demoCbseInput()));
  tB = await make(buildProvisionPayload({ slug: "other-school", name: "Other School", board: "ICSE", plugins: [], contact: { address: "Elsewhere" }, overrides: {} }));
  await state.db.exec(`
    insert into auth.users (id) values ('${HQ}'), ('${HQ2}'), ('${PRINCIPAL}');
    insert into public.platform_admins (user_id, email) values ('${HQ}', 'hq@example.test'), ('${HQ2}', 'hq2@example.test');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${tA}', '${PRINCIPAL}', 'principal', 'active');
  `);
}, 120_000);
afterAll(async () => { await state.db.close(); });
beforeEach(() => { state.user = HQ; state.aal = { current: "aal1", next: "aal1" }; });

async function upload(tenantId = tA) {
  const res = await begin(tenantId);
  expect(res.status).toBe(201);
  const out = (await res.json()) as { key: string; asset_id: string; visibility: string };
  state.files.set(out.key, png());
  return out;
}

describe("HQ school photo upload", () => {
  it("registers a private file for the school in the address, verifies it, and records who did it", async () => {
    const out = await upload();
    expect(out.visibility).toBe("private");
    expect(out.key.startsWith(`tenants/${tA}/private/`)).toBe(true);
    expect((await (await service()).completeUpload({ tenantId: tA, userId: HQ }, out.asset_id)).status).toBe("verified");
    expect(await one(`select tenant_id, uploaded_by, visibility, width, height from public.site_assets where id = $1`, [out.asset_id]))
      .toEqual({ tenant_id: tA, uploaded_by: HQ, visibility: "private", width: 800, height: 600 });
    const audit = await state.db.query<{ action: string }>(`select action from public.dpdp_audit_logs where resource_id = $1 and actor_user_id = $2 order by action`, [out.asset_id, HQ]);
    expect(audit.rows.map((r) => r.action)).toEqual(["hq.site_asset_uploaded", "hq.site_asset_verified"]);
  });

  it("stays off the website until the school's principal approves it", async () => {
    const out = await upload();
    const svc = await service();
    await svc.completeUpload({ tenantId: tA, userId: HQ }, out.asset_id);
    const add = (p: boolean) => rpc("hq_add_media", { p_actor: HQ, p_tenant_id: tA, p_asset_id: out.asset_id, p_album: "", p_caption: "", p_alt: "School gate", p_public: p });
    expect((await add(true)).error?.code).toBe("55000");
    expect((await add(false)).error).toBeNull();
    // HQ cannot approve: only the school can.
    expect(await denied(svc.approve({ tenantId: tA, userId: HQ }, out.asset_id))).toBe("42501");
    await svc.updateMeta({ tenantId: tA, userId: PRINCIPAL }, out.asset_id, "School gate", null);
    await svc.submit({ tenantId: tA, userId: PRINCIPAL }, out.asset_id);
    await svc.approve({ tenantId: tA, userId: PRINCIPAL }, out.asset_id);
    expect((await one<{ visibility: string }>(`select visibility from public.site_assets where id = $1`, [out.asset_id])).visibility).toBe("approved_public");
  });

  it("opens its own private upload through a short link and records the look; another person or school gets nothing", async () => {
    const out = await upload();
    state.links.length = 0;
    const res = await view(tA, out.asset_id);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`https://storage.example.test/read/${out.key}`);
    expect((await one<{ n: number }>(`select count(*)::int n from public.dpdp_audit_logs where resource_id = $1 and action = 'hq.site_asset_viewed'`, [out.asset_id])).n).toBe(1);
    expect((await view(tB, out.asset_id)).status).toBe(404);
    state.user = HQ2;
    expect((await view(tA, out.asset_id)).status).toBe(404);
    expect(state.links).toEqual([out.key]);
  });

  it("does not let HQ verify a file the school uploaded, or say that no students are shown", async () => {
    const svc = await service();
    const school = await svc.beginUpload({ tenantId: tA, userId: PRINCIPAL }, { category: "gallery", filename: "a.png", mime: "image/png", size: 40 });
    state.files.set(school.key, png());
    expect(await denied(svc.completeUpload({ tenantId: tA, userId: HQ }, school.asset_id))).toBe("42501");
    const mine = await upload();
    const declare = (contains: boolean) => rpc("site_asset_declare_students", { p_actor: HQ, p_tenant: tA, p_asset: mine.asset_id, p_contains: contains });
    expect((await declare(true)).error).toBeNull();
    expect((await declare(false)).error?.code).toBe("42501");
  });

  it("refuses the wrong content, the wrong size and a missing file, and a retry with the right bytes succeeds", async () => {
    const svc = await service();
    const out = await upload();
    const complete = async () => (await svc.completeUpload({ tenantId: tA, userId: HQ }, out.asset_id)).status;
    state.files.delete(out.key);
    expect(await complete()).toBe("failed");
    state.files.set(out.key, new Uint8Array(40).fill(60)); // not an image
    expect(await complete()).toBe("failed");
    state.files.set(out.key, png().slice(0, 30));
    expect(await complete()).toBe("failed");
    state.files.set(out.key, png());
    expect(await complete()).toBe("verified");
  });

  it("refuses bad types, oversize files and cross-site requests", async () => {
    expect((await begin(tA, { contentType: "image/svg+xml", size: 40 })).status).toBe(400);
    expect((await begin(tA, { contentType: "image/png", size: 9 * 1024 * 1024 })).status).toBe(400);
    expect((await begin(tA, undefined, { ...headers, Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await begin("not-a-school")).status).toBe(400);
  });

  it("needs the HQ permission, the second factor when one is set up, and a school that is not suspended", async () => {
    state.user = PRINCIPAL;
    expect((await begin(tA)).status).toBe(404);
    state.user = "";
    expect((await begin(tA)).status).toBe(404);
    state.user = HQ;
    state.aal = { current: "aal1", next: "aal2" };
    expect((await begin(tA)).status).toBe(403);
    state.aal = { current: "aal2", next: "aal2" };
    expect((await begin(tA)).status).toBe(201);
    await state.db.query(`update public.tenants set status = 'suspended' where id = $1`, [tB]);
    expect((await begin(tB)).status).toBeGreaterThanOrEqual(400);
    expect((await one<{ n: number }>(`select count(*)::int n from public.site_assets where tenant_id = $1`, [tB])).n).toBe(0);
  });
});
