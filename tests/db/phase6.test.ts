import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createAdminData } from "@/modules/admin/data";
import { createAdminCommands } from "@/modules/admin/commands";
import { createCredentialHandler } from "@/modules/admin/credentialRoute";
import { createActionRunner } from "@/lib/admin/runner";
import { resolveAdminAccess, type AdminContext } from "@/lib/admin/access";
import { EntitlementError } from "@/lib/entitlements/guard";
import { createFeeService } from "@/modules/fee-recovery/service";
import { createCrmService } from "@/modules/admission-crm/service";
import { createVaultService } from "@/modules/dpdp-vault/service";
import { createTokenVault, parseKeyring } from "@/modules/integrations/whatsapp/crypto";
import type { PluginKey } from "@/lib/plugins/keys";
import type { AdminRole } from "@/lib/admin/roles";

const MASTER = "m".repeat(48);
const KEYRING = `1:${Buffer.alloc(32, 7).toString("base64")}`;
const TOKEN = "EAAGsecretwhatsapptoken1234567890ABCDEF";
const TA = "00000000-0000-4000-8000-0000000000a1", TB = "00000000-0000-4000-8000-0000000000b1";
const U = { principal: "10000000-0000-4000-8000-000000000001", trustee: "10000000-0000-4000-8000-000000000002", staff: "10000000-0000-4000-8000-000000000003", teacher: "10000000-0000-4000-8000-000000000004", parent: "10000000-0000-4000-8000-000000000005", bPrincipal: "10000000-0000-4000-8000-0000000000b1" };
const SA = "20000000-0000-4000-8000-0000000000a1", SB = "20000000-0000-4000-8000-0000000000b1";
const ALL: PluginKey[] = ["fee_recovery", "admission_crm", "cbse_disclosure", "dpdp_vault", "whatsapp_hub", "tally_connector", "attendance_adms", "transport_compliance", "principal_pulse"];

let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const requirePlugin = async (tenantId: string, plugin: PluginKey) => {
  if (!(await q(`select 1 from public.tenant_entitlements where tenant_id=$1 and plugin_key=$2 and enabled`, [tenantId, plugin])).length) throw new EntitlementError("plugin_not_entitled", plugin);
};
const commands = () => createAdminCommands({ db: rpc, fees: createFeeService({ db: rpc, requirePlugin }), crm: createCrmService({ db: rpc, requirePlugin }), dpdp: createVaultService({ db: rpc, requirePlugin }), masterSecret: MASTER, tokenVault: () => createTokenVault(parseKeyring(KEYRING)) });
const ctx = (role: AdminRole, tenantId = TA, userId = U.principal): AdminContext => ({ userId, email: null, tenantId, tenantName: "S", tenantSlug: "s", role, active: new Set(ALL) });
const runner = (c: AdminContext | null) => createActionRunner({ getContext: async () => c, requirePlugin });
const handler = (c: AdminContext | null) => createCredentialHandler({ run: runner(c), commands });
const same = { origin: "https://app.dronaiq.in", host: "app.dronaiq.in" };
const req = (c: AdminContext | null, body: unknown, headers: Record<string, string> = same, method = "POST") => handler(c)({ method, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, body });
const today = new Date().toISOString().slice(0, 10);
const A = (userId = U.principal) => ({ tenantId: TA, userId });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  const users = Object.values(U).map((u) => `('${u}')`).join(",");
  await db.exec(`
    insert into auth.users (id) values ${users};
    insert into public.tenants (id, slug, board, name) values ('${TA}','school-a','CBSE','School A'), ('${TB}','school-b','CBSE','School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}','${U.principal}','principal','active'), ('${TA}','${U.trustee}','trustee','active'), ('${TA}','${U.staff}','admin_staff','active'), ('${TA}','${U.teacher}','teacher','active'),
      ('${TA}','${U.parent}','parent','active'), ('${TB}','${U.bPrincipal}','principal','active');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, config)
      select '${TA}', k, true, case when k='fee_recovery' then '{"upi_vpa":"school@upi","payee_name":"School A"}'::jsonb else '{}'::jsonb end from unnest(array[${ALL.map((p) => `'${p}'`).join(",")}]) k;
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${TB}','fee_recovery',true), ('${TB}','admission_crm',true);
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, guardian_name, guardian_phone) values
      ('${SA}','${TA}','A001','Aarav Sharma','10','Rohit','+919876543210'), ('${SB}','${TB}','B001','Other Kid','5','Neha','+919811111111');
    insert into public.admission_leads (tenant_id, parent_name, phone, child_name, class_applying) values ('${TB}','B Parent','+919822222222','B Child','1');
  `);
});
afterAll(async () => { await db.close(); });

