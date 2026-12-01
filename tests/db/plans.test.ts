import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { applyMigration, as, createDb, denied } from "./harness";
import { buildProvisionPayload } from "@/lib/provisioning/provision";
import { OnboardingSchema, onboardingToProvision } from "@/lib/onboarding/input";
import { PLAN_IDS, pluginsFor, SELLABLE_ADDONS } from "@/lib/plans/catalog";

const MIGRATION = "20261201000045_plans_and_sellable_intelligence.sql";
const FOUNDER = "40000000-0000-4000-8000-000000000001";
const OWNER = "40000000-0000-4000-8000-000000000002";
const OWNER2 = "40000000-0000-4000-8000-000000000003";
const NEW_KEYS = ["school_erp", "ai_suite", "ops_intelligence", "finance_intelligence", "academic_intelligence"];
let db: PGlite;
const svc = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);
const call = (sql: string, p: unknown[] = []) => svc(() => db.query(sql, p));
const enabled = async (t: string) => ((await call(`select plugin_key k from public.tenant_entitlements where tenant_id=$1 and enabled order by 1`, [t])).rows as { k: string }[]).map((r) => r.k);
const onboard = (user: string, slug: string, board: "CBSE" | "ICSE" = "CBSE") => svc(async () => {
  const i = OnboardingSchema.parse({ schoolName: `School ${slug}`, city: "Lucknow", state: "Uttar Pradesh", board, strength: "300-700", slug, themeId: "linear-slate" });
  const payload = buildProvisionPayload(onboardingToProvision(i, { id: user, fullName: "A Principal" }));
  return (await db.query<{ id: string }>(`select public.onboard_school($1::uuid, $2::jsonb) id`, [user, JSON.stringify(payload)])).rows[0]!.id;
});

let oldSchool = "";
beforeAll(async () => {
  // a school that existed before plans: set up on the schema as it was, then migration 045 runs
  db = await createDb({ before: MIGRATION });
  await db.exec(`insert into auth.users (id) values ('${FOUNDER}'), ('${OWNER}'), ('${OWNER2}');
                 insert into public.platform_admins (user_id, email) values ('${FOUNDER}', 'founder@dronaiq.in');`);
  const t = await call(`insert into public.tenants (slug, name, board, status) values ('old-school', 'Old School', 'CBSE', 'active') returning id`);
  oldSchool = (t.rows[0] as { id: string }).id;
  await call(`insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier) values ($1, 'website_core', true, 'pro'), ($1, 'fee_recovery', true, 'pro')`, [oldSchool]);
  await applyMigration(db, MIGRATION);
  for (const f of (await import("./harness")).migrationFiles().filter((n) => n > MIGRATION)) await applyMigration(db, f);
});
afterAll(async () => { await db.close(); });

describe("plans (migration 045)", () => {
  it("a school that existed before plans keeps everything: the ERP and the intelligence layer are switched on, with no end date", async () => {
    const on = await enabled(oldSchool);
    for (const k of NEW_KEYS) expect(on, k).toContain(k);
    const ends = (await call(`select count(*)::int n from public.tenant_entitlements where tenant_id=$1 and plugin_key = any($2) and valid_until is not null`, [oldSchool, NEW_KEYS])).rows[0] as { n: number };
    expect(ends.n).toBe(0);
  });

  it("a new self-serve school tries the Growth bundle (Appendix IX only for CBSE)", async () => {
    const cbse = await onboard(OWNER, "sunrise-lko");
    expect(await enabled(cbse)).toEqual([...pluginsFor("growth", "CBSE")].sort());
    const icse = await onboard(OWNER2, "green-icse", "ICSE");
    expect(await enabled(icse)).not.toContain("cbse_disclosure");
    expect(await enabled(icse)).toContain("school_erp");
  });

  it("only a platform admin can apply a plan, and only a known plan with known add-ons", async () => {
    expect(await denied(call(`select public.hq_apply_plan($1, $2, 'growth', $3)`, [OWNER, oldSchool, pluginsFor("growth")]))).toBe("42501");
    expect(await denied(call(`select public.hq_apply_plan($1, $2, 'platinum', $3)`, [FOUNDER, oldSchool, pluginsFor("growth")]))).toBe("22023");
    expect(await denied(call(`select public.hq_apply_plan($1, $2, 'growth', $3)`, [FOUNDER, oldSchool, ["school_erp", "made_up"]]))).toBe("22023");
    for (const role of ["anon", "authenticated"] as const) {
      expect(await denied(as(db, { role, userId: FOUNDER }, () => db.query(`select public.hq_apply_plan($1, $2, 'growth', $3)`, [FOUNDER, oldSchool, pluginsFor("growth")])))).toBe("42501");
    }
  });

  it("applying a plan switches on exactly its add-ons and switches the other paid ones off; upgrading adds the rest", async () => {
    await call(`select public.hq_apply_plan($1, $2, 'website', $3)`, [FOUNDER, oldSchool, pluginsFor("website", "CBSE")]);
    expect(await enabled(oldSchool)).toEqual([...pluginsFor("website", "CBSE")].sort());
    expect((await call(`select plan from public.tenants where id=$1`, [oldSchool])).rows[0]).toEqual({ plan: "website" });
    await call(`select public.hq_apply_plan($1, $2, 'scholar_pro', $3)`, [FOUNDER, oldSchool, pluginsFor("scholar_pro", "CBSE")]);
    expect(await enabled(oldSchool)).toEqual([...pluginsFor("scholar_pro", "CBSE")].sort());
    const audit = (await call(`select action from public.dpdp_audit_logs where tenant_id=$1 and action='hq.plan_applied'`, [oldSchool])).rows;
    expect(audit).toHaveLength(2);
  });

  it("HQ can switch any sellable add-on on its own, but never the website itself", async () => {
    await call(`select public.hq_apply_plan($1, $2, 'foundation', $3)`, [FOUNDER, oldSchool, pluginsFor("foundation", "CBSE")]);
    for (const k of SELLABLE_ADDONS) await call(`select public.hq_set_plugin($1, $2, $3, true)`, [FOUNDER, oldSchool, k]);
    expect(await enabled(oldSchool)).toEqual(expect.arrayContaining([...SELLABLE_ADDONS]));
    expect(await denied(call(`select public.hq_set_plugin($1, $2, 'website_core', false)`, [FOUNDER, oldSchool]))).toBe("22023");
  });

  it("every plan id is accepted by the database and the HQ list shows the plan", async () => {
    for (const p of PLAN_IDS) await call(`update public.tenants set plan=$1 where id=$2`, [p, oldSchool]);
    expect(await denied(call(`update public.tenants set plan='gold' where id=$1`, [oldSchool]))).toBe("23514");
    const s = (await call(`select public.hq_schools('old-school') s`)).rows[0] as { s: { plan: string }[] };
    expect(s.s[0]!.plan).toBe("enterprise");
  });
});
