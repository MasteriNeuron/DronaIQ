import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { buildProvisionPayload } from "@/lib/provisioning/provision";
import { OnboardingSchema, onboardingToProvision } from "@/lib/onboarding/input";

const FOUNDER = "30000000-0000-4000-8000-000000000001";
const BUYER = "30000000-0000-4000-8000-000000000002";
const BUYER2 = "30000000-0000-4000-8000-000000000003";
let db: PGlite;

const svc = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);
const onboard = (user: string, slug: string, board: "CBSE" | "ICSE" = "CBSE") => svc(async () => {
  const i = OnboardingSchema.parse({ schoolName: `School ${slug}`, city: "Pune", state: "Maharashtra", board, strength: "300-700", slug, themeId: "linear-slate" });
  const payload = buildProvisionPayload(onboardingToProvision(i, { id: user, fullName: "A Principal", phone: "+919876543210" }));
  return (await db.query<{ id: string }>(`select public.onboard_school($1::uuid, $2::jsonb) id`, [user, JSON.stringify(payload)])).rows[0]!.id;
});

beforeAll(async () => {
  db = await createDb();
  await db.exec(`insert into auth.users (id) values ('${FOUNDER}'), ('${BUYER}'), ('${BUYER2}');
                 insert into public.platform_admins (user_id, email) values ('${FOUNDER}', 'founder@dronaiq.in');`);
});
afterAll(async () => { await db.close(); });

describe("platform_admins", () => {
  it("is unreadable and unwritable for anon and authenticated, readable by service_role", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      expect(await denied(as(db, { role, userId: FOUNDER }, () => db.query(`select * from public.platform_admins`)))).toBe("42501");
      expect(await denied(as(db, { role, userId: BUYER }, () => db.query(`insert into public.platform_admins (user_id, email) values ('${BUYER}', 'x@y.in')`)))).toBe("42501");
    }
    expect((await svc(() => db.query(`select 1 from public.platform_admins`))).rows).toHaveLength(1);
  });
  it("hq RPCs are not callable by API roles", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      expect(await denied(as(db, { role, userId: FOUNDER }, () => db.query(`select public.hq_overview()`)))).toBe("42501");
      expect(await denied(as(db, { role, userId: FOUNDER }, () => db.query(`select public.is_platform_admin('${FOUNDER}')`)))).toBe("42501");
    }
  });
  it("is_platform_admin is true only for the registered founder", async () => {
    const q = (id: string) => svc(async () => (await db.query<{ v: boolean }>(`select public.is_platform_admin('${id}') v`)).rows[0]!.v);
    expect(await q(FOUNDER)).toBe(true); expect(await q(BUYER)).toBe(false);
  });
});

describe("onboard_school", () => {
  let tenant = "";
  it("creates the tenant, the flagship site, a 14-day trial and the principal membership in one call", async () => {
    tenant = await onboard(BUYER, "sunrise-pune");
    const t = (await svc(() => db.query<{ status: string; theme_id: string; slug: string }>(`select status, theme_id, slug from public.tenants where id='${tenant}'`))).rows[0]!;
    expect(t).toMatchObject({ status: "trial", theme_id: "linear-slate", slug: "sunrise-pune" });
    const m = (await svc(() => db.query<{ role: string; status: string }>(`select role, status from public.tenant_memberships where tenant_id='${tenant}' and user_id='${BUYER}'`))).rows;
    expect(m).toEqual([{ role: "principal", status: "active" }]);
    const blocks = (await svc(() => db.query<{ block_type: string }>(`select block_type from public.site_blocks where tenant_id='${tenant}'`))).rows.map((r) => r.block_type).sort();
    expect(blocks).toEqual(["academics", "admissions", "cbse_disclosure", "faculty", "footer", "gallery", "header", "hero", "notice_board", "principal_desk"]);
    const e = (await svc(() => db.query<{ n: number; d: number }>(`select count(*)::int n, round(extract(epoch from (max(valid_until) - now())) / 86400)::int d from public.tenant_entitlements where tenant_id='${tenant}' and valid_until is not null`))).rows[0]!;
    expect(e.n).toBeGreaterThan(0); expect(e.d).toBe(14);
    const disc = (await svc(() => db.query<{ n: number }>(`select count(*)::int n from public.cbse_disclosures where tenant_id='${tenant}'`))).rows[0]!.n;
    expect(disc).toBeGreaterThan(10);
  });
  it("one school per account, and a duplicate subdomain is refused atomically", async () => {
    expect(await denied(onboard(BUYER, "second-school"))).toBe("P0409");
    expect(await denied(onboard(BUYER2, "sunrise-pune"))).toBe("23505");
    const leftover = (await svc(() => db.query<{ n: number }>(`select count(*)::int n from public.tenant_memberships where user_id='${BUYER2}'`))).rows[0]!.n;
    expect(leftover).toBe(0);
  });
  it("ICSE schools get no CBSE disclosure block", async () => {
    const t = await onboard(BUYER2, "icse-school", "ICSE");
    const n = (await svc(() => db.query<{ n: number }>(`select count(*)::int n from public.site_blocks where tenant_id='${t}' and block_type='cbse_disclosure'`))).rows[0]!.n;
    expect(n).toBe(0);
  });
});

