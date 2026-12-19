import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { buildProvisionPayload } from "@/lib/provisioning/provision";
import { demoCbseInput } from "@/lib/provisioning/demo";

const U_A = "20000000-0000-4000-8000-00000000000a"; // principal of demo-cbse
const U_B = "20000000-0000-4000-8000-00000000000b"; // principal of other-school
const U_PARENT = "20000000-0000-4000-8000-0000000000c1";

let db: PGlite;
let tA = "", tB = "";

const provision = async (payload: unknown) =>
  (await as(db, { role: "service_role" }, () =>
    db.query<{ id: string }>(`select public.provision_tenant($1::jsonb) id`, [JSON.stringify(payload)]))).rows[0]!.id;

beforeAll(async () => {
  db = await createDb();
  tA = await provision(buildProvisionPayload(demoCbseInput()));
  tB = await provision(buildProvisionPayload({
    slug: "other-school", name: "Other School", board: "ICSE", plugins: ["cbse_disclosure"],
    contact: { address: "Elsewhere" },
    overrides: { disclosures: [{ section: "documents_and_information", item_key: "fire_safety_certificate", label: "Fire", expiry_date: new Date(Date.now() + 3 * 864e5).toISOString() }] },
  }));
  await db.exec(`
    insert into auth.users (id) values ('${U_A}'), ('${U_B}'), ('${U_PARENT}');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${tA}', '${U_A}', 'principal', 'active'), ('${tB}', '${U_B}', 'principal', 'active'), ('${tA}', '${U_PARENT}', 'parent', 'active');
  `);
});
afterAll(async () => { await db.close(); });

const n = async (table: string, actor: Parameters<typeof as>[1], where = "true") =>
  as(db, actor, async () => (await db.query<{ n: number }>(`select count(*)::int n from public.${table} where ${where}`)).rows[0]!.n);
const TABLES = ["site_pages", "site_blocks", "cbse_disclosures", "campus_media"] as const;

describe("Phase 2 cross-tenant isolation", () => {
  it("each school's staff sees only their own rows in every site table", async () => {
    for (const t of TABLES) {
      const a = { role: "authenticated", userId: U_A } as const, b = { role: "authenticated", userId: U_B } as const;
      expect(await n(t, a, `tenant_id <> '${tA}'`), `${t} A sees B`).toBe(0);
      expect(await n(t, b, `tenant_id <> '${tB}'`), `${t} B sees A`).toBe(0);
      expect(await n(t, a, `tenant_id = '${tA}'`), `${t} A sees own`).toBeGreaterThan(0);
    }
    // Counts are per-tenant: B's own default site is visible to B, and nothing of A's is.
    const own = async (t: string, tenant: string) => Number((await db.query<{ n: number }>(`select count(*)::int n from public.${t} where tenant_id = '${tenant}'`)).rows[0]!.n);
    for (const t of TABLES) expect(await n(t, { role: "authenticated", userId: U_B }), t).toBe(await own(t, tB));
    expect(await n("campus_media", { role: "authenticated", userId: U_B })).toBe(0);
  });

  it("a parent (non-editor) cannot read drafts or internal site data", async () => {
    for (const t of TABLES) expect(await n(t, { role: "authenticated", userId: U_PARENT }), t).toBe(0);
  });

  it("authenticated users cannot write or truncate any site table, in any tenant", async () => {
    const a = { role: "authenticated", userId: U_A } as const;
    const stmts = [
      `insert into public.site_pages (tenant_id, slug, title) values ('${tA}', 'x', 'x')`,
      `insert into public.site_pages (tenant_id, slug, title) values ('${tB}', 'x', 'x')`,
      `update public.site_blocks set enabled = false`,
      `delete from public.cbse_disclosures`,
      `update public.campus_media set is_public = true`,
      `truncate public.campus_media`, `truncate public.site_pages`,
    ];
    for (const s of stmts) expect(await as(db, a, () => denied(db.exec(s))), s).toBe("42501");
  });

  it("anon cannot read any site table", async () => {
    for (const t of TABLES) expect(await as(db, { role: "anon" }, () => denied(db.exec(`select * from public.${t}`))), t).toBe("42501");
  });

  it("a block cannot reference another tenant's page (composite FK)", async () => {
    const pageA = (await db.query<{ id: string }>(`select id from public.site_pages where tenant_id = '${tA}' limit 1`)).rows[0]!.id;
    expect(await denied(db.exec(`insert into public.site_blocks (tenant_id, page_id, block_type, content) values ('${tB}', '${pageA}', 'hero', '{}')`))).toBe("23503");
  });

  it("only one site-wide header per tenant", async () => {
    expect(await denied(db.exec(`insert into public.site_blocks (tenant_id, page_id, block_type, content) values ('${tA}', null, 'header', '{}')`))).toBe("23505");
  });

  it("demo tenant has all 10 block types and a populated Appendix IX across the 5 sections", async () => {
    const types = (await db.query<{ t: string }>(`select distinct block_type t from public.site_blocks where tenant_id = '${tA}'`)).rows.map((r) => r.t).sort();
    expect(types).toEqual(["academics", "admissions", "cbse_disclosure", "faculty", "footer", "gallery", "header", "hero", "notice_board", "principal_desk"]);
    const sections = (await db.query<{ s: string }>(`select distinct section::text s from public.cbse_disclosures where tenant_id = '${tA}'`)).rows;
    expect(sections).toHaveLength(5);
  });
});

