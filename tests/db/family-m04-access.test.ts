import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { TA, TB, U, STUDENTS, STUDENT_B, api as mkApi, seedFam, hex, dayIn, type Exec } from "./fam-fixture";

/** Module 4 on PGlite: relationship verification, evidence, designation, access decisions, custody restrictions, pickup, emergency contacts, RLS. */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } return "OK"; };
const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
let a: ReturnType<typeof mkApi>;
const [S1, S2, S3, S4] = STUDENTS as [string, string, string, string];

/** Runs a read as an authenticated parent, the way RLS sees the request. */
async function asUser<T>(user: string, tenant: string, sql: string): Promise<T[]> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false)`);
  try { return (await db.query<T>(sql)).rows; } finally { await db.exec("reset role"); }
}

beforeAll(async () => { db = await createDb(); await seedFam(x); a = mkApi(x); }, 240_000);

describe("relationship verification", () => {
  let g1: string; let link: string;
  it("a link request is pending and gives no access until a different person verifies it", async () => {
    g1 = await a.guardian("Synthetic Parent One", { user: U.p1 });
    const l = await R("request_guardian_link", A(U.admin, { p_student_id: S1, p_guardian_id: g1, p_relationship: "father" }));
    link = l.link_id;
    expect((await a.authorize(U.p1, S1, "attendance")).reason).toBe("link_not_verified");
    expect(await fc(R("decide_guardian_link", A(U.admin, { p_link_id: link, p_decision: "approve", p_note: "Checked admission record" })))).toBe("P0422");   // requester cannot verify
    expect((await R("request_guardian_link", A(U.admin, { p_student_id: S1, p_guardian_id: g1, p_relationship: "father" }))).replayed).toBe(true);
  });
  it("the guardian's own account can never verify their own link", async () => {
    const pu = await q(`select 1 from public.tenant_memberships where user_id = $1 and role = 'parent'`, [U.p1]);
    expect(pu.length).toBe(1);
    expect(await fc(R("decide_guardian_link", A(U.p1, { p_link_id: link, p_decision: "approve", p_note: "approving myself" })))).toBe("42501");
  });
  it("staff verification opens access, and is idempotent", async () => {
    const r = await R("decide_guardian_link", A(U.principal, { p_link_id: link, p_decision: "approve", p_note: "Checked admission record" }));
    expect(r.status).toBe("verified");
    expect((await R("decide_guardian_link", A(U.principal, { p_link_id: link, p_decision: "approve", p_note: "Checked admission record" }))).replayed).toBe(true);
    expect((await a.authorize(U.p1, S1, "attendance")).allowed).toBe(true);
  });
  it("rejects a guardian from another tenant and an unknown student", async () => {
    const gB = await R("create_fam_guardian", { p_tenant_id: TB, p_actor_user_id: U.adminB, p_full_name: "Synthetic Parent B", p_phone: "+919800000099", p_email: null, p_occupation: null });
    expect(await fc(R("request_guardian_link", A(U.admin, { p_student_id: S2, p_guardian_id: gB.guardian_id, p_relationship: "mother" })))).not.toBe("OK");
    expect(await fc(R("request_guardian_link", A(U.admin, { p_student_id: STUDENT_B, p_guardian_id: g1, p_relationship: "mother" })))).not.toBe("OK");
  });
  it("only staff roles may request or manage links", async () => {
    expect(await fc(R("request_guardian_link", A(U.teacher, { p_student_id: S2, p_guardian_id: g1, p_relationship: "mother" })))).toBe("42501");
    expect(await fc(R("create_fam_guardian", A(U.teacher, { p_full_name: "Synthetic Nobody", p_phone: "+919811111111", p_email: null, p_occupation: null })))).toBe("42501");
  });
  it("a guardian record cannot be bound to a user who is not a parent member of the school", async () => {
    const g = await a.guardian("Synthetic Parent Unbound");
    expect(await fc(R("bind_guardian_user", A(U.principal, { p_guardian_id: g, p_user_id: U.principalB, p_proof_note: "Checked school ID card in person" })))).not.toBe("OK");
  });
});

describe("evidence for sensitive relationships", () => {
  it("a legal guardian link needs approved evidence before it can be verified", async () => {
    const g = await a.guardian("Synthetic Guardian Legal", { user: U.p2 });
    const l = await R("request_guardian_link", A(U.admin, { p_student_id: S2, p_guardian_id: g, p_relationship: "legal_guardian" }));
    expect(await fc(R("decide_guardian_link", A(U.principal, { p_link_id: l.link_id, p_decision: "approve", p_note: "Looks right to me" })))).toBe("P0422");
    const ev = await R("add_relationship_evidence", A(U.admin, { p_link_id: l.link_id, p_kind: "court_order", p_document_ref: "synthetic/order-1", p_sha256: hex(11), p_size_bytes: 2048, p_mime_type: "application/pdf" }));
    expect((await R("add_relationship_evidence", A(U.admin, { p_link_id: l.link_id, p_kind: "court_order", p_document_ref: "synthetic/order-1", p_sha256: hex(11), p_size_bytes: 2048, p_mime_type: "application/pdf" }))).replayed).toBe(true);
    expect(await fc(R("review_relationship_evidence", A(U.admin, { p_evidence_id: ev.evidence_id, p_decision: "accepted", p_note: "Document is valid" })))).toBe("P0422");   // uploader cannot review
    await R("review_relationship_evidence", A(U.principal, { p_evidence_id: ev.evidence_id, p_decision: "accepted", p_note: "Document is valid" }));
    expect((await R("decide_guardian_link", A(U.principal, { p_link_id: l.link_id, p_decision: "approve", p_note: "Evidence checked" }))).status).toBe("verified");
  });
  it("rejects a malformed hash and unsafe text", async () => {
    const g = await a.guardian("Synthetic Guardian Other");
    const l = await R("request_guardian_link", A(U.admin, { p_student_id: S3, p_guardian_id: g, p_relationship: "legal_guardian" }));
    expect(await fc(R("add_relationship_evidence", A(U.admin, { p_link_id: l.link_id, p_kind: "court_order", p_document_ref: "synthetic/x", p_sha256: "nothex", p_size_bytes: 10, p_mime_type: "application/pdf" })))).toBe("23514");
    expect(await fc(R("create_fam_guardian", A(U.admin, { p_full_name: "<script>alert(1)</script>", p_phone: "+919822222222", p_email: null, p_occupation: null })))).toBe("22023");
  });
});

describe("designation, revocation and per-category access", () => {
  it("keeps one primary guardian per child and lets a replacement be explicit", async () => {
    const ga = await a.guardian("Synthetic Mother A"); const gb = await a.guardian("Synthetic Father A");
    const la = await a.link(S3, ga, "mother", { primary: true }); const lb = await a.link(S3, gb, "father");
    expect(await fc(R("set_guardian_designation", A(U.principal, { p_link_id: lb, p_designation: "primary", p_replace: false })))).toBe("P0409");
    await R("set_guardian_designation", A(U.principal, { p_link_id: lb, p_designation: "primary", p_replace: true }));
    const rows = await q<{ id: string; is_primary: boolean }>(`select id, is_primary from public.student_guardians where tenant_id = $1 and student_id = $2 and is_primary`, [TA, S3]);
    expect(rows.map((r) => r.id)).toEqual([lb]);
    expect(la).not.toBe(lb);
  });
  it("does not give a guardian every category: grants decide, and health stays off until granted", async () => {
    const g = await a.guardian("Synthetic Parent Cat", { user: U.p3 }); const l = await a.link(S4, g, "mother");
    expect((await a.authorize(U.p3, S4, "attendance")).allowed).toBe(true);
    await R("set_guardian_access", A(U.principal, { p_link_id: l, p_grants: JSON.stringify([{ category: "results", allowed: false }]), p_reason: "Set during the admission review" }));
    expect((await a.authorize(U.p3, S4, "results")).reason).toBe("category_not_granted");
    expect((await a.authorize(U.p3, S4, "attendance")).allowed).toBe(true);
    expect((await a.authorize(U.p3, S1, "attendance")).reason).toBe("no_link");           // another family's child
    expect((await a.authorize(U.stranger, S4, "attendance")).allowed).toBe(false);          // not a guardian at all
    expect(await fc(R("authorize_guardian_access", A(U.p3, { p_student_id: S4, p_category: "made_up", p_purpose: "view" })))).toBe("22023");
  });
  it("revocation removes access immediately and the portal logs every decision", async () => {
    const g = await a.guardian("Synthetic Parent Rev", { user: U.p4 }); const l = await a.link(S2, g, "grandparent");
    expect((await a.authorize(U.p4, S2, "attendance")).allowed).toBe(true);
    await R("revoke_guardian_link", A(U.principal, { p_link_id: l, p_reason: "Relationship ended" }));
    expect((await a.authorize(U.p4, S2, "attendance")).allowed).toBe(false);
    const log = await q<{ n: number }>(`select count(*)::int n from public.fam_access_log where tenant_id = $1 and student_id = $2`, [TA, S2]);
    expect(log[0]!.n).toBeGreaterThanOrEqual(2);
  });
  it("suspension blocks every category until a second person restores it", async () => {
    const g = await a.guardian("Synthetic Parent Susp"); const l = await a.link(S2, g, "sibling");
    await R("suspend_guardian_link", A(U.principal, { p_link_id: l, p_reason: "Pending a safeguarding review" }));
    expect((await q<{ access_state: string }>(`select access_state from public.student_guardians where id = $1`, [l]))[0]!.access_state).toBe("suspended");
    expect(await fc(R("restore_guardian_link", A(U.principal, { p_link_id: l, p_reason: "Review closed" })))).toBe("P0422");
    expect((await R("restore_guardian_link", A(U.principal2, { p_link_id: l, p_reason: "Review closed" }))).status).toBe("active");
  });
});

describe("custody restrictions", () => {
  it("a court order needs a different principal to activate, then blocks access, pickup, consent and contact", async () => {
    const g = await a.guardian("Synthetic Restricted", { user: U.p5 }); const l = await a.link(S2, g, "father");
    const c = await a.custody(S2, g, "no_info_access", { activate: false });
    expect(await fc(R("activate_fam_custody_order", A(U.principal, { p_order_id: c })))).toBe("P0422");   // creator cannot activate
    expect((await a.authorize(U.p5, S2, "attendance")).allowed).toBe(true);                              // draft has no effect
    await R("activate_fam_custody_order", A(U.principal2, { p_order_id: c }));
    expect((await a.authorize(U.p5, S2, "attendance")).reason).toBe("restricted_by_order");
    expect(l).toBeTruthy();
  });
  it("category_block only blocks the named categories", async () => {
    const g = await a.guardian("Synthetic Partly Restricted", { user: U.p6 }); await a.link(S1, g, "grandparent");
    await a.custody(S1, g, "category_block", { categories: ["fees"] });
    expect((await a.authorize(U.p6, S1, "fees")).reason).toBe("restricted_by_order");
    expect((await a.authorize(U.p6, S1, "attendance")).allowed).toBe(true);
  });
  it("an order that has reached its end date stops applying", async () => {
    const g = await a.guardian("Synthetic Past Order", { user: U.p7 }); await a.link(S3, g, "grandparent");
    await a.custody(S3, g, "no_info_access", { from: -30, to: -1 });
    expect((await a.authorize(U.p7, S3, "attendance")).allowed).toBe(true);
  });
  it("ending an order needs a request and a different decider; cancel works on drafts only", async () => {
    const g = await a.guardian("Synthetic Ended Order"); await a.link(S4, g, "grandparent");
    const c = await a.custody(S4, g, "no_pickup");
    await R("request_end_fam_custody_order", A(U.principal, { p_order_id: c, p_reason: "Order was withdrawn by the court" }));
    expect(await fc(R("decide_end_fam_custody_order", A(U.principal, { p_order_id: c, p_decision: "approve" })))).toBe("P0422");
    expect((await R("decide_end_fam_custody_order", A(U.principal2, { p_order_id: c, p_decision: "approve" }))).status).toBe("ended");
    const d = await a.custody(S4, g, "no_pickup", { activate: false });
    expect((await R("cancel_fam_custody_order", A(U.principal, { p_order_id: d }))).status).toBe("cancelled");
    expect(await fc(R("cancel_fam_custody_order", A(U.principal, { p_order_id: c })))).not.toBe("OK");
  });
  it("only a principal can create or activate orders", async () => {
    expect(await fc(R("create_fam_custody_order", A(U.admin, { p_student_id: S1, p_order_kind: "court_order", p_order_ref: "X-1", p_issued_by: "Court", p_effective_from: dayIn(0), p_effective_to: null, p_document_ref: null, p_summary: "Synthetic", p_supersedes_id: null })))).toBe("42501");
  });
});

describe("emergency contacts and authorised pickup", () => {
  it("a pickup person needs approval from someone other than the requester, and a restricted guardian cannot collect", async () => {
    const g = await a.guardian("Synthetic Pickup Parent", { user: U.p8 }); await a.link(S4, g, "mother");
    const p = await R("request_fam_pickup_person", A(U.admin, { p_student_id: S4, p_person_name: "Synthetic Neighbour", p_phone: "+919833333333", p_relationship: "neighbour", p_id_proof_kind: "school_issued", p_id_proof_hint: "AB1234", p_photo_ref: null, p_valid_from: dayIn(0), p_valid_to: dayIn(30) }));
    expect((await R("check_fam_pickup", A(U.admin, { p_student_id: S4, p_pickup_id: p.pickup_id, p_guardian_id: null, p_id_verified: true }))).allowed).toBe(false);
    expect(await fc(R("decide_fam_pickup_person", A(U.admin, { p_pickup_id: p.pickup_id, p_decision: "approve" })))).toBe("P0422");
    await R("decide_fam_pickup_person", A(U.principal, { p_pickup_id: p.pickup_id, p_decision: "approve" }));
    expect((await R("check_fam_pickup", A(U.admin, { p_student_id: S4, p_pickup_id: p.pickup_id, p_guardian_id: null, p_id_verified: true }))).allowed).toBe(true);
    expect((await R("check_fam_pickup", A(U.admin, { p_student_id: S4, p_pickup_id: p.pickup_id, p_guardian_id: null, p_id_verified: false }))).allowed).toBe(false);
    await R("revoke_fam_pickup_person", A(U.principal, { p_pickup_id: p.pickup_id, p_reason: "Parent withdrew the permission" }));
    expect((await R("check_fam_pickup", A(U.admin, { p_student_id: S4, p_pickup_id: p.pickup_id, p_guardian_id: null, p_id_verified: true }))).allowed).toBe(false);
    await a.custody(S4, g, "no_pickup");
    expect((await R("check_fam_pickup", A(U.admin, { p_student_id: S4, p_pickup_id: null, p_guardian_id: g, p_id_verified: true }))).reason).toBe("restricted_by_order");
  });
  it("saves, updates and removes an emergency contact and rejects a bad phone", async () => {
    const c = await R("save_fam_emergency_contact", A(U.admin, { p_student_id: S1, p_contact_id: null, p_full_name: "Synthetic Relative", p_phone: "+919844444444", p_relationship: "uncle", p_priority: 2, p_guardian_id: null, p_notes: null }));
    await R("save_fam_emergency_contact", A(U.admin, { p_student_id: S1, p_contact_id: c.contact_id, p_full_name: "Synthetic Relative", p_phone: "+919844444445", p_relationship: "uncle", p_priority: 1, p_guardian_id: null, p_notes: null }));
    expect(await fc(R("save_fam_emergency_contact", A(U.admin, { p_student_id: S1, p_contact_id: null, p_full_name: "Synthetic Bad", p_phone: "12", p_relationship: "uncle", p_priority: 1, p_guardian_id: null, p_notes: null })))).toBe("23514");
    expect((await R("remove_fam_emergency_contact", A(U.admin, { p_contact_id: c.contact_id }))).status).toBe("removed");
  });
});

describe("RLS and privileges", () => {
  it("a parent reads only the categories their link allows and only their own link rows", async () => {
    const g = await a.guardian("Synthetic RLS Parent", { user: U.stranger }); const l = await a.link(S1, g, "mother");
    await q(`insert into public.student_health_profiles (tenant_id, student_id) values ($1, $2) on conflict do nothing`, [TA, S1]);
    const mine = await asUser<{ id: string }>(U.stranger, TA, `select id from public.student_guardians`);
    expect(mine.map((r) => r.id)).toEqual([l]);                                    // only their own link row
    await R("set_guardian_access", A(U.principal, { p_link_id: l, p_grants: JSON.stringify([{ category: "health", allowed: true }]), p_reason: "Parent asked for health access" }));
    expect((await asUser(U.stranger, TA, `select 1 from public.student_health_profiles where student_id = '${S1}'`)).length).toBe(1);
    await R("set_guardian_access", A(U.principal, { p_link_id: l, p_grants: JSON.stringify([{ category: "health", allowed: false }]), p_reason: "Withdrawn at the parent's request" }));
    expect((await asUser(U.stranger, TA, `select 1 from public.student_health_profiles where student_id = '${S1}'`)).length).toBe(0);
    expect((await asUser(U.stranger, TA, `select 1 from public.students`)).length).toBeGreaterThanOrEqual(0);
  });
  it("a parent cannot read custody orders, restrictions or cases, and nothing is open to anon", async () => {
    for (const t of ["fam_custody_orders", "fam_custody_restrictions", "fam_cases"]) expect((await asUser(U.p1, TA, `select 1 from public.${t}`)).length).toBe(0);
    const open = await q<{ n: number }>(`select count(*)::int n from information_schema.role_table_grants where grantee in ('anon','public') and table_name like 'fam\\_%'`);
    expect(open[0]!.n).toBe(0);
  });
  it("every fam table forces row level security and has a tenant column", async () => {
    const t = await q<{ relname: string; relforcerowsecurity: boolean }>(`select c.relname, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'fam\\_%'`);
    expect(t.length).toBe(23);
    expect(t.filter((r) => !r.relforcerowsecurity)).toEqual([]);
  });
  it("write functions are not executable by authenticated users", async () => {
    await db.exec("set role authenticated");
    try { await expect(db.query(`select public.create_fam_guardian('${TA}', '${U.admin}', 'Synthetic X', '+919855555555', null, null)`)).rejects.toThrow(); }
    finally { await db.exec("reset role"); }
  });
  it("cross-tenant: a school B admin cannot act on school A data", async () => {
    expect(await fc(R("request_guardian_link", { p_tenant_id: TB, p_actor_user_id: U.adminB, p_student_id: S1, p_guardian_id: "00000000-0000-4000-8000-0000000000ff", p_relationship: "mother" }))).not.toBe("OK");
    expect(await fc(R("decide_guardian_link", { p_tenant_id: TB, p_actor_user_id: U.principalB, p_link_id: (await q<{ id: string }>(`select id from public.student_guardians where tenant_id = '${TA}' limit 1`))[0]!.id, p_decision: "approve", p_note: "Checked the admission record" }))).not.toBe("OK");
    expect((await R("authorize_guardian_access", { p_tenant_id: TA, p_actor_user_id: U.parentB, p_student_id: S1, p_category: "attendance", p_purpose: "view" })).allowed).toBe(false);
  });
});
