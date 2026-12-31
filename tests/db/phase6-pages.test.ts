import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import type { Rpc } from "@/lib/db/rpc";

const TA = "00000000-0000-4000-8000-0000000000a1", TB = "00000000-0000-4000-8000-0000000000b1";
const UP = "10000000-0000-4000-8000-000000000001", UT = "10000000-0000-4000-8000-000000000004";
const WA_TOKEN = "EAAGpagesecrettoken1234567890ZZZZ";

const st = vi.hoisted(() => ({
  userId: null as string | null, cookie: null as string | null, db: null as unknown, q: null as null | ((sql: string, p: unknown[]) => Promise<Record<string, unknown>[]>),
}));

class Redirect extends Error { constructor(public url: string) { super(`NEXT_REDIRECT:${url}`); } }
vi.mock("next/navigation", () => ({
  redirect: (u: string) => { throw new Redirect(u); }, notFound: () => { throw new Error("notFound"); },
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/admin", useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (k === "dq_admin_tenant" && st.cookie ? { value: st.cookie } : undefined) }), headers: async () => new Headers() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: async () => (st.userId ? { data: { user: { id: st.userId, email: "p@s.in" } }, error: null } : { data: { user: null }, error: { message: "no session" } }) } }) }));
// Chainable stand-in for any table the pages read besides memberships: every call returns the chain, awaiting it gives no rows.
const emptyChain: unknown = new Proxy(function () {}, {
  get: (_t, p) => (p === "then" ? (res: (v: unknown) => unknown) => res({ data: [], error: null, count: 0 }) : () => emptyChain),
  apply: () => emptyChain,
});
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => table === "tenant_memberships"
      ? { select: () => ({ eq: async (_c: string, uid: string) => ({ data: await st.q!(`select tenant_id, role::text role, status::text status from public.tenant_memberships where user_id=$1`, [uid]) }) }) }
      : emptyChain,
  }),
}));
vi.mock("@/lib/tenant/store", () => ({
  supabaseTenantStore: {
    findTenantById: async (id: string) => (await st.q!(`select id, name, slug, status::text status from public.tenants where id=$1`, [id]))[0] ?? null,
    listEntitlements: async (id: string) => (await st.q!(`select plugin_key, enabled, valid_until, plan_tier::text plan_tier, config from public.tenant_entitlements where tenant_id=$1`, [id])).map((r) => ({ tenantId: id, pluginKey: r.plugin_key, enabled: r.enabled, validUntil: r.valid_until ? new Date(r.valid_until as string) : null, planTier: r.plan_tier, config: r.config })),
  },
}));
vi.mock("@/lib/entitlements", async () => {
  const { EntitlementError } = await import("@/lib/entitlements/guard");
  return { EntitlementError, requirePlugin: async (t: string, p: string) => { if (!(await st.q!(`select 1 from public.tenant_entitlements where tenant_id=$1 and plugin_key=$2 and enabled`, [t, p])).length) throw new EntitlementError("plugin_not_entitled", p as never); } };
});
vi.mock("@/core/wiring", async () => {
  const { createAdminData } = await import("@/modules/admin/data");
  return { getAdminData: (t: string) => createAdminData(st.db as Rpc, t), getAdminCommands: () => { throw new Error("not used in page render"); } };
});

let db: PGlite;
const load = async (name: string) => {
  const page = (await import(`../../app/admin/(console)/${name}`)).default as (p: unknown) => Promise<React.ReactElement>;
  return () => page({ searchParams: Promise.resolve({}), params: Promise.resolve({}) });
};
const redirectOf = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { if (e instanceof Redirect) return e.url; throw e; } return null; };
const ROUTES: [string, string][] = [["page", "/admin"], ["fees/page", "/admin/fees"], ["admissions/page", "/admin/admissions"], ["compliance/page", "/admin/compliance"], ["integrations/page", "/admin/integrations"]];
const setPlugins = (t: string, keys: string[]) => db.exec(`update public.tenant_entitlements set enabled = plugin_key in (${keys.map((k) => `'${k}'`).join(",") || "''"}) where tenant_id='${t}'`);
const ALL = ["fee_recovery", "admission_crm", "cbse_disclosure", "dpdp_vault", "whatsapp_hub", "tally_connector", "attendance_adms", "transport_compliance", "principal_pulse"];

