import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, STUDENTS, api as mkApi, seedFam, hex, type Exec } from "./fam-fixture";

/**
 * Module 4 concurrency on a REAL PostgreSQL server (separate connections = separate backend processes).
 * Runs only when FAM_PG_URL (or REC_PG_URL / M9_PG_URL) names a local disposable server; otherwise the suite is skipped and the report says so.
 */
type Conn = Awaited<ReturnType<Awaited<ReturnType<typeof createRealDb>>["conn"]>>;
const exec = (c: Conn): Exec => ({
  async q(sql, p) { await c.query("reset role"); try { return (await c.query(sql, p as unknown[])).rows; } finally { await c.query("set role service_role"); } },
  async R(fn, args) {
    const keys = Object.keys(args);
    const r = await c.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, keys.map((k) => args[k]));
    return r.rows[0].r;
  },
});
const code = (e: unknown) => (e as { code?: string }).code ?? String(e);
const settle = async <T>(ps: Promise<T>[]) => (await Promise.allSettled(ps)).map((r) => (r.status === "fulfilled" ? { ok: true as const, v: r.value } : { ok: false as const, code: code(r.reason) }));
const [S1, S2, S3, S4] = STUDENTS as [string, string, string, string];

describe.runIf(pgEnabled)("Module 4 on real PostgreSQL", () => {
  let d: Awaited<ReturnType<typeof createRealDb>>;
  let conns: Conn[]; let xs: Exec[]; let a: ReturnType<typeof mkApi>;
  beforeAll(async () => {
    d = await createRealDb();
    conns = []; for (let i = 0; i < 8; i++) conns.push(await d.conn());
    xs = conns.map(exec);
    for (const c of conns) await c.query("set role service_role");
    await conns[0]!.query("reset role"); await seedFam(xs[0]!); await conns[0]!.query("set role service_role");
    a = mkApi(xs[0]!);
  }, 300_000);
  afterAll(async () => { await d?.drop(); });
  const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });

  it("applies every migration on a real server", async () => {
    const r = await xs[0]!.q<{ n: number }>(`select count(*)::int n from pg_tables where schemaname = 'public' and tablename like 'fam\\_%'`);
    expect(r[0]!.n).toBe(26);
  });

  it("eight simultaneous requests for the same link create one pending link", async () => {
    const g = await a.guardian("Synthetic Race Parent");
    const res = await settle(xs.map((x) => x.R("request_guardian_link", A(U.admin, { p_student_id: S1, p_guardian_id: g, p_relationship: "mother" }))));
    expect(res.filter((r) => r.ok).length).toBeGreaterThanOrEqual(1);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.student_guardians where tenant_id = $1 and student_id = $2 and guardian_id = $3`, [TA, S1, g]))[0]!.n).toBe(1);
  });

  it("concurrent verification of one link yields one verification and the rest replay", async () => {
    const g = await a.guardian("Synthetic Verify Parent");
    const l = await xs[0]!.R("request_guardian_link", A(U.admin, { p_student_id: S2, p_guardian_id: g, p_relationship: "father" }));
    const res = await settle(xs.map((x, i) => x.R("decide_guardian_link", A(i % 2 ? U.principal : U.principal2, { p_link_id: l.link_id, p_decision: "approve", p_note: "Checked the admission record" }))));
    expect(res.every((r) => r.ok)).toBe(true);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.fam_link_events where tenant_id = $1 and link_id = $2 and kind = 'verified'`, [TA, l.link_id]))[0]!.n).toBe(1);
  });

  it("concurrent primary designation leaves exactly one primary per child", async () => {
    const links: string[] = [];
    for (let i = 0; i < 4; i++) links.push(await a.link(S3, await a.guardian(`Synthetic Primary Candidate ${i}`), i % 2 ? "mother" : "father"));
    const res = await settle(links.map((l, i) => xs[i]!.R("set_guardian_designation", A(U.principal, { p_link_id: l, p_designation: "primary", p_replace: true }))));
    expect(res.some((r) => r.ok)).toBe(true);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.student_guardians where tenant_id = $1 and student_id = $2 and is_primary`, [TA, S3]))[0]!.n).toBe(1);
  });

  it("consent: parallel answers and revocations keep one current state and an unbroken hash chain", async () => {
    const g = await a.guardian("Synthetic Consent Racer", { user: U.p1 }); await a.link(S4, g, "mother");
    await a.notice("photo_media", { scope: "standing", days: 365 });
    const rq = await xs[0]!.R("request_fam_consent", A(U.admin, { p_student_id: S4, p_guardian_id: g, p_purpose: "photo_media", p_scope_ref: null, p_expires_in_days: 14, p_idempotency_key: "race-consent-1" }));
    const answers = await settle(xs.slice(0, 4).map((x) => x.R("respond_fam_consent", A(U.p1, { p_request_id: rq.request_ids[0], p_decision: "granted", p_client_hash: hex(9) }))));
    expect(answers.every((r) => r.ok)).toBe(true);
    const rev = await settle(xs.slice(0, 6).map((x) => x.R("revoke_fam_consent", A(U.p1, { p_student_id: S4, p_purpose: "photo_media", p_scope_ref: null, p_reason: "Withdrawn by the parent" }))));
    expect(rev.every((r) => r.ok)).toBe(true);
    const state = await xs[0]!.q<{ status: string }>(`select status from public.fam_consent_state where tenant_id = $1 and student_id = $2 and purpose = 'photo_media'`, [TA, S4]);
    expect(state).toEqual([{ status: "revoked" }]);
    const ledger = await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.fam_consents where tenant_id = $1 and student_id = $2 and decision = 'granted'`, [TA, S4]);
    expect(ledger[0]!.n).toBe(1);                                                               // one grant, not four
    expect((await xs[0]!.R("verify_fam_consent_chain", { p_tenant_id: TA, p_student_id: S4 })).valid).toBe(true);
  });

  it("dispatch claiming hands every row to exactly one worker", async () => {
    const g = await a.guardian("Synthetic Dispatch Parent", { user: U.p2 }); await a.link(S1, g, "father");
    await xs[0]!.R("set_fam_adapter", A(U.principal, { p_key: "communication", p_status: "available", p_contract_version: "v1", p_note: "Test double" }));
    for (let i = 0; i < 12; i++) await xs[0]!.R("send_fam_notice", A(U.admin, { p_student_id: S1, p_guardian_id: g, p_template_key: "fam.notice.general", p_payload: JSON.stringify({ n: i }), p_requires_ack: false, p_ack_hours: null, p_idempotency_key: `dispatch-race-${i}` }));
    const res = await settle(xs.map((x) => x.R("claim_fam_dispatches", { p_tenant_id: TA, p_limit: 5 })));
    const ids = res.flatMap((r) => (r.ok ? (r.v.items as { dispatch_id: string }[]).map((i) => i.dispatch_id) : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(12);
  });

  it("concurrent approvals of one merge fold the links once", async () => {
    const s = await xs[0]!.R("create_fam_guardian", A(U.admin, { p_full_name: "Synthetic Survivor", p_phone: "+919877100001", p_email: null, p_occupation: null }));
    const m = await xs[0]!.R("create_fam_guardian", A(U.admin, { p_full_name: "Synthetic Merged", p_phone: "+919877100002", p_email: null, p_occupation: null }));
    await a.link(S2, m.guardian_id, "grandparent");
    const rq = await xs[0]!.R("request_fam_merge", A(U.admin, { p_kind: "guardian", p_survivor_id: s.guardian_id, p_merged_id: m.guardian_id, p_reason: "Same person registered twice" }));
    const res = await settle([xs[1]!, xs[2]!, xs[3]!].map((x, i) => x.R("decide_fam_merge", A(i % 2 ? U.principal : U.principal2, { p_merge_id: rq.merge_id, p_decision: "approve" }))));
    expect(res.some((r) => r.ok)).toBe(true);
    const links = await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.student_guardians where tenant_id = $1 and student_id = $2 and guardian_id = $3`, [TA, S2, s.guardian_id]);
    expect(links[0]!.n).toBe(1);
  });

  it("the consent ledger and link history cannot be changed even through the service role", async () => {
    const c = conns[1]!;
    await expect(c.query(`delete from public.fam_consents`)).rejects.toThrow(/permission denied/);
    await expect(c.query(`update public.fam_link_events set kind = 'verified'`)).rejects.toThrow(/permission denied/);
  });

  it("two guardian updates racing for the same phone number: one wins, the other is a conflict", async () => {
    const g1 = await a.guardian("Synthetic Race One"), g2 = await a.guardian("Synthetic Race Two");
    const phone = "+919876500001";
    const res = await settle([xs[1]!, xs[2]!].map((x, i) => x.R("update_fam_guardian", A(U.principal, { p_guardian_id: i ? g2 : g1, p_patch: JSON.stringify({ phone }), p_expected_updated_at: null }))));
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    // Both codes mean "conflict". Which one the loser gets depends on timing: the unique index (23505) when the two writes overlap, the function's own
    // duplicate check (P0409) when the loser checks after the winner has committed.
    expect(res.filter((r) => !r.ok).map((r) => (r as { code: string }).code)).toEqual([expect.stringMatching(/^(23505|P0409)$/)]);
    expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.guardians where tenant_id = $1 and phone = $2`, [TA, phone]))[0]!.n).toBe(1);
  });

  it("four edits that all start from the same version: one is applied, three see a conflict", async () => {
    const g = await a.guardian("Synthetic Race Three");
    const at = (await xs[0]!.q<{ t: string }>(`select updated_at::text t from public.guardians where id = $1`, [g]))[0]!.t;
    const res = await settle([1, 2, 3, 4].map((i) => xs[i]!.R("update_fam_guardian", A(U.admin, { p_guardian_id: g, p_patch: JSON.stringify({ occupation: `Job ${i}` }), p_expected_updated_at: at }))));
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(res.filter((r) => !r.ok).map((r) => (r as { code: string }).code)).toEqual(["P0409", "P0409", "P0409"]);
  });

  describe("contact change maker-checker", () => {
    const stampOf = async (g: string) => (await xs[0]!.q<{ t: string }>(`select to_char(updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t from public.guardians where id = $1`, [g]))[0]!.t;
    const mkReq = (x: Exec, by: string, g: string, value: string, at: string) => x.R("request_fam_contact_change", A(by, { p_guardian_id: g, p_field: "phone", p_new_value: value, p_reason: "Guardian asked at the front desk", p_expected_updated_at: at }));
    let gl: string;
    it("six principals requesting the same contact at once: one request is open", async () => {
      gl = await a.guardian("Synthetic Race Login", { user: U.p5 });
      const at = await stampOf(gl);
      const res = await settle([0, 1, 2, 3, 4, 5].map((i) => mkReq(xs[i]!, U.principal, gl, "+919876500" + (100 + i), at)));
      expect(res.filter((r) => r.ok)).toHaveLength(1);
      expect(res.filter((r) => !r.ok).map((r) => (r as { code: string }).code)).toEqual(["P0409", "P0409", "P0409", "P0409", "P0409"]);
    });
    it("the requester racing a second principal: only the second principal's decision stands, and a self-approval is never recorded", async () => {
      const open = (await xs[0]!.q<{ id: string }>(`select id from public.fam_contact_changes where guardian_id = $1 and status = 'pending_approval'`, [gl]))[0]!.id;
      const at = await stampOf(gl);
      const res = await settle([
        xs[1]!.R("decide_fam_contact_change", A(U.principal, { p_change_id: open, p_decision: "approve", p_note: "Approving my own request", p_expected_updated_at: at })),
        xs[2]!.R("decide_fam_contact_change", A(U.principal2, { p_change_id: open, p_decision: "approve", p_note: "Checked the request", p_expected_updated_at: at })),
        xs[3]!.R("decide_fam_contact_change", A(U.principal2, { p_change_id: open, p_decision: "reject", p_note: "Rejecting at the same time", p_expected_updated_at: at })),
      ]);
      expect(res.filter((r) => r.ok)).toHaveLength(1);
      expect((res[0] as { code?: string }).code).toBe("42501");
      const row = (await xs[0]!.q<{ status: string; decided_by: string }>(`select status, decided_by from public.fam_contact_changes where id = $1`, [open]))[0]!;
      expect(["awaiting_verification", "rejected"]).toContain(row.status); expect(row.decided_by).toBe(U.principal2);
      expect((await xs[0]!.q(`select 1 from public.fam_contact_change_events where change_id = $1 and kind in ('approved','rejected')`, [open])).length).toBe(1);
      if (row.status === "rejected") await xs[0]!.R("cancel_fam_contact_change", A(U.principal, { p_change_id: open, p_reason: "already closed" })).catch(() => undefined);
    });
    it("five correct verifications at once: the contact is switched exactly once and one 'activated' event exists", async () => {
      const g = await a.guardian("Synthetic Race Verify", { user: U.p6 });
      const value = "+919876500777"; const r = await mkReq(xs[0]!, U.principal, g, value, await stampOf(g)) as { change_id: string };
      await xs[1]!.R("decide_fam_contact_change", A(U.principal2, { p_change_id: r.change_id, p_decision: "approve", p_note: "Checked the request", p_expected_updated_at: await stampOf(g) }));
      const codeV = (await xs[0]!.q<{ c: string }>(`select payload->>'code' c from public.fam_contact_outbox where change_id = $1 and purpose = 'new_contact_code'`, [r.change_id]))[0]!.c;
      const res = await settle([1, 2, 3, 4, 5].map((i) => xs[i]!.R("verify_fam_contact_change", A(U.p6, { p_change_id: r.change_id, p_code: codeV }))));
      expect(res.filter((r2) => r2.ok)).toHaveLength(1);
      expect(res.filter((r2) => !r2.ok).every((r2) => (r2 as { code: string }).code === "P0409")).toBe(true);
      expect((await xs[0]!.q<{ phone: string }>(`select phone from public.guardians where id = $1`, [g]))[0]!.phone).toBe(value);
      expect((await xs[0]!.q(`select 1 from public.fam_contact_change_events where change_id = $1 and kind = 'activated'`, [r.change_id])).length).toBe(1);
    });
    it("two guardians whose approved changes want the same phone: one activates, the other is a conflict, and the number stays unique", async () => {
      const gA = await a.guardian("Synthetic Same Number A", { user: U.p7 }), gB = await a.guardian("Synthetic Same Number B", { user: U.p8 });
      const value = "+919876500888"; const ids: string[] = [];
      for (const g of [gA, gB]) {
        const r = await mkReq(xs[0]!, U.principal, g, value, await stampOf(g)) as { change_id: string };
        await xs[1]!.R("decide_fam_contact_change", A(U.principal2, { p_change_id: r.change_id, p_decision: "approve", p_note: "Checked the request", p_expected_updated_at: await stampOf(g) }));
        ids.push(r.change_id);
      }
      const codes = await Promise.all(ids.map(async (id) => (await xs[0]!.q<{ c: string }>(`select payload->>'code' c from public.fam_contact_outbox where change_id = $1 and purpose = 'new_contact_code'`, [id]))[0]!.c));
      const res = await settle([xs[2]!.R("verify_fam_contact_change", A(U.p7, { p_change_id: ids[0], p_code: codes[0] })), xs[3]!.R("verify_fam_contact_change", A(U.p8, { p_change_id: ids[1], p_code: codes[1] }))]);
      expect(res.filter((r) => r.ok)).toHaveLength(1);
      expect((await xs[0]!.q<{ n: number }>(`select count(*)::int n from public.guardians where tenant_id = $1 and phone = $2`, [TA, value]))[0]!.n).toBe(1);
    });
    it("the event history cannot be changed even by the service role, on a real server", async () => {
      await expect(conns[1]!.query(`delete from public.fam_contact_change_events`)).rejects.toThrow();
      await expect(conns[1]!.query(`update public.fam_contact_change_events set kind = 'rejected'`)).rejects.toThrow();
    });
  });
});
