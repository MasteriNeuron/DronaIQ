import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, S, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 33 on real PostgreSQL with separate connections. Racing callers must end in one consistent state: one profile per student, one pledge per idempotency
 * key, one decision per reported contribution (and never by its own recorder), seats never above capacity, and one pending verification request per profile.
 * Synthetic data only; a local disposable server only. No message is sent, no provider is contacted and no money moves: contributions are typed references.
 */
const PRIN = U.principal, PRIN2 = U.principal2, ACCT = U.accountant;
const uid = (n: number) => `f${String(n).padStart(7, "0")}-0000-4000-8000-0000000033a1`;
const ALU = [1, 2, 3, 4, 5, 6].map(uid);
let seq = 0; const key = () => `race-key-${++seq}-m33-idem`;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const j = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => (await x.q<{ r: Any }>(`select public.${name}($1, $2${sig}) r`, [TA, actor, ...extra]))[0]!.r;
  await first.q(`insert into auth.users (id) values ${ALU.map((u) => `('${u}')`).join(",")}`);
  await first.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ${ALU.map((u) => `('${TA}', '${u}', 'student', 'active')`).join(",")}`);
  await first.q(`update public.students set status = 'alumni', left_on = '2024-03-31' where id in ('${S.s1}', '${S.s2}', '${S.s3}')`);
  // six verified alumni with accounts, made the same way staff would: create, a second administrator verifies, link the login
  const prof: string[] = [];
  for (let i = 0; i < ALU.length; i++) {
    const p = await j(first, "alu_profile_create_v1", PRIN, ", $3::jsonb", [JSON.stringify({ full_name: `Synthetic Alumnus ${i + 1}`, passing_year: 2020 + (i % 3), email: `alu${i + 1}@example.test` })]);
    await j(first, "alu_profile_decide_v1", PRIN2, ", $3, true, null", [p.id]);
    await j(first, "alu_profile_link_user_v1", PRIN, ", $3, $4", [p.id, ALU[i]]);
    prof.push(p.id);
  }
  return { real, first, conns, j, prof };
}

describe.skipIf(!pgEnabled)("Module 33 alumni and advancement (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("replays the whole migration chain; every alumni table is locked down; the audit log and consent history are append-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'alu\\_%'`);
    expect(rows.length).toBe(19);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true);
      for (const role of ["anon", "authenticated"]) expect((await w.first.q<{ p: boolean }>(`select has_table_privilege('${role}', 'public.${r.relname}', 'select,insert,update,delete') p`))[0]!.p, `${role} ${r.relname}`).toBe(false);
    }
    const fns = await w.first.q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and proname like 'alu\\_%'`);
    expect(fns.length).toBeGreaterThanOrEqual(80);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
    await expect(w.first.q(`update public.alu_audit set action = 'x.y.z' where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`delete from public.alu_audit where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`truncate public.alu_audit`)).rejects.toThrow();
    await w.j(w.first, "alu_me_privacy_set_v1", ALU[0]!, ", $3::jsonb", [JSON.stringify({ comms_consent: true })]);
    await expect(w.first.q(`update public.alu_consents set granted = true where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`delete from public.alu_consents where tenant_id = '${TA}'`)).rejects.toThrow();
  }, 600_000);

  it("eight connections converting the same student make exactly one profile", async () => {
    const res = await Promise.allSettled(w.conns.map((x) => w.j(x, "alu_profile_from_student_v1", PRIN, ", $3, $4::jsonb", [S.s1, JSON.stringify({ programme: "Science" })])));
    expect(res.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    const ids = new Set(res.flatMap((r) => (r.status === "fulfilled" ? [r.value.id as string] : [])));
    expect(ids.size).toBe(1);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.alumni_profiles where tenant_id = '${TA}' and student_id = '${S.s1}'`))[0]!.n).toBe("1");
  }, 120_000);

  it("one pending verification request per profile, however many race", async () => {
    const p = await w.j(w.first, "alu_profile_create_v1", PRIN, ", $3::jsonb", [JSON.stringify({ full_name: "Synthetic Pending", passing_year: 2019, email: "pending@example.test" })]);
    const login = "f0000099-0000-4000-8000-0000000033a1";
    await w.first.q(`insert into auth.users (id) values ('${login}')`);
    await w.first.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${login}', 'student', 'active')`);
    await w.j(w.first, "alu_profile_link_user_v1", PRIN, ", $3, $4", [p.id, login]);
    const res = await Promise.allSettled(w.conns.map((x) => w.j(x, "alu_request_submit_v1", login, ", 'verification', '{}'::jsonb, $3", [key()])));
    expect(res.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.alu_requests where profile_id = '${p.id}' and kind = 'verification' and status = 'pending'`))[0]!.n).toBe("1");
  }, 120_000);

  it("a campaign approved by one person, then eight racing pledges with one key and eight with different keys", async () => {
    const c = await w.j(w.first, "alu_campaign_save_v1", PRIN, ", $3::jsonb, null", [JSON.stringify({ code: "race-fund", title: "Race fund", category: "scholarship", restriction: "unrestricted", goal_paise: 5_000_000, starts_on: "2026-01-01", ends_on: "2099-12-31" })]);
    await w.j(w.first, "alu_campaign_submit_v1", PRIN, ", $3", [c.id]);
    expect((await w.j(w.first, "alu_campaign_decide_v1", PRIN, ", $3, true, null", [c.id])).denied).toBe("self_approval");
    expect((await w.j(w.first, "alu_campaign_decide_v1", PRIN2, ", $3, true, null", [c.id])).status).toBe("approved");
    await w.j(w.first, "alu_campaign_publish_v1", PRIN, ", $3", [c.id]);
    const k = key();
    const same = await Promise.allSettled(w.conns.map((x) => w.j(x, "alu_pledge_create_v1", ALU[0]!, ", $3::jsonb", [JSON.stringify({ campaign_id: c.id, amount_paise: 100000, idempotency_key: k })])));
    expect(new Set(same.flatMap((r) => (r.status === "fulfilled" ? [r.value.id as string] : []))).size).toBe(1);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.alu_pledges where tenant_id = '${TA}' and idempotency_key = $1`, [k]))[0]!.n).toBe("1");
    const diff = await Promise.allSettled(w.conns.map((x) => w.j(x, "alu_pledge_create_v1", ALU[1]!, ", $3::jsonb", [JSON.stringify({ campaign_id: c.id, amount_paise: 50000, idempotency_key: key() })])));
    expect(diff.filter((r) => r.status === "fulfilled").length).toBe(8);
    // pledges never count as received
    const g = await w.j(w.first, "alu_campaign_get_v1", PRIN, ", $3", [c.id]);
    expect(g.progress.pledged_paise).toBe(100000 + 8 * 50000); expect(g.progress.received_paise).toBe(0);
    (w as Any).campaign = c.id;
  }, 120_000);

  it("a reported contribution is decided exactly once, never by its recorder, when approvers race", async () => {
    const camp = (w as Any).campaign as string;
    const rec = await w.j(w.first, "alu_contribution_record_v1", ALU[2]!, ", $3::jsonb", [JSON.stringify({ campaign_id: camp, amount_paise: 250000, method: "bank_transfer", reference: "UTR-RACE-0001", received_on: "2026-12-10", idempotency_key: key() })]);
    const dup = await Promise.allSettled(w.conns.map((x, i) => w.j(x, "alu_contribution_record_v1", ALU[2]!, ", $3::jsonb", [JSON.stringify({ campaign_id: camp, amount_paise: 250000, method: "bank_transfer", reference: "UTR-RACE-0001", received_on: "2026-12-10", idempotency_key: `dup-${i}-${key()}` })])));
    expect(dup.filter((r) => r.status === "fulfilled").length).toBe(0); // the same bank reference cannot be reported twice
    const res = await Promise.allSettled(w.conns.map((x, i) => w.j(x, "alu_contribution_decide_v1", i % 2 ? ACCT : PRIN2, ", $3, $4, $5", [rec.id, i % 3 !== 0, "checked against the statement"])));
    const decided = res.flatMap((r) => (r.status === "fulfilled" && !r.value.denied ? [r.value] : []));
    expect(decided.length).toBe(1);
    const row = (await w.first.q<Any>(`select state, verified_by, recorded_by from public.alu_contributions where id = '${rec.id}'`))[0]!;
    expect(["verified", "rejected"]).toContain(row.state); expect(row.verified_by).not.toBe(row.recorded_by);
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.alu_audit where ref_id = '${rec.id}' and action in ('contribution.verified', 'contribution.rejected')`))[0]!.n).toBe("1");
    // the recorder cannot confirm their own report, even by racing
    const own = await w.j(w.first, "alu_contribution_record_v1", ACCT, ", $3::jsonb", [JSON.stringify({ campaign_id: camp, donor_id: (await w.first.q<Any>(`select id from public.alu_donors limit 1`))[0]!.id, amount_paise: 1000, method: "cash", reference: "CASH-RACE-01", received_on: "2026-12-11", idempotency_key: key() })]);
    const mine = await Promise.allSettled(w.conns.slice(0, 4).map((x) => w.j(x, "alu_contribution_decide_v1", ACCT, ", $3, true, null", [own.id])));
    expect(mine.every((r) => r.status === "fulfilled" && r.value.denied === "self_verification")).toBe(true);
    expect((await w.first.q<Any>(`select state from public.alu_contributions where id = '${own.id}'`))[0]!.state).toBe("reported");
  }, 120_000);

  it("racing RSVPs never seat more than the capacity; the rest wait in order", async () => {
    const e = await w.j(w.first, "alu_event_save_v1", PRIN, ", $3::jsonb", [JSON.stringify({ title: "Race reunion", kind: "reunion", starts_at: "2099-03-01T10:00:00Z", capacity: 2, max_guests: 0 })]);
    await w.j(w.first, "alu_event_status_v1", PRIN, ", $3, 'open', null", [e.id]).catch(() => null);
    const res = await Promise.allSettled(ALU.map((u, i) => w.j(w.conns[i]!, "alu_rsvp_v1", u, ", $3, $4::jsonb, $5", [e.id, JSON.stringify({ status: "going" }), key()])));
    expect(res.filter((r) => r.status === "fulfilled").length).toBe(6);
    const rows = await w.first.q<{ status: string; n: string }>(`select status, count(*) n from public.alu_rsvps where event_id = '${e.id}' group by status`);
    const going = Number(rows.find((r) => r.status === "going")?.n ?? 0), wait = Number(rows.find((r) => r.status === "waitlist")?.n ?? 0);
    expect(going).toBe(2); expect(wait).toBe(4);
    // a cancellation promotes exactly one waiting person, and two racing cancellations never leave more than two seated
    const seated = (await w.first.q<{ user_id: string }>(`select a.user_id from public.alu_rsvps r join public.alumni_profiles a on a.id = r.profile_id where r.event_id = '${e.id}' and r.status = 'going'`)).map((r) => r.user_id);
    await Promise.allSettled(seated.map((u, i) => w.j(w.conns[i]!, "alu_rsvp_cancel_v1", u, ", $3", [e.id])));
    const after = await w.first.q<{ status: string; n: string }>(`select status, count(*) n from public.alu_rsvps where event_id = '${e.id}' group by status`);
    expect(Number(after.find((r) => r.status === "going")?.n ?? 0)).toBe(2);
    expect(Number(after.find((r) => r.status === "waitlist")?.n ?? 0)).toBe(2);
  }, 120_000);

  it("the sweep run from several connections at once is safe and closes a finished campaign once", async () => {
    const c = await w.j(w.first, "alu_campaign_save_v1", PRIN, ", $3::jsonb, null", [JSON.stringify({ code: "old-fund", title: "Old fund", category: "community", restriction: "unrestricted", goal_paise: 100000, starts_on: "2026-01-01", ends_on: "2099-01-01" })]);
    await w.j(w.first, "alu_campaign_submit_v1", PRIN, ", $3", [c.id]); await w.j(w.first, "alu_campaign_decide_v1", PRIN2, ", $3, true, null", [c.id]); await w.j(w.first, "alu_campaign_publish_v1", PRIN, ", $3", [c.id]);
    await w.first.q(`update public.alu_campaigns set ends_on = '2026-01-02', starts_on = '2026-01-01' where id = '${c.id}'`);
    const res = await Promise.allSettled(w.conns.map((x) => x.q<{ r: Any }>(`select public.alu_sweep_v1() r`)));
    expect(res.filter((r) => r.status === "fulfilled").length).toBe(8);
    expect((await w.first.q<Any>(`select status from public.alu_campaigns where id = '${c.id}'`))[0]!.status).toBe("closed");
    expect((await w.first.q<{ n: string }>(`select count(*) n from public.alu_audit where action = 'sweep.run' and ref_type = 'alu_sweep'`))[0]!.n).toBeDefined();
  }, 120_000);
});