beforeAll(async () => {
  db = await createDb(); st.db = pgliteRpc(db);
  st.q = async (sql, p) => (await db.query(sql, p)).rows as Record<string, unknown>[];
  await db.exec(`
    insert into auth.users (id) values ('${UP}'), ('${UT}');
    insert into public.tenants (id, slug, board, name) values ('${TA}','school-a','CBSE','Drona Public School'), ('${TB}','school-b','CBSE','Other School');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}','${UP}','principal','active'), ('${TA}','${UT}','teacher','active');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, config) select '${TA}', k, true, '{"upi_vpa":"s@upi","payee_name":"School"}'::jsonb from unnest(array[${ALL.map((k) => `'${k}'`).join(",")}]) k;
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, guardian_name, guardian_phone) values ('20000000-0000-4000-8000-0000000000a1','${TA}','A1','Aarav Sharma','10','Rohit','+919876543210');
  `);
  const { createTokenVault, parseKeyring } = await import("@/modules/integrations/whatsapp/crypto");
  const enc = createTokenVault(parseKeyring(`1:${Buffer.alloc(32, 3).toString("base64")}`)).encrypt(TA, WA_TOKEN);
  await db.query(`select public.whatsapp_save_account($1,$2,$3,$4,$5,$6)`, [TA, "123456789", "987654321", "+91 98765 43210", enc.ciphertext, enc.keyVersion]);
});
afterAll(async () => { await db.close(); });
beforeEach(async () => { st.userId = UP; st.cookie = null; await setPlugins(TA, ALL); });

describe("unauthenticated and unauthorised requests never see a console page", () => {
  for (const [file, path] of ROUTES) {
    it(`${path} → /admin/login`, async () => {
      st.userId = null;
      const url = await redirectOf(async () => (await load(file))());
      expect(url).toBe(path === "/admin" ? "/admin/login" : `/admin/login?next=${encodeURIComponent(path)}`);
    });
  }
  it("a signed-in user with no admin membership is sent to login with no_access", async () => {
    st.userId = "10000000-0000-4000-8000-0000000000ee";
    expect(await redirectOf(async () => (await load("fees/page"))())).toBe("/admin/login?error=no_access");
  });
  it("a teacher is bounced from every module page back to the Command Centre", async () => {
    st.userId = UT;
    // compliance is duty-based (any signed-in staff may open it; the duty is checked in the database), so it is not role-gated here
    for (const [file, path] of ROUTES.slice(1).filter(([f]) => f !== "compliance/page")) expect(await redirectOf(async () => (await load(file))()), path).toBe("/admin?denied=1");
  });
  it("a cookie naming a school the user does not belong to cannot switch tenants", async () => {
    st.cookie = TB;
    const html = renderToStaticMarkup(await (await load("fees/page"))());
    expect(html).not.toContain("Other School");
  });
});

describe("entitlement gating renders a locked state, not data", () => {
  const cases: [string, string, string][] = [["fees/page", "fee_recovery", "locked-fee_recovery"], ["admissions/page", "admission_crm", "locked-admission_crm"]];
  for (const [file, plugin, testid] of cases) {
    it(`${plugin} off → ${testid}`, async () => {
      await setPlugins(TA, ALL.filter((p) => p !== plugin));
      const html = renderToStaticMarkup(await (await load(file))());
      expect(html).toContain(testid); expect(html).not.toContain("Aarav Sharma");
    });
    it(`${plugin} on → no locked state`, async () => {
      expect(renderToStaticMarkup(await (await load(file))())).not.toContain(testid);
    });
  }
  it("integrations with none of its plugins is locked (compliance is duty-based and is no longer locked by plugins)", async () => {
    await setPlugins(TA, ["fee_recovery"]);
    expect(renderToStaticMarkup(await (await load("compliance/page"))())).not.toContain("locked-");
    expect(renderToStaticMarkup(await (await load("integrations/page"))())).toContain("locked-whatsapp_hub");
  });
});

describe("secrets never reach client HTML or RSC props", () => {
  const walk = (v: unknown, seen = new WeakSet<object>()): string => {
    if (v === null || typeof v !== "object") return typeof v === "function" ? "" : String(v ?? "");
    if (seen.has(v)) return ""; seen.add(v);
    return Object.entries(v as Record<string, unknown>).filter(([k]) => k !== "_owner" && k !== "_store").map(([k, x]) => `${k}=${walk(x, seen)}`).join("|");
  };
  it("integrations page: no token, ciphertext, credential or key material anywhere", async () => {
    await db.query(`select public.adms_device_register($1,$2,$3,$4)`, [TA, "SN99887766", "Main gate", UP]);
    const tree = await (await load("integrations/page"))();
    const html = renderToStaticMarkup(tree), props = walk(tree);
    for (const blob of [html, props]) {
      expect(blob).not.toContain(WA_TOKEN); expect(blob).not.toContain("v1:"); expect(blob).not.toContain("dq1.");
      expect(blob).not.toMatch(/access_token|ciphertext|INTEGRATION_KEY_SECRET|WHATSAPP_TOKEN_KEYS|service_role/i);
    }
    expect(html).not.toMatch(/<input[^>]*name="token"[^>]*value=/);
  });
  it("every console page is free of credentials and service keys", async () => {
    for (const [file] of ROUTES) {
      const tree = await (await load(file))();
      for (const blob of [renderToStaticMarkup(tree), walk(tree)]) {
        expect(blob, file).not.toContain("dq1."); expect(blob, file).not.toContain(WA_TOKEN); expect(blob, file).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|eyJhbGciOi/);
      }
    }
  });
});