describe("HQ operations", () => {
  let t = "";
  beforeAll(async () => { t = (await svc(() => db.query<{ id: string }>(`select id from public.tenants where slug='sunrise-pune'`))).rows[0]!.id; });
  const call = (sql: string) => svc(() => db.query(sql));

  it("a non-admin actor is refused by every mutating RPC", async () => {
    for (const sql of [
      `select public.hq_set_tenant_status('${BUYER}', '${t}', 'active')`,
      `select public.hq_extend_trial('${BUYER}', '${t}', 7)`,
      `select public.hq_set_plugin('${BUYER}', '${t}', 'fee_recovery', true)`,
      `select * from public.hq_credit_wallet('${BUYER}', '${t}', 100, 'UTR123456', 'x')`,
    ]) expect(await denied(call(sql)), sql).toBe("42501");
  });
  it("sets status, extends the trial and toggles only the five paid plugins", async () => {
    await call(`select public.hq_set_tenant_status('${FOUNDER}', '${t}', 'active')`);
    expect((await call(`select status from public.tenants where id='${t}'`)).rows[0]).toMatchObject({ status: "active" });
    const before = (await call(`select max(valid_until) v from public.tenant_entitlements where tenant_id='${t}'`)).rows[0] as { v: Date };
    await call(`select public.hq_extend_trial('${FOUNDER}', '${t}', 30)`);
    const after = (await call(`select max(valid_until) v from public.tenant_entitlements where tenant_id='${t}'`)).rows[0] as { v: Date };
    expect(after.v.getTime() - before.v.getTime()).toBeGreaterThan(29 * 864e5);
    await call(`select public.hq_set_plugin('${FOUNDER}', '${t}', 'fee_recovery', true)`);
    expect((await call(`select enabled from public.tenant_entitlements where tenant_id='${t}' and plugin_key='fee_recovery'`)).rows[0]).toMatchObject({ enabled: true });
    expect(await denied(call(`select public.hq_set_plugin('${FOUNDER}', '${t}', 'website_core', false)`))).toBe("22023");
    expect(await denied(call(`select public.hq_set_tenant_status('${FOUNDER}', '${t}', 'banana')`))).toBe("22023");
  });
  it("credits the WhatsApp wallet once per UTR and writes audit rows", async () => {
    const credit = async (utr: string) => (await call(`select * from public.hq_credit_wallet('${FOUNDER}', '${t}', 500, '${utr}', 'top-up')`)).rows[0] as { balance_after: number | string; replayed: boolean };
    const a = await credit("UTR-0001-ABC"); expect(Number(a.balance_after)).toBe(500); expect(a.replayed).toBe(false);
    const b = await credit("utr-0001-abc"); expect(Number(b.balance_after)).toBe(500); expect(b.replayed).toBe(true);
    expect(await denied(call(`select * from public.hq_credit_wallet('${FOUNDER}', '${t}', 5, 'abc', 'x')`))).toBe("22023");
    const audit = (await call(`select action from public.dpdp_audit_logs where tenant_id='${t}' and action like 'hq.%'`)).rows.map((r) => (r as { action: string }).action);
    expect(audit).toEqual(expect.arrayContaining(["hq.status_set", "hq.trial_extended", "hq.plugin_set", "hq.wallet_credited"]));
  });
  it("overview and directory report the school", async () => {
    const o = (await call(`select public.hq_overview() o`)).rows[0] as { o: { active: number; trial: number } };
    expect(o.o.active).toBeGreaterThanOrEqual(1);
    const s = (await call(`select public.hq_schools('sunrise') s`)).rows[0] as { s: { slug: string; wa_balance: number }[] };
    expect(s.s[0]).toMatchObject({ slug: "sunrise-pune" }); expect(Number(s.s[0]!.wa_balance)).toBe(500);
    expect(((await call(`select public.hq_schools('zzzz-none') s`)).rows[0] as { s: unknown[] }).s).toEqual([]);
  });
});