describe("read model: tenant isolation and entitlement gating", () => {
  it("each tenant sees only its own rows through every admin_* function", async () => {
    const a = createAdminData(rpc, TA), b = createAdminData(rpc, TB);
    expect((await a.leads()).length).toBe(0);
    expect((await b.leads()).map((l) => l.parent_name)).toEqual(["B Parent"]);
    const feesA = JSON.stringify(await a.fees("all", today)), feesB = JSON.stringify(await b.fees("all", today));
    expect(feesA).not.toContain("Other Kid"); expect(feesB).not.toContain("Aarav");
    const dpdpA = JSON.stringify(await a.dpdp(today));
    expect(dpdpA).toContain("Aarav"); expect(dpdpA).not.toContain("Other Kid");
  });
  it("returns null (not an error) for sections the school has not bought", async () => {
    const b = createAdminData(rpc, TB);
    expect(await b.tally()).toBeNull(); expect(await b.cbse(today)).toBeNull(); expect(await b.dpdp(today)).toBeNull();
    expect(await b.whatsapp()).toBeNull(); expect(await b.bridges()).toBeNull(); expect(await b.transport(today)).toBeNull(); expect(await b.pulse(today)).toBeNull();
  });
  it("a gated function called directly for an unentitled tenant fails with P0403", async () => {
    await expect(call(rpc, "admin_tally_overview", { p_tenant_id: TB })).rejects.toMatchObject({ code: "P0403" });
    await expect(call(rpc, "admin_fee_overview", { p_tenant_id: "00000000-0000-4000-8000-0000000000ff", p_filter: "all", p_as_of: today, p_limit: 10 })).rejects.toBeInstanceOf(RpcError);
  });
  it("collect settings come from the entitlement config", async () => {
    const f = await createAdminData(rpc, TA).fees("all", today);
    expect(f.collect).toMatchObject({ vpa: "school@upi", payee_name: "School A" });
  });
  it("admin_* functions are not callable by anon or authenticated roles", async () => {
    const r = await q<{ n: string }>(`select count(*)::int n from information_schema.routine_privileges where routine_schema='public' and routine_name like 'admin\\_%' and grantee in ('anon','authenticated','PUBLIC')`);
    expect(Number(r[0]!.n)).toBe(0);
  });
});

describe("commands cannot cross tenants", () => {
  it("rejects another school's student and lead ids", async () => {
    const cmd = commands();
    const revoked = await cmd.revokeConsent(A(), { studentId: SB, purpose: "website_media" }).catch(() => false);
    expect(revoked).toBeFalsy(); // nothing was revoked for another school's student
    const leadB = (await createAdminData(rpc, TB).leads())[0]!.id;
    await expect(cmd.moveLead(A(), { leadId: leadB, to: "whatsapp_qualified" })).rejects.toBeDefined();
    expect((await createAdminData(rpc, TB).leads())[0]!.stage).toBe("new_enquiry");
  });
  it("rotating or revoking another school's connector is refused", async () => {
    await db.exec(`insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${TB}','tally_connector',true)`);
    const connB = await call<string>(rpc, "tally_connector_create", { p_tenant_id: TB, p_name: "B conn", p_actor: U.bPrincipal });
    await expect(commands().tallyConnectorAction(A(), { connectorId: connB, action: "revoke" })).rejects.toBeDefined();
    const st = await q<{ status: string }>(`select status::text status from public.tally_connectors where id=$1`, [connB]);
    expect(st[0]!.status).not.toBe("revoked");
  });
});

