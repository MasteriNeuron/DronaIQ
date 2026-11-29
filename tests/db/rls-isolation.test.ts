import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

const T_A = "00000000-0000-4000-8000-00000000000a";
const T_B = "00000000-0000-4000-8000-00000000000b";
const U_A = "10000000-0000-4000-8000-00000000000a"; // principal of A
const U_B = "10000000-0000-4000-8000-00000000000b"; // principal of B
const U_P = "10000000-0000-4000-8000-0000000000c1"; // parent of A
const U_NONE = "10000000-0000-4000-8000-0000000000ff";

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${U_A}'), ('${U_B}'), ('${U_P}'), ('${U_NONE}');
    insert into public.tenants (id, slug, board, name) values
      ('${T_A}', 'school-a', 'CBSE', 'School A'), ('${T_B}', 'school-b', 'ICSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${T_A}', '${U_A}', 'principal', 'active'),
      ('${T_B}', '${U_B}', 'principal', 'active'),
      ('${T_A}', '${U_P}', 'parent', 'active');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values
      ('${T_A}', 'website_core', true), ('${T_B}', 'website_core', true), ('${T_B}', 'fee_recovery', true);
    insert into public.tenant_wallets (tenant_id, wallet_type, balance) values
      ('${T_A}', 'whatsapp_credits', 100), ('${T_B}', 'whatsapp_credits', 500);
    insert into public.domain_events (tenant_id, event_type, idempotency_key) values
      ('${T_A}', 'fee.payment.received', 'a-1'), ('${T_B}', 'fee.payment.received', 'b-1');
    insert into public.dpdp_audit_logs (tenant_id, action, resource_type) values
      ('${T_A}', 'read', 'student'), ('${T_B}', 'read', 'student');
  `);
  await db.exec(`
    select public.wallet_credit('${T_A}', 'whatsapp_credits', 1, 'seed', 'seed-a');
  `);
});
afterAll(async () => { await db.close(); });

const count = async (table: string, actor: Parameters<typeof as>[1]) =>
  as(db, actor, async () => (await db.query<{ n: number }>(`select count(*)::int n from public.${table}`)).rows[0]!.n);

describe("cross-tenant isolation (real Postgres RLS)", () => {
  it("tenant A principal sees only tenant A rows in every tenant-scoped table", async () => {
    const a = { role: "authenticated", userId: U_A } as const;
    expect(await count("tenants", a)).toBe(1);
    expect(await count("tenant_memberships", a)).toBe(1); // own row only
    expect(await count("tenant_entitlements", a)).toBe(1);
    expect(await count("tenant_wallets", a)).toBe(1);
    expect(await count("wallet_ledger", a)).toBe(1);
    expect(await count("domain_events", a)).toBe(1);
    expect(await count("dpdp_audit_logs", a)).toBe(1);

    const rows = await as(db, a, async () => (await db.query<{ id: string }>(`select id from public.tenants`)).rows);
    expect(rows.map((r) => r.id)).toEqual([T_A]);
  });

  it("tenant B cannot read tenant A by id", async () => {
    const r = await as(db, { role: "authenticated", userId: U_B }, async () =>
      (await db.query(`select * from public.tenant_wallets where tenant_id = '${T_A}'`)).rows);
    expect(r).toHaveLength(0);
  });

  it("role-gated tables hide data from low-privilege members (parent)", async () => {
    const p = { role: "authenticated", userId: U_P } as const;
    expect(await count("tenants", p)).toBe(1);
    expect(await count("tenant_wallets", p)).toBe(0);
    expect(await count("domain_events", p)).toBe(0);
    expect(await count("dpdp_audit_logs", p)).toBe(0);
  });

  it("a user with no membership sees nothing", async () => {
    const n = { role: "authenticated", userId: U_NONE } as const;
    expect(await count("tenants", n)).toBe(0);
    expect(await count("tenant_entitlements", n)).toBe(0);
  });

  it("authenticated users cannot write to any table (no INSERT/UPDATE/DELETE grants)", async () => {
    const a = { role: "authenticated", userId: U_A } as const;
    const attempts = [
      `insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${T_A}', 'parent_ai', true)`,
      `insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${T_B}', 'parent_ai', true)`,
      `update public.tenant_entitlements set enabled = true where tenant_id = '${T_B}'`,
      `update public.tenant_wallets set balance = 1000000 where tenant_id = '${T_A}'`,
      `delete from public.tenant_memberships where tenant_id = '${T_B}'`,
      `insert into public.domain_events (tenant_id, event_type, idempotency_key) values ('${T_B}', 'a.b', 'x')`,
      `insert into public.dpdp_audit_logs (tenant_id, action, resource_type) values ('${T_A}', 'x', 'y')`,
      `update public.tenants set status = 'active' where id = '${T_A}'`,
    ];
    for (const sql of attempts) {
      expect(await as(db, a, () => denied(db.exec(sql))), sql).toBe("42501");
    }
  });

  it("anon has no access to any table or helper", async () => {
    for (const t of ["tenants", "tenant_memberships", "tenant_entitlements", "tenant_wallets",
                     "wallet_ledger", "domain_events", "dpdp_audit_logs", "plugin_catalog"]) {
      expect(await as(db, { role: "anon" }, () => denied(db.exec(`select * from public.${t}`))), t).toBe("42501");
    }
    expect(await as(db, { role: "anon" }, () =>
      denied(db.exec(`select private.is_tenant_member('${T_A}')`)))).toBe("42501");
  });

  it("clients cannot call wallet or event RPCs", async () => {
    const a = { role: "authenticated", userId: U_A } as const;
    expect(await as(db, a, () =>
      denied(db.exec(`select * from public.wallet_debit('${T_A}', 'whatsapp_credits', 1, 'x', 'k')`)))).toBe("42501");
    expect(await as(db, a, () =>
      denied(db.exec(`select public.emit_domain_event('${T_A}', 'a.b', '{}', 'k')`)))).toBe("42501");
  });
});