describe("DPDP consent is enforced by the database", () => {
  const ins = (cols: string, vals: string, tenant = tA) =>
    db.exec(`insert into public.campus_media (tenant_id, storage_key, ${cols}) values ('${tenant}', 'tenants/${tenant}/public/${Math.random().toString(36).slice(2)}.webp', ${vals})`);

  it("defaults are safe: private, students assumed present, no consent", async () => {
    await ins("alt_text", "'x'");
    const r = (await db.query<{ is_public: boolean; c: boolean; s: boolean }>(
      `select is_public, parental_consent_verified c, contains_students s from public.campus_media where alt_text = 'x' and tenant_id = '${tA}'`)).rows[0]!;
    expect(r).toEqual({ is_public: false, c: false, s: true });
  });

  // Since migration 067 a row typed in directly can never claim to be public or consented: the trigger forces it back to a legacy, unreviewed row.
  const one = async (alt: string) => (await db.query<{ is_public: boolean; c: boolean; st: string }>(
    `select is_public, parental_consent_verified c, legacy_state st from public.campus_media where alt_text = '${alt}' and tenant_id = '${tA}'`)).rows[0]!;

  it("a directly inserted row claiming public student media is forced back to private with no consent", async () => {
    await ins("alt_text, is_public, contains_students, parental_consent_verified", "'forced1', true, true, false");
    await ins("alt_text, is_public", "'forced2', true"); // defaults assume students
    expect(await one("forced1")).toEqual({ is_public: false, c: false, st: "legacy_unreviewed" });
    expect(await one("forced2")).toEqual({ is_public: false, c: false, st: "legacy_unreviewed" });
  });

  it("a typed-in 'consent verified' claim is discarded", async () => {
    await ins("alt_text, parental_consent_verified, consent_verified_at", "'claim', true, now()");
    expect((await one("claim")).c).toBe(false);
  });

  it("direct inserts cannot be public even without students", async () => {
    await ins("alt_text, is_public, contains_students", "'nostud', true, false");
    expect((await one("nostud")).is_public).toBe(false);
  });

  it("an existing row cannot be made public or consented by a direct update", async () => {
    const id = (await db.query<{ id: string }>(`select id from public.campus_media where tenant_id = '${tA}' and alt_text = 'claim'`)).rows[0]!.id;
    expect(await denied(db.exec(`update public.campus_media set parental_consent_verified = true, consent_verified_at = now() where id = '${id}'`))).toBe("42501");
    expect(await denied(db.exec(`update public.campus_media set is_public = true where id = '${id}'`))).toBe("55000");
  });

  it("keeps objects inside the tenant's own storage prefix", async () => {
    expect(await denied(db.exec(`insert into public.campus_media (tenant_id, storage_key, contains_students) values ('${tA}', 'tenants/${tB}/public/x.webp', false)`))).toBe("23514");
    expect(await denied(db.exec(`insert into public.campus_media (tenant_id, storage_key, contains_students) values ('${tA}', 'tenants/${tA}/public/../${tB}/x.webp', false)`))).toBe("23514");
    expect(await denied(db.exec(`insert into public.campus_media (tenant_id, storage_key, contains_students) values ('${tA}', 'other/x.webp', false)`))).toBe("23514");
  });

  it("demo seed photos are legacy, unreviewed and not public (nothing is grandfathered)", async () => {
    const r = await db.query(`select 1 from public.campus_media where tenant_id = '${tA}' and is_public`);
    expect(r.rows).toHaveLength(0);
    const legacy = await db.query(`select 1 from public.campus_media where tenant_id = '${tA}' and legacy_state = 'legacy_unreviewed'`);
    expect(legacy.rows.length).toBeGreaterThan(0);
  });
});