describe("runner: roles and live entitlement", () => {
  it("allows the principal, and denies trustee writes, staff breaches and teacher fees", async () => {
    expect((await runner(ctx("principal"))("fees.write", "fee_recovery", async () => 1)).ok).toBe(true);
    expect((await runner(ctx("trustee", TA, U.trustee))("fees.write", "fee_recovery", async () => 1)).ok).toBe(false);
    expect((await runner(ctx("admin_staff", TA, U.staff))("dpdp.breach", "dpdp_vault", async () => 1)).ok).toBe(false);
    expect((await runner(ctx("teacher", TA, U.teacher))("fees.view", "fee_recovery", async () => 1)).ok).toBe(false);
  });
  it("a lapsed plugin is refused by the live database check even though the session still lists it", async () => {
    await db.exec(`update public.tenant_entitlements set enabled=false where tenant_id='${TA}' and plugin_key='admission_crm'`);
    let ran = false;
    const r = await runner(ctx("principal"))("crm.write", "admission_crm", async () => { ran = true; });
    expect(r).toEqual({ ok: false, error: "This module is not enabled for your school." }); expect(ran).toBe(false);
    await expect(call(rpc, "admin_leads", { p_tenant_id: TA })).rejects.toMatchObject({ code: "P0403" });
    await db.exec(`update public.tenant_entitlements set enabled=true where tenant_id='${TA}' and plugin_key='admission_crm'`);
  });
  it("consent revocation still works when the DPDP plugin has lapsed", async () => {
    await commands().recordConsent(A(), { studentId: SA, purpose: "website_media", guardianName: "Rohit", method: "paper_form" }).catch(() => undefined);
    await db.exec(`update public.tenant_entitlements set enabled=false where tenant_id='${TA}' and plugin_key='dpdp_vault'`);
    const r = await runner(ctx("admin_staff", TA, U.staff))("dpdp.write", undefined, (c) => commands().revokeConsent({ tenantId: c.tenantId, userId: c.userId }, { studentId: SA, purpose: "website_media", reason: "parent request" }));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    await db.exec(`update public.tenant_entitlements set enabled=true where tenant_id='${TA}' and plugin_key='dpdp_vault'`);
  });
  it("membership resolution sends a parent to the parent portal and refuses a tenant the user does not belong to", async () => {
    const deps = (uid: string) => ({
      getUser: async () => ({ id: uid, email: null }), preferredTenantId: TB,
      listMemberships: async (u: string) => (await q<{ tenant_id: string; role: string; status: string }>(`select tenant_id, role::text role, status::text status from public.tenant_memberships where user_id=$1`, [u])).map((m) => ({ tenantId: m.tenant_id, role: m.role, status: m.status })),
      getTenant: async (id: string) => (await q<{ id: string; name: string; slug: string; status: string }>(`select id, name, slug, status::text status from public.tenants where id=$1`, [id]))[0] ?? null,
      activePlugins: async (t: string) => (await q<{ plugin_key: PluginKey }>(`select plugin_key from public.tenant_entitlements where tenant_id=$1 and enabled`, [t])).map((r) => r.plugin_key),
    });
    expect(await resolveAdminAccess(deps(U.parent), "/admin")).toEqual({ kind: "redirect", to: "/portal/parent" }); // never the staff console
    const r = await resolveAdminAccess(deps(U.principal), "/admin"); // cookie points at school B, but the user only belongs to A
    expect(r.kind === "ok" && r.ctx.tenantId).toBe(TA);
    const b = await resolveAdminAccess(deps(U.bPrincipal), "/admin");
    expect(b.kind === "ok" && b.ctx.tenantId).toBe(TB);
    expect(b.kind === "ok" && b.ctx.active.has("dpdp_vault")).toBe(false);
    expect(b.kind === "ok" && b.ctx.active.has("fee_recovery")).toBe(true);
  });
});