describe("DPDP audit log immutability", () => {
  it("rejects UPDATE/DELETE/TRUNCATE even for service_role and the owner", async () => {
    expect(await as(db, { role: "service_role" }, () =>
      denied(db.exec(`update public.dpdp_audit_logs set action = 'tampered'`)))).toBe("42501");
    expect(await as(db, { role: "service_role" }, () =>
      denied(db.exec(`delete from public.dpdp_audit_logs`)))).toBe("42501");
    expect(await denied(db.exec(`update public.dpdp_audit_logs set action = 'tampered'`))).toBe("42501");
    expect(await denied(db.exec(`delete from public.dpdp_audit_logs`))).toBe("42501"); // < 365 days old
    expect(await denied(db.exec(`truncate public.dpdp_audit_logs`))).toBe("42501");
  });

  it("allows deletion only after the 365-day retention window", async () => {
    await db.exec(`
      insert into public.dpdp_audit_logs (tenant_id, action, resource_type, created_at)
      values ('${T_A}', 'old', 'student', now() - interval '400 days');
      delete from public.dpdp_audit_logs where action = 'old';
    `);
    const r = await db.query(`select 1 from public.dpdp_audit_logs where action = 'old'`);
    expect(r.rows).toHaveLength(0);
  });

  it("wallet ledger is append-only as well", async () => {
    expect(await as(db, { role: "service_role" }, () =>
      denied(db.exec(`delete from public.wallet_ledger`)))).toBe("42501");
  });
});

describe("wallet debit is atomic and never overdrafts", () => {
  const debit = (amount: number, key: string) =>
    as(db, { role: "service_role" }, async () =>
      (await db.query<{ balance_after: string; replayed: boolean }>(
        `select * from public.wallet_debit('${T_B}', 'whatsapp_credits', ${amount}, 'msg', '${key}')`)).rows[0]!);
  const balance = async () =>
    Number((await db.query<{ balance: string }>(
      `select balance from public.tenant_wallets where tenant_id = '${T_B}' and wallet_type = 'whatsapp_credits'`)).rows[0]!.balance);

  it("debits within balance", async () => {
    expect(Number((await debit(200, "d1")).balance_after)).toBe(300);
  });

  it("refuses an overdraft with P0402 and leaves balance and ledger untouched", async () => {
    const before = await balance();
    const ledgerBefore = (await db.query(`select 1 from public.wallet_ledger where tenant_id = '${T_B}'`)).rows.length;
    expect(await denied(debit(before + 1, "over"))).toBe("P0402");
    expect(await balance()).toBe(before);
    expect((await db.query(`select 1 from public.wallet_ledger where tenant_id = '${T_B}'`)).rows.length).toBe(ledgerBefore);
  });

  it("allows draining to exactly zero but not below", async () => {
    const b = await balance();
    expect(Number((await debit(b, "drain")).balance_after)).toBe(0);
    expect(await denied(debit(1, "below-zero"))).toBe("P0402");
    expect(await balance()).toBe(0);
  });

  it("replaying an idempotency key does not debit twice", async () => {
    await as(db, { role: "service_role" }, () =>
      db.exec(`select * from public.wallet_credit('${T_B}', 'whatsapp_credits', 50, 'topup', 'topup-1')`));
    const first = await debit(20, "once");
    const again = await debit(20, "once");
    expect(first.replayed).toBe(false);
    expect(again.replayed).toBe(true);
    expect(await balance()).toBe(30);
  });

  it("rejects non-positive amounts and missing wallets", async () => {
    expect(await denied(debit(0, "zero"))).toBe("22023");
    expect(await denied(debit(-5, "neg"))).toBe("22023");
    expect(await as(db, { role: "service_role" }, () =>
      denied(db.exec(`select * from public.wallet_debit('${T_B}', 'voice_ai_minutes', 1, 'x', 'nowallet')`)))).toBe("P0404");
  });

  it("the table CHECK constraint also blocks a negative balance", async () => {
    expect(await denied(db.exec(`update public.tenant_wallets set balance = -1 where tenant_id = '${T_B}'`))).toBe("23514");
  });
});