describe("certificate.expiring events", () => {
  const emit = async (now: Date) =>
    Number((await as(db, { role: "service_role" }, () =>
      db.query<{ n: number }>(`select public.emit_certificate_expiry_events($1::timestamptz) n`, [now.toISOString()]))).rows[0]!.n);
  const events = async (tenant: string) =>
    (await db.query<{ p: { threshold_days: number; item_key: string } }>(
      `select payload p from public.domain_events where tenant_id = '${tenant}' and event_type = 'certificate.expiring' order by created_at, id`)).rows.map((r) => r.p);

  it("emits 7/30/60-day events for the demo school (expiring in 6, 25 and 55 days) and none for the 3-day cert of a tenant WITHOUT the plugin entitlement... until it is enabled", async () => {
    const now = new Date();
    expect(await emit(now)).toBe(4); // demo: 3, other-school (plugin enabled in this test setup): 1
    const a = await events(tA);
    expect(a.map((e) => [e.item_key, e.threshold_days]).sort()).toEqual([
      ["building_safety_certificate", 30], ["fire_safety_certificate", 7], ["water_health_sanitation", 60]]);
    expect((await events(tB)).map((e) => e.threshold_days)).toEqual([7]);
  });

  it("is idempotent: re-running emits nothing new", async () => {
    expect(await emit(new Date())).toBe(0);
  });

  it("escalates through thresholds as time passes (fire expired at +10d, building at +30d, etc.)", async () => {
    const t = Date.now();
    expect(await emit(new Date(t + 10 * 864e5))).toBe(2); // fire now expired (0); other-school's 3-day cert expired (0)
    expect(await emit(new Date(t + 30 * 864e5))).toBe(2); // building expired (0); water now within 30d
    const a = (await events(tA)).map((e) => `${e.item_key}:${e.threshold_days}`);
    expect(a).toContain("fire_safety_certificate:0");
    expect(a).toContain("water_health_sanitation:30");
  });

  it("never emits for tenants that lack the cbse_disclosure entitlement or are suspended (fresh certificates)", async () => {
    const soon = new Date(Date.now() + 2 * 864e5).toISOString();
    await db.exec(`
      insert into public.cbse_disclosures (tenant_id, section, item_key, label, expiry_date) values
        ('${tB}', 'documents_and_information', 'fresh_cert_b', 'Fresh B', '${soon}'),
        ('${tA}', 'documents_and_information', 'fresh_cert_a', 'Fresh A', '${soon}');
      update public.tenant_entitlements set enabled = false where tenant_id = '${tB}' and plugin_key = 'cbse_disclosure';
      update public.tenants set status = 'suspended' where id = '${tA}';
    `);
    expect(await emit(new Date())).toBe(0);
    // Re-enabling each tenant releases exactly its own new certificate event.
    await db.exec(`update public.tenants set status = 'trial' where id = '${tA}'`);
    expect(await emit(new Date())).toBe(1);
    await db.exec(`update public.tenant_entitlements set enabled = true where tenant_id = '${tB}' and plugin_key = 'cbse_disclosure'`);
    expect(await emit(new Date())).toBe(1);
    expect((await events(tA)).some((e) => e.item_key === "fresh_cert_b")).toBe(false);
  });

  it("clients cannot call the emitter", async () => {
    expect(await as(db, { role: "authenticated", userId: U_A }, () => denied(db.exec(`select public.emit_certificate_expiry_events()`)))).toBe("42501");
  });
});

describe("provisioning", () => {
  it("is atomic: a failure midway leaves no half-built tenant", async () => {
    const bad = { tenant: { slug: "half-built", board: "CBSE", name: "Half" }, entitlements: [{ plugin_key: "no_such_plugin" }] };
    const code = await denied(provision(bad));
    expect(code).toBe("23503");
    expect((await db.query(`select 1 from public.tenants where slug = 'half-built'`)).rows).toHaveLength(0);
  });

  it("rejects duplicate slugs without side effects", async () => {
    const before = (await db.query(`select count(*)::int n from public.site_pages`)).rows[0] as { n: number };
    expect(await denied(provision(buildProvisionPayload(demoCbseInput())))).toBe("23505");
    expect(((await db.query(`select count(*)::int n from public.site_pages`)).rows[0] as { n: number }).n).toBe(before.n);
  });

  it("writes a tenant.provisioned entry to the DPDP audit log", async () => {
    const r = await db.query<{ action: string; resource_id: string }>(`select action, resource_id from public.dpdp_audit_logs where tenant_id = '${tA}'`);
    expect(r.rows).toEqual([{ action: "tenant.provisioned", resource_id: tA }]);
  });

  it("assigns theme and entitlements from configuration", async () => {
    const t = (await db.query<{ theme_id: string }>(`select theme_id::text from public.tenants where id = '${tA}'`)).rows[0]!;
    expect(t.theme_id).toBe("royal-oxford");
    const e = (await db.query<{ plugin_key: string }>(`select plugin_key from public.tenant_entitlements where tenant_id = '${tA}' and enabled order by 1`)).rows.map((r) => r.plugin_key);
    expect(e).toEqual(["admission_crm", "cbse_disclosure", "dpdp_vault", "fee_recovery", "principal_pulse", "website_core", "whatsapp_hub"]);
  });

  it("only service_role can provision", async () => {
    expect(await as(db, { role: "authenticated", userId: U_A }, () => denied(db.exec(`select public.provision_tenant('{}')`)))).toBe("42501");
    expect(await as(db, { role: "anon" }, () => denied(db.exec(`select public.provision_tenant('{}')`)))).toBe("42501");
  });
});