describe("credentials are never exposed outside the no-store JSON route", () => {
  it("WhatsApp: ciphertext only in the database, and no overview ever carries token or ciphertext", async () => {
    await commands().saveWhatsApp(A(), { wabaId: "123456789", phoneNumberId: "987654321", displayPhone: "+91 98765 43210", token: TOKEN });
    const stored = await q<{ ct: string }>(`select access_token_ciphertext ct from public.whatsapp_accounts where tenant_id=$1`, [TA]);
    expect(stored[0]!.ct.startsWith("v1:")).toBe(true); expect(stored[0]!.ct).not.toContain(TOKEN);
    const wa = JSON.stringify(await createAdminData(rpc, TA).whatsapp());
    expect(wa).toContain("123456789"); expect(wa).not.toContain(TOKEN); expect(wa).not.toContain("v1:"); expect(wa).not.toMatch(/ciphertext|access_token/);
  });
  it("same-origin, signed-in, authorised callers only; responses are no-store", async () => {
    expect((await req(ctx("principal"), { kind: "tally_create", name: "x" }, { origin: "https://evil.example", host: "app.dronaiq.in" })).status).toBe(403);
    expect((await req(null, { kind: "tally_create", name: "x" })).status).toBe(401);
    expect((await req(ctx("teacher", TA, U.teacher), { kind: "tally_create", name: "x" })).status).toBe(403);
    expect((await req(ctx("trustee", TA, U.trustee), { kind: "tally_create", name: "x" })).status).toBe(403);
    expect((await req(ctx("admin_staff", TA, U.staff), { kind: "tally_create", name: "x" })).status).toBe(403);
    expect((await req(ctx("principal"), { kind: "bogus" })).status).toBe(400);
    expect((await req(ctx("principal"), { kind: "tally_create", name: "x" }, same, "GET")).status).toBe(405);
    const ok = await req(ctx("principal"), { kind: "tally_create", name: "Office PC" });
    expect(ok.status).toBe(200); expect(ok.headers["Cache-Control"]).toContain("no-store");
    expect((ok.body as { credential: { credential: string } }).credential.credential.startsWith("dq1.")).toBe(true);
  });
  it("issue → rotate gives a new credential and bumps key_version; revoke returns ok; the overview stays secret-free", async () => {
    const created = (await req(ctx("principal"), { kind: "adms_register", serial: "SN12345678", name: "Gate" })).body as { credential: { id: string; credential: string } };
    const rot = (await req(ctx("principal"), { kind: "adms_rotate", id: created.credential.id })).body as { credential: { credential: string } };
    expect(rot.credential.credential).not.toBe(created.credential.credential);
    const dev = (await createAdminData(rpc, TA).bridges())!.devices.find((d) => d.id === created.credential.id)!;
    expect(Number(dev.key_version)).toBe(2);
    const off = await req(ctx("principal"), { kind: "adms_disable", id: created.credential.id });
    expect(off.body).toEqual({ ok: true });
    const gps = (await req(ctx("principal"), { kind: "gps_create", name: "Fleet Co" })).body as { credential: { id: string } };
    expect((await req(ctx("principal"), { kind: "gps_revoke", id: gps.credential.id })).body).toEqual({ ok: true });
    const blob = JSON.stringify([await createAdminData(rpc, TA).bridges(), await createAdminData(rpc, TA).transport(today), await createAdminData(rpc, TA).tally(), await createAdminData(rpc, TA).whatsapp(), await createAdminData(rpc, TA).dpdp(today), await createAdminData(rpc, TA).cbse(today), await createAdminData(rpc, TA).fees("all", today)]);
    expect(blob).not.toContain("dq1."); expect(blob).not.toContain(created.credential.credential); expect(blob).not.toContain(rot.credential.credential); expect(blob).not.toContain("v1:");
  });
  it("another school's connector id → 403; lapsed plugin → 403", async () => {
    const connB = (await q<{ id: string }>(`select id from public.tally_connectors where tenant_id=$1 limit 1`, [TB]))[0]!.id;
    expect((await req(ctx("principal"), { kind: "tally_rotate", id: connB })).status).toBe(403);
    await db.exec(`update public.tenant_entitlements set enabled=false where tenant_id='${TA}' and plugin_key='tally_connector'`);
    expect((await req(ctx("principal"), { kind: "tally_create", name: "late" })).status).toBe(403);
    await db.exec(`update public.tenant_entitlements set enabled=true where tenant_id='${TA}' and plugin_key='tally_connector'`);
  });
});
