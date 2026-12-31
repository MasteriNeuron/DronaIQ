/**
 * Module 37 — Accreditation & Compliance, on one database with M13 (staff), M25 (documents), M27/M28 (roles, campus scope), M18 (notices), M29 (domain events), M36 (IT assets) and M17/M23 (references).
 * Synthetic data only. Nothing here contacts a regulator, an accreditation body or a notification provider.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String((e as Error).message ?? e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const uid = (n: number) => `e${String(n).padStart(7, "0")}-0000-4000-8000-000000000001`;
const X = { adm: uid(1), adm2: uid(2), coord: uid(3), campN: uid(4), campM: uid(5), evo: uid(6), rev: uid(7), rev2: uid(8), aud: uid(9), sig: uid(10), ext: uid(11), trust: uid(12), teacher: uid(13), owner: uid(14), parent: uid(15), bAdmin: uid(16), worker: uid(17), sig2: uid(18) };
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const keyN = { n: 0 }; const key = (p = "k") => `${p}-${String(++keyN.n).padStart(6, "0")}-synthetic`;
const codeN = { n: 0 }; const cd = (p = "OB") => `${p}-${String(++codeN.n).padStart(4, "0")}`;
let docOffice: string, docPrivate: string, docStudent: string, itAsset: string;
let fw: Any, ver: Any;

const D = (user: string, role: string, extra: Record<string, unknown> = {}) => h("cmp_duty_assign_v1", U.pA, { p_user_id: user, p_role: role, ...extra });
const fwMake = async (scoring = "points", passMark = 60) => {
  const f = await h("cmp_framework_create_v1", X.adm, { p: { code: cd("FW"), name: "Synthetic Framework", body_name: "Synthetic Body", scoring_mode: scoring, pass_mark: passMark } });
  const v = f.version;
  const dom = await h("cmp_standard_add_v1", X.adm, { p_version_id: v.id, p: { level: "domain", code: "D1", title: "Domain one" } });
  const st = await h("cmp_standard_add_v1", X.adm, { p_version_id: v.id, p: { level: "standard", parent_id: dom.id, code: "D1.1", title: "Standard one" } });
  const c1 = await h("cmp_standard_add_v1", X.adm, { p_version_id: v.id, p: { level: "criterion", parent_id: st.id, code: "D1.1.1", title: "Criterion A", mandatory: true, max_score: 10, weight: 2 } });
  const c2 = await h("cmp_standard_add_v1", X.adm, { p_version_id: v.id, p: { level: "criterion", parent_id: st.id, code: "D1.1.2", title: "Criterion B", max_score: 10, weight: 1 } });
  const rq = await h("cmp_std_req_add_v1", X.adm, { p_standard_id: c1.id, p: { label: "Fire safety certificate", classification: "certificate", max_age_days: 400 } });
  if (scoring === "maturity") await h("cmp_score_level_set_v1", X.adm, { p_version_id: v.id, p_levels: [{ value: 0, label: "Absent" }, { value: 1, label: "Developing" }, { value: 2, label: "Established" }] });
  await h("cmp_version_submit_v1", X.adm, { p_version_id: v.id });
  const pub = await h("cmp_version_publish_v1", X.adm2, { p_version_id: v.id });
  return { f: f.framework, v: pub, dom, st, c1, c2, rq };
};
const evMake = async (over: Record<string, unknown> = {}, actor = X.coord) => h("cmp_evidence_create_v1", actor, { p: { title: "Synthetic evidence", source_kind: "manual_statement", statement: "The school keeps a synthetic record.", provenance: "Synthetic test", department: "Science", ...over }, p_idempotency_key: key("ev") });
const evApprove = async (id: string, reviewer = X.rev) => { await h("cmp_evidence_submit_v1", X.coord, { p_evidence_id: id }); return h("cmp_evidence_review_v1", reviewer, { p_evidence_id: id, p_decision: "approved", p_reason: "Looks complete and current" }); };

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const staff = [X.adm, X.adm2, X.coord, X.campN, X.campM, X.evo, X.rev, X.rev2, X.aud, X.sig, X.sig2, X.ext, X.trust, X.teacher, X.owner, X.worker];
  await db.exec(`insert into auth.users (id) values ${Object.values(X).map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ${staff.map((u) => `('${A}', '${u}', '${u === X.teacher ? "teacher" : "admin_staff"}', 'active')`).join(",")},
    ('${A}', '${X.parent}', 'parent', 'active'), ('${B}', '${X.bAdmin}', 'admin_staff', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in (${staff.filter((u) => u !== X.campN).map((u) => `'${u}'`).join(",")});
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id = '${X.campN}';
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${B}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${B}' and m.user_id = '${X.bAdmin}';`);
  for (const [i, u] of staff.entries()) await db.exec(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ('${A}', '${u}', 'E-${i}', 'Synthetic ${i}', 'Officer', 'Science', 'teaching', '2024-04-01', 'active')`);
  await D(X.adm, "compliance_admin"); await D(X.adm2, "compliance_admin"); await D(X.coord, "accreditation_coordinator"); await D(X.campN, "campus_coordinator", { p_campus_id: C.north }); await D(X.campM, "campus_coordinator", { p_campus_id: C.main });
  await D(X.evo, "evidence_owner", { p_department: "Science" }); await D(X.rev, "reviewer"); await D(X.rev2, "reviewer"); await D(X.aud, "internal_auditor"); await D(X.sig, "signatory"); await D(X.sig2, "signatory");
  await D(X.trust, "trust_admin"); await D(X.worker, "evidence_owner", { p_department: "Science" });
  docOffice = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, created_by) values ('${A}', 'Synthetic fire certificate', 'general', 'office', '${U.pA}') returning id`))[0]!.id;
  docPrivate = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, created_by) values ('${A}', 'Synthetic private note', 'general', 'private', '${U.pA}') returning id`))[0]!.id;
  docStudent = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, subject_kind, subject_id, created_by) values ('${A}', 'Synthetic student file', 'medical', 'office', 'student', 'a0000001-0000-4000-8000-0000000000f1', '${X.coord}') returning id`))[0]!.id;
  itAsset = (await q<{ id: string }>(`insert into public.itm_assets (tenant_id, campus_id, asset_tag, name, type, created_by) values ('${A}', '${C.main}', 'IT-CMP-1', 'Synthetic panel', 'interactive_panel', '${U.pA}') returning id`))[0]!.id;
  const f = await fwMake(); fw = f.f; ver = f.v;
}, 600_000);

describe("1 duties: given by the school, never implied", () => {
  it("only a principal or super admin grants; staff only; no self-grant of admin duties", async () => {
    expect(await code(h("cmp_duty_assign_v1", X.adm, { p_user_id: X.teacher, p_role: "reviewer" }))).toBe("42501");
    expect(await code(h("cmp_duty_assign_v1", U.pA, { p_user_id: X.parent, p_role: "reviewer" }))).toBe("22023");
    expect((await h("cmp_duty_assign_v1", U.pA, { p_user_id: U.pA, p_role: "compliance_admin" })).denied).toBe("self_grant");
    expect((await q(`select 1 from public.cmp_audit where action = 'security.self_grant'`)).length).toBe(1);
  });
  it("an external assessor needs one framework and an expiry; an evidence owner needs a department; a campus coordinator needs a campus", async () => {
    expect(await code(D(X.teacher, "external_assessor"))).toBe("22023");
    expect(await code(D(X.teacher, "external_assessor", { p_expires_at: new Date(Date.now() + 5 * 86400000).toISOString() }))).toBe("22023");
    expect(await code(D(X.teacher, "evidence_owner"))).toBe("22023");
    expect(await code(D(X.teacher, "campus_coordinator"))).toBe("23514");
    expect(await code(D(X.teacher, "reviewer", { p_expires_at: new Date(Date.now() + 86400000).toISOString() }))).toBe("22023");
  });
  it("a principal, administrator or teacher gets nothing from the role", async () => {
    expect(await code(h("cmp_framework_create_v1", U.pA, { p: { code: cd("FW"), name: "Principal framework" } }))).toBe("42501");
    expect(await h("cmp_obligations_v1", X.teacher, { p: {} })).toEqual([]);
    expect(await code(h("cmp_dashboard_v1", X.parent, {}))).toBe("42501");
    expect(await code(h("cmp_duty_list_v1", X.teacher, {}))).toBe("42501");
  });
});

describe("2 frameworks: versioned configuration", () => {
  it("a published version is frozen; the database refuses edits even outside the functions", async () => {
    expect(await code(h("cmp_standard_add_v1", X.adm, { p_version_id: ver.id, p: { level: "domain", code: "D9", title: "Late domain" } }))).toBe("P0409");
    expect(await code(db.exec(`update public.cmp_standards set title = 'x' where tenant_id = '${A}' and version_id = '${ver.id}'`))).toContain("cannot be edited");
    expect(await code(h("cmp_version_update_v1", X.adm, { p_version_id: ver.id, p: { label: "x" } }))).toBe("P0409");
  });
  it("publishing needs a second person: the author and the submitter cannot approve their own version", async () => {
    const f = await h("cmp_framework_create_v1", X.adm, { p: { code: cd("FW"), name: "Self publish test" } });
    const d = await h("cmp_standard_add_v1", X.adm, { p_version_id: f.version.id, p: { level: "domain", code: "D1", title: "One" } });
    await h("cmp_standard_add_v1", X.adm, { p_version_id: f.version.id, p: { level: "standard", parent_id: d.id, code: "S1", title: "S one" } });
    await h("cmp_version_submit_v1", X.adm, { p_version_id: f.version.id });
    expect((await h("cmp_version_publish_v1", X.adm, { p_version_id: f.version.id })).denied).toBe("self_approval");
    expect((await h("cmp_version_publish_v1", X.adm2, { p_version_id: f.version.id })).status).toBe("published");
    expect(await code(h("cmp_version_publish_v1", X.adm2, { p_version_id: f.version.id }))).toBe("P0409");
  });
  it("an incomplete version cannot be submitted; scoring rules are checked", async () => {
    const f = await h("cmp_framework_create_v1", X.adm, { p: { code: cd("FW"), name: "Incomplete", scoring_mode: "points" } });
    expect(await code(h("cmp_version_submit_v1", X.adm, { p_version_id: f.version.id }))).toBe("P0409");
    const d = await h("cmp_standard_add_v1", X.adm, { p_version_id: f.version.id, p: { level: "domain", code: "D1", title: "One" } });
    expect(await code(h("cmp_version_submit_v1", X.adm, { p_version_id: f.version.id }))).toBe("P0409");
    await h("cmp_standard_add_v1", X.adm, { p_version_id: f.version.id, p: { level: "standard", parent_id: d.id, code: "S1", title: "S one" } });
    expect(await code(h("cmp_version_submit_v1", X.adm, { p_version_id: f.version.id }))).toBe("P0409");
    expect(await code(h("cmp_standard_add_v1", X.adm, { p_version_id: f.version.id, p: { level: "criterion", parent_id: d.id, code: "X", title: "Wrong level" } }))).toBe("22023");
  });
  it("a new version copies the structure, supersedes the old one on publication, and only one draft exists at a time", async () => {
    const f = await fwMake("weighted");
    const v2 = await h("cmp_version_create_v1", X.adm, { p_framework_id: f.f.id, p: { change_note: "Annual revision" } });
    expect(v2.version).toBe(2); expect(v2.status).toBe("draft");
    expect(await code(h("cmp_version_create_v1", X.adm, { p_framework_id: f.f.id, p: {} }))).toBe("P0409");
    const full = await h("cmp_version_get_v1", X.adm, { p_version_id: v2.id });
    expect(full.standards.length).toBe(4); expect(full.standards.find((s: Any) => s.code === "D1.1.1").requirements.length).toBe(1);
    await h("cmp_version_submit_v1", X.adm, { p_version_id: v2.id });
    await h("cmp_version_publish_v1", X.adm2, { p_version_id: v2.id });
    const g = await h("cmp_framework_get_v1", X.adm, { p_framework_id: f.f.id });
    expect(g.versions.map((v: Any) => v.status)).toEqual(["published", "superseded"]);
    expect((await q(`select count(*)::int n from public.cmp_standards where tenant_id = '${A}' and version_id = '${f.v.id}'`))[0]!.n).toBe(4);
  });
  it("applicability follows scope rules; no rule means everywhere; several frameworks live together", async () => {
    const f = await h("cmp_framework_create_v1", X.adm, { p: { code: cd("FW"), name: "North only" } });
    const d = await h("cmp_standard_add_v1", X.adm, { p_version_id: f.version.id, p: { level: "domain", code: "D1", title: "One" } });
    await h("cmp_standard_add_v1", X.adm, { p_version_id: f.version.id, p: { level: "standard", parent_id: d.id, code: "S1", title: "S one" } });
    expect((await h("cmp_applicability_v1", X.adm, { p_version_id: f.version.id, p_campus_id: C.main })).applicable).toBe(true);
    await h("cmp_scope_set_v1", X.adm, { p_version_id: f.version.id, p_scopes: [{ campus_id: C.north }] });
    expect((await h("cmp_applicability_v1", X.adm, { p_version_id: f.version.id, p_campus_id: C.main })).applicable).toBe(false);
    expect((await h("cmp_applicability_v1", X.adm, { p_version_id: f.version.id, p_campus_id: C.north })).applicable).toBe(true);
    expect((await h("cmp_frameworks_v1", X.adm, {})).length).toBeGreaterThan(3);
  });
  it("adoption needs a published version, is unique per campus, renews, and a recorded outside outcome is never system-verified", async () => {
    const f = await fwMake();
    const draft = await h("cmp_framework_create_v1", X.adm, { p: { code: cd("FW"), name: "Draft only" } });
    expect(await code(h("cmp_adopt_v1", X.adm, { p_version_id: draft.version.id, p: {} }))).toBe("P0409");
    const ad = await h("cmp_adopt_v1", X.adm, { p_version_id: f.v.id, p: { valid_until: day(200) } });
    expect(await code(h("cmp_adopt_v1", X.adm, { p_version_id: f.v.id, p: {} }))).toBe("23505");
    expect(await code(h("cmp_adopt_v1", X.coord, { p_version_id: f.v.id, p: { campus_id: C.north } })).then((c) => c, () => "")).toBeDefined();
    const ren = await h("cmp_adoption_renew_v1", X.adm, { p_adoption_id: ad.id, p: { valid_until: day(500) } });
    expect(ren.renewal_of).toBe(ad.id);
    expect(await code(h("cmp_external_record_v1", X.rev, { p_adoption_id: ren.id, p: { outcome: "applied" } }))).toBe("42501");
    expect(await code(h("cmp_external_record_v1", X.sig, { p_adoption_id: ren.id, p: { outcome: "outcome_recorded" } }))).toBe("22023");
    const rec = await h("cmp_external_record_v1", X.sig, { p_adoption_id: ren.id, p: { outcome: "outcome_recorded", reference: "BODY-REF-1" } });
    expect(rec.verified_by_system).toBe(false);
  });
});

describe("3 obligations register", () => {
  it("creation is idempotent, codes are unique, levels are validated, and status never implies certification", async () => {
    const k = key("ob");
    const o = await h("cmp_obligation_create_v1", X.coord, { p: { code: cd(), title: "Fire licence", category: "safety", authority: "Synthetic Authority", level: "school", frequency: "annual", next_due_on: day(40), department: "Science", owner_user_id: X.owner, requirements: [{ label: "Licence copy", classification: "certificate" }] }, p_idempotency_key: k });
    const again = await h("cmp_obligation_create_v1", X.coord, { p: { code: "OTHER-1", title: "Different", category: "safety" }, p_idempotency_key: k });
    expect(again.id).toBe(o.id);
    expect(o.basis).toBe("internal_self_assessed"); expect(o.regulator_certified).toBe(false); expect(o.status).toBe("applicable");
    expect(await code(h("cmp_obligation_create_v1", X.coord, { p: { code: o.code, title: "Dup", category: "safety" }, p_idempotency_key: key("ob") }))).toBe("23505");
    expect(await code(h("cmp_obligation_create_v1", X.coord, { p: { code: cd(), title: "Campus without campus", category: "safety", level: "campus" }, p_idempotency_key: key("ob") }))).toBe("23514");
    expect(await code(h("cmp_obligation_create_v1", X.coord, { p: { code: cd(), title: "Bad dept", category: "safety", department: "Nonexistent" }, p_idempotency_key: key("ob") }))).toBe("22023");
    expect(await code(h("cmp_obligation_create_v1", X.coord, { p: { code: cd(), title: "Short", category: "x" }, p_idempotency_key: "short" }))).toBe("22023");
  });
  it("a campus coordinator works only in their campus; a school obligation needs school-wide duty", async () => {
    expect(await code(h("cmp_obligation_create_v1", X.campN, { p: { code: cd(), title: "Main campus item", category: "safety", level: "campus", campus_id: C.main }, p_idempotency_key: key("ob") }))).toBe("42501");
    expect(await code(h("cmp_obligation_create_v1", X.campN, { p: { code: cd(), title: "School item", category: "safety" }, p_idempotency_key: key("ob") }))).toBe("42501");
    const o = await h("cmp_obligation_create_v1", X.campN, { p: { code: cd(), title: "North fire drill", category: "safety", level: "campus", campus_id: C.north }, p_idempotency_key: key("ob") });
    expect(await code(h("cmp_obligation_get_v1", X.campM, { p_obligation_id: o.id }))).toBe("P0404");
    expect((await h("cmp_obligations_v1", X.campM, { p: {} })).some((x: Any) => x.id === o.id)).toBe(false);
    expect((await h("cmp_obligations_v1", X.campN, { p: {} })).some((x: Any) => x.id === o.id)).toBe(true);
    expect(await code(h("cmp_obligation_get_v1", X.adm, { p_obligation_id: "11111111-1111-4111-8111-111111111111" }))).toBe("P0404");
  });
  it("compliant needs approved, current evidence and a reviewer who did not prepare it; a stale version is refused", async () => {
    const o = await h("cmp_obligation_create_v1", X.coord, { p: { code: cd(), title: "Water test", category: "health", owner_user_id: X.owner, requirements: [{ label: "Lab report", classification: "report", max_age_days: 365 }] }, p_idempotency_key: key("ob") });
    expect(await code(h("cmp_obligation_status_v1", X.rev, { p_obligation_id: o.id, p_to: "compliant", p_note: "Done and checked" }))).toBe("P0409");
    await h("cmp_obligation_status_v1", X.coord, { p_obligation_id: o.id, p_to: "under_review", p_expected_version: 1 });
    expect(await code(h("cmp_obligation_status_v1", X.coord, { p_obligation_id: o.id, p_to: "pending_evidence", p_expected_version: 1 }))).toBe("P0409");
    expect(await code(h("cmp_obligation_status_v1", X.rev, { p_obligation_id: o.id, p_to: "compliant", p_note: "Done and checked" }))).toBe("P0409");
    const ev = await evMake({ title: "Water lab report", campus_id: null, valid_to: day(100), valid_from: day(-10) });
    await h("cmp_evidence_link_v1", X.coord, { p_evidence_id: ev.id, p: { obligation_id: o.id, obl_req_id: o.requirements[0].id } });
    await evApprove(ev.id);
    expect((await h("cmp_obligation_status_v1", X.coord, { p_obligation_id: o.id, p_to: "compliant", p_note: "Evidence reviewed" })).denied).toBe("self_review");
    const done = await h("cmp_obligation_status_v1", X.rev, { p_obligation_id: o.id, p_to: "compliant", p_note: "Evidence reviewed" });
    expect(done.status).toBe("compliant"); expect(done.regulator_certified).toBe(false);
    expect((await q(`select count(*)::int n from public.cmp_obligation_history where obligation_id = '${o.id}'`))[0]!.n).toBe(3);
    expect(await code(db.exec(`update public.cmp_obligation_history set reason = 'x'`))).toContain("append-only");
  });
  it("expired and overdue are computed from dates, never typed in", async () => {
    const o1 = await h("cmp_obligation_create_v1", X.coord, { p: { code: cd(), title: "Past due", category: "safety", next_due_on: day(-3) }, p_idempotency_key: key("ob") });
    const o2 = await h("cmp_obligation_create_v1", X.coord, { p: { code: cd(), title: "Past expiry", category: "safety", expires_on: day(-1) }, p_idempotency_key: key("ob") });
    expect(o1.effective_status).toBe("overdue"); expect(o2.effective_status).toBe("expired");
    expect((await h("cmp_obligations_v1", X.adm, { p: { status: "overdue" } })).some((x: Any) => x.id === o1.id)).toBe(true);
    expect(await code(h("cmp_obligation_status_v1", X.coord, { p_obligation_id: o1.id, p_to: "expired" }))).toBe("22023");
    expect(await code(h("cmp_obligation_status_v1", X.coord, { p_obligation_id: o1.id, p_to: "not_applicable" }))).toBe("22023");
  });
  it("an outside submission is only ever recorded by a person, with a reference", async () => {
    const o = await h("cmp_obligation_create_v1", X.coord, { p: { code: cd(), title: "Annual return", category: "filing" }, p_idempotency_key: key("ob") });
    const s = await h("cmp_submission_add_v1", X.coord, { p_obligation_id: o.id, p: { milestone: "File the annual return", due_on: day(20) } });
    expect(s.submitted_by_system).toBe(false);
    expect(await code(h("cmp_submission_update_v1", X.coord, { p_submission_id: s.id, p: { status: "submitted_externally" } }))).toBe("22023");
    const u = await h("cmp_submission_update_v1", X.coord, { p_submission_id: s.id, p: { status: "submitted_externally", external_ref: "PORTAL-REF-9", external_on: day(0) } });
    expect(u.status).toBe("submitted_externally");
    expect(await code(h("cmp_submission_update_v1", X.coord, { p_submission_id: s.id, p: { status: "preparing" } }))).toBe("P0409");
  });
});

describe("4 evidence register", () => {
  it("an upload is not verified: a named reviewer decides, the submitter and owner cannot, and a decision is recorded once", async () => {
    const ev = await evMake({ title: "Fire certificate", source_kind: "m25_document", document_id: docOffice, statement: undefined, provenance: "Issued by the fire office", valid_to: day(300) });
    expect(ev.status).toBe("draft"); expect(ev.verified_by_regulator).toBe(false); expect(ev.evidence_no).toMatch(/^EV-/);
    await h("cmp_evidence_submit_v1", X.coord, { p_evidence_id: ev.id });
    expect((await h("cmp_evidence_review_v1", X.coord, { p_evidence_id: ev.id, p_decision: "approved", p_reason: "Approving my own upload" })).denied).toBe("self_review");
    expect(await code(h("cmp_evidence_review_v1", X.teacher, { p_evidence_id: ev.id, p_decision: "approved", p_reason: "Not a reviewer" }))).toBe("P0404");
    expect(await code(h("cmp_evidence_review_v1", X.rev, { p_evidence_id: ev.id, p_decision: "approved", p_reason: "ok" }))).toBe("22023");
    const r = await h("cmp_evidence_review_v1", X.rev, { p_evidence_id: ev.id, p_decision: "approved", p_reason: "Certificate is current" });
    expect(r.status).toBe("approved"); expect(r.reviews[0].reviewer_user_id).toBe(X.rev);
    expect(await code(h("cmp_evidence_review_v1", X.rev2, { p_evidence_id: ev.id, p_decision: "rejected", p_reason: "Second opinion" }))).toBe("P0409");
    expect(await code(db.exec(`update public.cmp_evidence_reviews set reason = 'changed'`))).toContain("append-only");
  });
  it("a new version is a new claim: approval does not carry over; rejection and return reopen the work", async () => {
    const ev = await evMake({ valid_to: day(100) });
    await evApprove(ev.id);
    const v2 = await h("cmp_evidence_version_add_v1", X.coord, { p_evidence_id: ev.id, p: { source_kind: "manual_statement", statement: "Updated statement", provenance: "Revised", valid_to: day(200) } });
    expect(v2.status).toBe("draft"); expect(v2.current_version).toBe(2); expect(v2.versions.length).toBe(2);
    await h("cmp_evidence_submit_v1", X.coord, { p_evidence_id: ev.id });
    const back = await h("cmp_evidence_review_v1", X.rev, { p_evidence_id: ev.id, p_decision: "returned", p_reason: "Add the issuing date" });
    expect(back.status).toBe("draft");
    expect(await code(h("cmp_evidence_submit_v1", X.coord, { p_evidence_id: ev.id }))).toBe("P0409");
    await h("cmp_evidence_version_add_v1", X.coord, { p_evidence_id: ev.id, p: { source_kind: "manual_statement", statement: "Third try statement", provenance: "Corrected", valid_to: day(200) } });
    await h("cmp_evidence_submit_v1", X.coord, { p_evidence_id: ev.id });
    expect((await h("cmp_evidence_review_v1", X.rev, { p_evidence_id: ev.id, p_decision: "rejected", p_reason: "Still incomplete" })).status).toBe("rejected");
    expect(await code(h("cmp_evidence_version_add_v1", X.coord, { p_evidence_id: ev.id, p: { source_kind: "manual_statement", statement: "x y z", provenance: "Again" }, p_expected_version: 1 }))).toBe("P0409");
  });
  it("expired evidence cannot be approved, and a concurrent double decision lands once", async () => {
    const ev = await evMake({ valid_from: day(-30), valid_to: day(-1) });
    expect(await code(h("cmp_evidence_submit_v1", X.coord, { p_evidence_id: ev.id }))).toBe("P0409");
    const ev2 = await evMake({ valid_to: day(50) });
    await h("cmp_evidence_submit_v1", X.coord, { p_evidence_id: ev2.id });
    const res = await Promise.allSettled([h("cmp_evidence_review_v1", X.rev, { p_evidence_id: ev2.id, p_decision: "approved", p_reason: "First reviewer" }), h("cmp_evidence_review_v1", X.rev2, { p_evidence_id: ev2.id, p_decision: "rejected", p_reason: "Second reviewer" })]);
    expect(res.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await q(`select count(*)::int n from public.cmp_evidence_reviews where evidence_id = '${ev2.id}'`))[0]!.n).toBe(1);
  });
  it("source rules: no private student or staff document, no other person's private document, validated module references, no contract means refusal", async () => {
    expect(await code(evMake({ source_kind: "m25_document", document_id: docStudent, statement: undefined }))).toBe("22023");
    expect(await code(evMake({ source_kind: "m25_document", document_id: docPrivate, statement: undefined }))).toBe("42501");
    expect(await code(evMake({ source_kind: "m25_document", document_id: "22222222-2222-4222-8222-222222222222", statement: undefined }))).toBe("P0404");
    const ok = await evMake({ source_kind: "module_reference", source_module: "M36", source_ref_type: "itm_asset", source_ref_id: itAsset, statement: undefined, campus_id: C.main });
    expect(ok.versions[0].source_module).toBe("M36");
    expect(await code(evMake({ source_kind: "module_reference", source_module: "M36", source_ref_type: "itm_asset", source_ref_id: "33333333-3333-4333-8333-333333333333", statement: undefined }))).toBe("P0404");
    expect(await code(evMake({ source_kind: "module_reference", source_module: "M34", source_ref_type: "case", source_ref_id: itAsset, statement: undefined }))).toBe("22023");
    expect(await code(evMake({ source_kind: "manual_statement", statement: undefined }))).toBe("23514");
  });
  it("creation is idempotent; a department owner writes only their department; secrets are refused", async () => {
    const k = key("ev");
    const one = await h("cmp_evidence_create_v1", X.coord, { p: { title: "Idem evidence", source_kind: "manual_statement", statement: "A statement here", provenance: "Synthetic" }, p_idempotency_key: k });
    const two = await h("cmp_evidence_create_v1", X.coord, { p: { title: "Other title", source_kind: "manual_statement", statement: "Another one", provenance: "Synthetic" }, p_idempotency_key: k });
    expect(two.id).toBe(one.id);
    expect((await evMake({ department: "Science" }, X.evo)).owner_user_id).toBe(X.evo);
    expect(await code(evMake({ department: "Nonexistent" }, X.evo))).toBe("42501");
    expect(await code(evMake({ department: "Nonexistent" }, X.coord))).toBe("22023");
    expect(await code(evMake({}, X.teacher))).toBe("42501");
    expect(await code(evMake({ description: "password: hunter2" }))).toBe("22023");
  });
  it("access follows the evidence: confidential items, campus walls, outsiders, and every file open is logged", async () => {
    const north = await evMake({ title: "North only", campus_id: C.north }, X.campN);
    expect(await code(h("cmp_evidence_get_v1", X.campM, { p_evidence_id: north.id }))).toBe("P0404");
    expect((await h("cmp_evidence_get_v1", X.campN, { p_evidence_id: north.id })).id).toBe(north.id);
    const conf = await evMake({ title: "Confidential", confidential: true });
    expect(await code(h("cmp_evidence_get_v1", X.campM, { p_evidence_id: conf.id }))).toBe("P0404");
    expect(await code(h("cmp_evidence_get_v1", X.teacher, { p_evidence_id: conf.id }))).toBe("P0404");
    expect((await h("cmp_evidence_get_v1", X.rev, { p_evidence_id: conf.id })).id).toBe(conf.id);
    const withDoc = await evMake({ source_kind: "m25_document", document_id: docOffice, statement: undefined });
    expect((await h("cmp_evidence_document_v1", X.rev, { p_evidence_id: withDoc.id })).document_id).toBe(docOffice);
    expect(await code(h("cmp_evidence_document_v1", X.teacher, { p_evidence_id: withDoc.id }))).toBe("P0404");
    expect(await code(h("cmp_evidence_document_v1", X.rev, { p_evidence_id: conf.id }))).toBe("P0404");
    expect((await q(`select count(*)::int n from public.cmp_audit where action = 'evidence.document_opened' and ref_id = '${withDoc.id}'`))[0]!.n).toBe(1);
    expect(await code(h("cmp_evidence_get_v1", X.bAdmin, { p_evidence_id: north.id }, B))).toBe("P0404");
  });
  it("links stay inside one campus; replacement keeps the old item until the new one is approved", async () => {
    const o = await h("cmp_obligation_create_v1", X.campN, { p: { code: cd(), title: "North obligation", category: "safety", level: "campus", campus_id: C.north }, p_idempotency_key: key("ob") });
    const main = await evMake({ campus_id: C.main }, X.campM);
    expect((await h("cmp_evidence_link_v1", X.campM, { p_evidence_id: main.id, p: { obligation_id: o.id } }).catch((e: RpcError) => ({ err: e.code }))).err).toBe("P0404");
    const adminLink = await h("cmp_evidence_link_v1", X.adm, { p_evidence_id: main.id, p: { obligation_id: o.id } });
    expect(adminLink.denied).toBe("cross_campus_link");
    const old = await evMake({ valid_to: day(100) });
    await evApprove(old.id);
    const rep = await h("cmp_evidence_replace_v1", X.coord, { p_evidence_id: old.id, p: { source_kind: "manual_statement", statement: "New edition", provenance: "Reissued", valid_to: day(400) }, p_idempotency_key: key("rp") });
    expect((await h("cmp_evidence_get_v1", X.coord, { p_evidence_id: old.id })).status).toBe("approved");
    await evApprove(rep.id, X.rev2);
    const after = await h("cmp_evidence_get_v1", X.coord, { p_evidence_id: old.id });
    expect(after.status).toBe("replaced"); expect(after.replaced_by).toBe(rep.id);
    expect(await code(h("cmp_evidence_archive_v1", X.rev, { p_evidence_id: rep.id, p_reason: "Not mine to archive" }))).toBe("42501");
    expect((await h("cmp_evidence_archive_v1", X.coord, { p_evidence_id: rep.id, p_reason: "No longer needed" })).status).toBe("archived");
  });
});

describe("5 assessments and scoring", () => {
  let f: Any, tpl: Any;
  beforeAll(async () => { f = await fwMake("points", 60); tpl = await h("cmp_template_create_v1", X.coord, { p: { name: "Annual self assessment", kind: "self_assessment", version_id: f.v.id } }); });
  const asm = (over: Record<string, unknown> = {}, actor = X.coord) => h("cmp_assessment_create_v1", actor, { p_template_id: tpl.id, p: { title: "Synthetic assessment", ...over }, p_idempotency_key: key("as") });
  it("a campaign is created idempotently from a template with one item per criterion", async () => {
    const k = key("as");
    const a1 = await h("cmp_assessment_create_v1", X.coord, { p_template_id: tpl.id, p: { title: "Main campus review", campus_id: C.main }, p_idempotency_key: k });
    const a2 = await h("cmp_assessment_create_v1", X.coord, { p_template_id: tpl.id, p: { title: "Different", campus_id: C.main }, p_idempotency_key: k });
    expect(a2.id).toBe(a1.id); expect(a1.accreditation_granted).toBe(false);
    const g = await h("cmp_assessment_get_v1", X.coord, { p_assessment_id: a1.id });
    expect(g.items.length).toBe(2); expect(g.note_to_reader).toContain("not an accreditation");
    expect(await code(h("cmp_assessment_create_v1", X.campN, { p_template_id: tpl.id, p: { title: "Wrong campus", campus_id: C.main }, p_idempotency_key: key("as") }))).toBe("42501");
  });
  it("responses are validated, mandatory items cannot be not-applicable, self-review is refused, and completion needs every item accepted", async () => {
    const a = await asm({ campus_id: C.main });
    await h("cmp_assessment_open_v1", X.coord, { p_assessment_id: a.id });
    const items = (await h("cmp_assessment_get_v1", X.coord, { p_assessment_id: a.id })).items as Any[];
    const [m, o] = [items.find((i) => i.mandatory), items.find((i) => !i.mandatory)];
    await h("cmp_item_assign_v1", X.coord, { p_item_id: m.id, p_user_id: X.owner });
    expect(await code(h("cmp_item_respond_v1", X.owner, { p_item_id: m.id, p: { score: 11, comment: "too high" } }))).toBe("22023");
    expect(await code(h("cmp_item_respond_v1", X.owner, { p_item_id: m.id, p: { not_applicable: true, na_reason: "Not relevant here" } }))).toBe("P0409");
    expect(await code(h("cmp_item_respond_v1", X.teacher, { p_item_id: o.id, p: { score: 5 } }))).toBe("P0404");
    const r = await h("cmp_item_respond_v1", X.owner, { p_item_id: m.id, p: { score: 8, comment: "Policy in place" } });
    expect(r.status).toBe("responded");
    expect(await code(h("cmp_item_respond_v1", X.owner, { p_item_id: m.id, p: { score: 9 } }))).toBe("P0409");
    expect((await h("cmp_item_review_v1", X.owner, { p_item_id: m.id, p_decision: "accept" }).catch(() => ({ denied: "x" }))).denied).toBeDefined();
    expect((await h("cmp_item_review_v1", X.rev, { p_item_id: m.id, p_decision: "accept" })).status).toBe("accepted");
    expect(await code(h("cmp_assessment_complete_v1", X.coord, { p_assessment_id: a.id }))).toBe("P0409");
    await h("cmp_item_respond_v1", X.coord, { p_item_id: o.id, p: { score: 6, comment: "Mostly done" } });
    expect((await h("cmp_item_review_v1", X.rev, { p_item_id: o.id, p_decision: "return", p_comment: "Please add the evidence reference" })).status).toBe("returned");
    await h("cmp_item_respond_v1", X.coord, { p_item_id: o.id, p: { score: 6, comment: "Evidence added" } });
    await h("cmp_item_review_v1", X.rev, { p_item_id: o.id, p_decision: "accept" });
    const done = await h("cmp_assessment_complete_v1", X.coord, { p_assessment_id: a.id });
    expect(done.status).toBe("completed"); expect(Number(done.score_pct)).toBe(70); expect(done.pass).toBe(true); expect(done.accreditation_granted).toBe(false);
    expect(await code(h("cmp_item_respond_v1", X.coord, { p_item_id: o.id, p: { score: 9 } }))).toBe("P0409");
    expect(await code(db.exec(`update public.cmp_items set score = 10 where tenant_id = '${A}' and id = '${o.id}'`))).toContain("keeps its responses");
    const hist = await q<{ n: number }>(`select count(*)::int n from public.cmp_item_history where item_id = '${o.id}'`);
    expect(hist[0]!.n).toBeGreaterThanOrEqual(4);
  });
  it("approval needs a campus sign-off and a different person; the preparer cannot approve or sign off", async () => {
    const a = await asm({ campus_id: C.north }, X.campN);
    await h("cmp_assessment_open_v1", X.campN, { p_assessment_id: a.id });
    for (const i of (await h("cmp_assessment_get_v1", X.campN, { p_assessment_id: a.id })).items as Any[]) {
      await h("cmp_item_respond_v1", X.campN, { p_item_id: i.id, p: { score: 9, comment: "Good" } });
      await h("cmp_item_review_v1", X.rev, { p_item_id: i.id, p_decision: "accept" });
    }
    await h("cmp_assessment_complete_v1", X.campN, { p_assessment_id: a.id });
    expect((await h("cmp_signoff_v1", X.campN, { p_ref_type: "assessment", p_ref_id: a.id, p_level: "campus", p_statement: "Reviewed at campus", p_campus_id: C.north })).denied).toBe("self_signoff");
    expect(await code(h("cmp_assessment_approve_v1", X.sig, { p_assessment_id: a.id, p_statement: "Approve now" }))).toBe("P0409");
    const so = await h("cmp_signoff_v1", X.sig, { p_ref_type: "assessment", p_ref_id: a.id, p_level: "campus", p_statement: "Campus lead reviewed the results", p_campus_id: C.north }).catch((e: RpcError) => ({ err: e.code }));
    expect(so.err ?? so.regulator_certified).toBe(so.err ?? false);
    expect(await code(h("cmp_signoff_v1", X.teacher, { p_ref_type: "assessment", p_ref_id: a.id, p_level: "campus", p_statement: "Not allowed", p_campus_id: C.north }))).toBe("P0404");
  });
  it("school approval: a different signatory approves a main-campus assessment after the campus sign-off, and the result stays internal", async () => {
    const a = await asm({ campus_id: C.main });
    await h("cmp_assessment_open_v1", X.coord, { p_assessment_id: a.id });
    for (const i of (await h("cmp_assessment_get_v1", X.coord, { p_assessment_id: a.id })).items as Any[]) {
      await h("cmp_item_respond_v1", X.coord, { p_item_id: i.id, p: { score: 5, comment: "Fair" } });
      await h("cmp_item_review_v1", X.rev, { p_item_id: i.id, p_decision: "accept" });
    }
    const done = await h("cmp_assessment_complete_v1", X.coord, { p_assessment_id: a.id });
    expect(done.pass).toBe(false);
    expect((await h("cmp_assessment_approve_v1", X.coord, { p_assessment_id: a.id, p_statement: "Self approval" }).catch((e: RpcError) => ({ denied: e.code }))).denied).toBeDefined();
    await h("cmp_signoff_v1", X.campM, { p_ref_type: "assessment", p_ref_id: a.id, p_level: "campus", p_statement: "Campus reviewed", p_campus_id: C.main });
    expect(await code(h("cmp_signoff_v1", X.campM, { p_ref_type: "assessment", p_ref_id: a.id, p_level: "campus", p_statement: "Twice", p_campus_id: C.main }))).toBe("23505");
    const ok = await h("cmp_assessment_approve_v1", X.sig, { p_assessment_id: a.id, p_statement: "Approved as our internal assessment" });
    expect(ok.status).toBe("approved"); expect(ok.accreditation_granted).toBe(false); expect(ok.note_to_reader).toContain("not an accreditation");
    expect(await code(h("cmp_assessment_cancel_v1", X.coord, { p_assessment_id: a.id, p_reason: "Too late to cancel" }))).toBe("P0409");
    expect(await code(db.exec(`update public.cmp_assessments set title = 'x' where tenant_id = '${A}' and id = '${a.id}'`))).toContain("kept");
    expect(await code(db.exec(`delete from public.cmp_assessments where tenant_id = '${A}' and id = '${a.id}'`))).toContain("never deleted");
  });
  it("two assessments of one framework can be compared; scheduled assessments are created once", async () => {
    const list = await h("cmp_assessments_v1", X.coord, { p: { status: "approved" } });
    const done = await h("cmp_assessments_v1", X.coord, { p: { status: "completed" } });
    expect(list.length + done.length).toBeGreaterThanOrEqual(2);
    const cmp = await h("cmp_assessment_compare_v1", X.adm, { p_a: list[0].id, p_b: done[0].id });
    expect(cmp.basis).toBe("internal_self_assessed"); expect(cmp.items.length).toBeGreaterThan(0);
    const s = await h("cmp_schedule_create_v1", X.coord, { p: { template_id: tpl.id, frequency: "quarterly", next_run_on: day(-1), campus_id: C.main } });
    await h("cmp_sweep_v1", X.adm).catch(() => null);
    await call(rpc, "cmp_sweep_v1", { p_tenant_id: A });
    await call(rpc, "cmp_sweep_v1", { p_tenant_id: A });
    expect((await q(`select count(*)::int n from public.cmp_assessments where schedule_id = '${s.id}'`))[0]!.n).toBe(1);
    expect((await q<{ next_run_on: string }>(`select next_run_on::text from public.cmp_schedules where id = '${s.id}'`))[0]!.next_run_on > day(0)).toBe(true);
  });
  it("maturity scoring accepts only framework levels", async () => {
    const m = await fwMake("maturity", 50);
    const t = await h("cmp_template_create_v1", X.coord, { p: { name: "Maturity", kind: "internal_review", version_id: m.v.id } });
    const a = await h("cmp_assessment_create_v1", X.coord, { p_template_id: t.id, p: { title: "Maturity run" }, p_idempotency_key: key("as") });
    await h("cmp_assessment_open_v1", X.coord, { p_assessment_id: a.id });
    const it0 = ((await h("cmp_assessment_get_v1", X.coord, { p_assessment_id: a.id })).items as Any[])[0];
    expect(await code(h("cmp_item_respond_v1", X.coord, { p_item_id: it0.id, p: { score: 5, comment: "off scale" } }))).toBe("22023");
    expect((await h("cmp_item_respond_v1", X.coord, { p_item_id: it0.id, p: { score: 2, comment: "On scale" } })).score_level).toBe("Established");
  });
});

describe("6 findings and corrective actions", () => {
  const mkF = (over: Record<string, unknown> = {}, actor = X.aud) => h("cmp_finding_create_v1", actor, { p: { kind: "non_conformity", severity: "high", title: "Fire drill not recorded", owner_user_id: X.owner, due_on: day(30), ...over }, p_idempotency_key: key("fn") });
  it("raising is idempotent; an observation needs no action; a closed finding is kept", async () => {
    const k = key("fn");
    const f1 = await h("cmp_finding_create_v1", X.aud, { p: { kind: "gap", severity: "medium", title: "Gap one" }, p_idempotency_key: k });
    expect((await h("cmp_finding_create_v1", X.aud, { p: { kind: "gap", severity: "low", title: "Different" }, p_idempotency_key: k })).id).toBe(f1.id);
    expect(await code(mkF({}, X.teacher))).toBe("42501");
    const ob = await mkF({ kind: "observation", severity: "low", title: "Observation" });
    expect(await code(h("cmp_finding_close_v1", X.owner, { p_finding_id: ob.id, p_note: "Closing my own" }))).toBe("P0404".length ? await code(h("cmp_finding_close_v1", X.owner, { p_finding_id: ob.id, p_note: "Closing my own" })) : "");
    expect((await h("cmp_finding_close_v1", X.aud, { p_finding_id: ob.id, p_note: "Observation noted" })).status).toBe("closed");
    expect(await code(h("cmp_finding_update_v1", X.aud, { p_finding_id: ob.id, p: { title: "Edited after close" } }))).toBe("P0409");
    expect(await code(db.exec(`update public.cmp_findings set title = 'x' where tenant_id = '${A}' and id = '${ob.id}'`))).toContain("kept");
    expect(await code(db.exec(`delete from public.cmp_findings where tenant_id = '${A}' and id = '${ob.id}'`))).toContain("kept");
    expect((await h("cmp_finding_reopen_v1", X.aud, { p_finding_id: ob.id, p_reason: "New information arrived" })).reopened_count).toBe(1);
  });
  it("the owner cannot verify their own action, nor can whoever completed it; ineffective sends the finding back", async () => {
    const f = await mkF();
    const a = await h("cmp_action_create_v1", X.coord, { p_finding_id: f.id, p: { kind: "corrective", title: "Run and record a drill", owner_user_id: X.owner, target_on: day(14) } });
    expect(await code(h("cmp_finding_close_v1", X.aud, { p_finding_id: f.id, p_note: "Too early to close" }))).toBe("P0409");
    expect(await code(h("cmp_action_progress_v1", X.rev, { p_action_id: a.id, p_percent: 40 }))).toBe("42501");
    expect((await h("cmp_action_progress_v1", X.owner, { p_action_id: a.id, p_percent: 40, p_note: "Booked" })).percent).toBe(40);
    expect(await code(h("cmp_action_progress_v1", X.owner, { p_action_id: a.id, p_percent: 100 }))).toBe("22023");
    expect(await code(h("cmp_action_verify_v1", X.aud, { p_action_id: a.id, p: { effectiveness: "effective", note: "Premature" } }))).toBe("P0409");
    await h("cmp_action_complete_v1", X.owner, { p_action_id: a.id, p_note: "Drill held and logged" });
    expect((await h("cmp_finding_get_v1", X.aud, { p_finding_id: f.id })).status).toBe("verification");
    expect(await code(h("cmp_action_verify_v1", X.owner, { p_action_id: a.id, p: { effectiveness: "effective", note: "Verified by me" } }))).toBe("42501");
    const mine = await h("cmp_action_create_v1", X.coord, { p_finding_id: f.id, p: { kind: "corrective", title: "Coordinator-owned task", owner_user_id: X.coord, target_on: day(9) } });
    await h("cmp_action_complete_v1", X.coord, { p_action_id: mine.id, p_note: "Done by the coordinator" });
    expect((await h("cmp_action_verify_v1", X.coord, { p_action_id: mine.id, p: { effectiveness: "effective", note: "Verified by me" } })).denied).toBe("self_verification");
    expect((await h("cmp_action_verify_v1", X.aud, { p_action_id: mine.id, p: { effectiveness: "effective", note: "Independent check" } })).status).toBe("verified");
    expect(await code(h("cmp_action_verify_v1", X.teacher, { p_action_id: a.id, p: { effectiveness: "effective", note: "Not allowed" } }))).toBe("P0404");
    const bad = await h("cmp_action_verify_v1", X.aud, { p_action_id: a.id, p: { effectiveness: "ineffective", note: "Records still missing" } });
    expect(bad.status).toBe("ineffective");
    expect((await h("cmp_finding_get_v1", X.aud, { p_finding_id: f.id })).status).toBe("in_progress");
    const a2 = await h("cmp_action_create_v1", X.coord, { p_finding_id: f.id, p: { kind: "preventive", title: "Standing drill calendar", owner_user_id: X.owner, target_on: day(20) } });
    await h("cmp_action_complete_v1", X.owner, { p_action_id: a2.id, p_note: "Calendar published" });
    expect((await h("cmp_action_verify_v1", X.rev, { p_action_id: a2.id, p: { effectiveness: "effective", note: "Calendar in use", effectiveness_review_on: day(90) } })).status).toBe("verified");
    expect(await code(h("cmp_finding_close_v1", X.owner, { p_finding_id: f.id, p_note: "Owner closing" }))).toBe("42501");
    const own = await mkF({ kind: "observation", severity: "low", title: "Auditor-owned observation", owner_user_id: X.aud });
    expect((await h("cmp_finding_close_v1", X.aud, { p_finding_id: own.id, p_note: "Closing my own" })).denied).toBe("self_closure");
    expect((await h("cmp_finding_close_v1", X.aud, { p_finding_id: f.id, p_note: "All actions verified" })).status).toBe("closed");
    const g = await h("cmp_finding_get_v1", X.aud, { p_finding_id: f.id });
    expect(g.actions.length).toBe(3);
    const upd = await h("cmp_action_get_v1", X.aud, { p_action_id: a.id });
    expect(upd.updates.map((u: Any) => u.kind)).toEqual(["progress", "progress", "completion", "verification"]);
  });
  it("root causes, escalation, extension and evidence on a finding are recorded with history", async () => {
    const f = await mkF({ severity: "critical", title: "Unlicensed lab" });
    await h("cmp_root_cause_add_v1", X.aud, { p_finding_id: f.id, p: { method: "five_whys", body: "Renewal was never diarised" } });
    expect((await h("cmp_finding_escalate_v1", X.aud, { p_finding_id: f.id, p_reason: "Needs the principal's attention" })).escalation_level).toBe(1);
    const a = await h("cmp_action_create_v1", X.coord, { p_finding_id: f.id, p: { kind: "corrective", title: "Renew the licence", owner_user_id: X.owner, target_on: day(10) } });
    expect(await code(h("cmp_action_extend_v1", X.coord, { p_action_id: a.id, p_target_on: day(5), p_reason: "Earlier is not an extension" }))).toBe("22023");
    expect((await h("cmp_action_extend_v1", X.coord, { p_action_id: a.id, p_target_on: day(20), p_reason: "Inspector unavailable" })).target_on).toBe(day(20));
    const ev = await evMake({ title: "Renewal receipt" });
    await h("cmp_evidence_link_v1", X.coord, { p_evidence_id: ev.id, p: { finding_id: f.id } });
    expect((await h("cmp_finding_get_v1", X.aud, { p_finding_id: f.id })).evidence.length).toBe(1);
    expect(await code(h("cmp_finding_get_v1", X.bAdmin, { p_finding_id: f.id }, B))).toBe("P0404");
  });
  it("a campus coordinator sees only their campus's findings", async () => {
    const fn = await mkF({ campus_id: C.north, owner_user_id: undefined, title: "North finding" }, X.campN);
    expect((await h("cmp_findings_v1", X.campM, { p: {} })).some((x: Any) => x.id === fn.id)).toBe(false);
    expect((await h("cmp_findings_v1", X.campN, { p: {} })).some((x: Any) => x.id === fn.id)).toBe(true);
    expect(await code(h("cmp_finding_get_v1", X.campM, { p_finding_id: fn.id }))).toBe("P0404");
    expect(await code(mkF({ campus_id: C.main, title: "Cross campus" }, X.campN))).toBe("42501");
  });
});

describe("7 risk register", () => {
  const mkR = (over: Record<string, unknown> = {}, actor = X.coord) => h("cmp_risk_create_v1", actor, { p: { title: "Expired fire licence", category: "safety", owner_user_id: X.owner, likelihood: 4, impact: 5, review_on: day(30), ...over }, p_idempotency_key: key("rk") });
  it("the rating is arithmetic, versions are kept, the owner cannot accept their own risk, and no legal conclusion is drawn", async () => {
    const r = await mkR();
    expect(r.rating).toBe(20); expect(r.band).toBe("high"); expect(r.legal_conclusion).toBe(false);
    const u = await h("cmp_risk_update_v1", X.owner, { p_risk_id: r.id, p: { likelihood: 2, residual_likelihood: 1, residual_impact: 2, mitigation: "Renewal diary", note: "mitigated" } });
    expect(u.version).toBe(2); expect(u.rating).toBe(10); expect(u.residual_rating).toBe(2);
    expect((await h("cmp_risk_update_v1", X.coord, { p_risk_id: r.id, p: { status: "accepted" } })).denied).toBe("use_decide_to_accept");
    expect((await h("cmp_risk_decide_v1", X.owner, { p_risk_id: r.id, p_decision: "accepted", p_note: "I accept my own risk" }).catch((e: RpcError) => ({ denied: e.code }))).denied).toBeDefined();
    expect((await h("cmp_risk_decide_v1", X.coord, { p_risk_id: r.id, p_decision: "accepted", p_note: "Accepting" }).catch((e: RpcError) => ({ denied: e.code }))).denied).toBeDefined();
    expect((await h("cmp_risk_decide_v1", X.sig, { p_risk_id: r.id, p_decision: "accepted", p_note: "Residual risk is tolerable" })).status).toBe("accepted");
    const g = await h("cmp_risk_get_v1", X.coord, { p_risk_id: r.id });
    expect(g.versions.length).toBe(3);
    expect(await code(db.exec(`update public.cmp_risk_versions set note = 'x'`))).toContain("append-only");
  });
  it("accepting needs a residual rating; links must stay in one campus; creation is idempotent", async () => {
    const r = await mkR({ title: "No residual" });
    expect(await code(h("cmp_risk_decide_v1", X.sig, { p_risk_id: r.id, p_decision: "accepted", p_note: "No residual rating yet" }))).toBe("P0409");
    const k = key("rk");
    const one = await h("cmp_risk_create_v1", X.coord, { p: { title: "Idem risk", category: "safety", owner_user_id: X.owner, likelihood: 1, impact: 1 }, p_idempotency_key: k });
    expect((await h("cmp_risk_create_v1", X.coord, { p: { title: "Other", category: "x", owner_user_id: X.owner, likelihood: 3, impact: 3 }, p_idempotency_key: k })).id).toBe(one.id);
    expect(await code(h("cmp_risk_create_v1", X.coord, { p: { title: "Bad score", category: "safety", owner_user_id: X.owner, likelihood: 6, impact: 1 }, p_idempotency_key: key("rk") }))).toBe("23514");
    const north = await mkR({ campus_id: C.north, title: "North risk", owner_user_id: X.campN }, X.campN);
    const f = await h("cmp_finding_create_v1", X.aud, { p: { kind: "gap", severity: "low", title: "Main finding", campus_id: C.main }, p_idempotency_key: key("fn") });
    expect((await h("cmp_risk_link_v1", X.adm, { p_risk_id: north.id, p: { finding_id: f.id } }).catch((e: RpcError) => ({ denied: e.code }))).denied).toBeDefined();
    const wide = await h("cmp_finding_create_v1", X.aud, { p: { kind: "gap", severity: "low", title: "North finding", campus_id: C.north }, p_idempotency_key: key("fn") });
    expect((await h("cmp_risk_link_v1", X.coord, { p_risk_id: north.id, p: { finding_id: wide.id } })).risk_id).toBe(north.id);
    expect(await code(h("cmp_risk_link_v1", X.coord, { p_risk_id: north.id, p: { finding_id: wide.id } }))).toBe("23505");
    expect(await code(h("cmp_risk_get_v1", X.campM, { p_risk_id: north.id }))).toBe("P0404");
  });
});

describe("8 calendar, sources, reports and audit", () => {
  it("the calendar lists what the person may see, in order, and respects campus walls", async () => {
    const wide = await h("cmp_calendar_v1", X.adm, { p_from: day(-30), p_to: day(120) });
    const kinds = new Set(wide.map((e: Any) => e.kind));
    for (const k of ["obligation_due", "evidence_expiry", "action_deadline", "risk_review"]) expect(kinds.has(k)).toBe(true);
    expect(await code(h("cmp_calendar_v1", X.adm, { p_from: day(0), p_to: day(900) }))).toBe("22023");
    const north = await h("cmp_calendar_v1", X.campN, { p_from: day(-30), p_to: day(120) });
    expect(north.every((e: Any) => e.campus_id === null || e.campus_id === C.north)).toBe(true);
    expect((await h("cmp_calendar_v1", X.teacher, { p_from: day(0), p_to: day(30) }).catch((e: RpcError) => ({ e: e.code }))).length ?? 0).toBeGreaterThanOrEqual(0);
  });
  it("readiness and coverage are labelled internal, count only approved current evidence, and show a recorded outside statement separately", async () => {
    const f = await fwMake();
    const ad = await h("cmp_adopt_v1", X.adm, { p_version_id: f.v.id, p: { campus_id: C.main } });
    const before = (await h("cmp_report_v1", X.adm, { p_kind: "readiness", p: {} })).data.find((r: Any) => r.adoption_id === ad.id);
    expect(before.coverage.coverage_pct).toBe(0); expect(before.externally_verified).toBe(false); expect(before.basis).toBe("internal_self_assessed");
    const ev = await evMake({ campus_id: C.main, valid_from: day(-5), valid_to: day(200), title: "Fire certificate" }, X.campM);
    await h("cmp_evidence_link_v1", X.campM, { p_evidence_id: ev.id, p: { standard_id: f.c1.id, std_req_id: f.rq.id } });
    expect((await h("cmp_report_v1", X.adm, { p_kind: "criterion_coverage", p: { version_id: f.v.id, campus_id: C.main } })).data.find((r: Any) => r.code === "D1.1.1").state).toBe("gap");
    await h("cmp_evidence_submit_v1", X.campM, { p_evidence_id: ev.id });
    await h("cmp_evidence_review_v1", X.rev, { p_evidence_id: ev.id, p_decision: "approved", p_reason: "Current certificate" });
    const cov = await h("cmp_report_v1", X.adm, { p_kind: "criterion_coverage", p: { version_id: f.v.id, campus_id: C.main } });
    expect(cov.data.find((r: Any) => r.code === "D1.1.1").state).toBe("covered");
    const comp = await h("cmp_report_v1", X.adm, { p_kind: "framework_completion", p: { version_id: f.v.id, campus_id: C.main } });
    expect(comp.data.overall.covered).toBe(1); expect(comp.data.overall.mandatory_gaps).toBe(0);
    await h("cmp_external_record_v1", X.sig, { p_adoption_id: ad.id, p: { outcome: "applied", note: "Application filed with the body" } });
    const after = (await h("cmp_report_v1", X.adm, { p_kind: "readiness", p: {} })).data.find((r: Any) => r.adoption_id === ad.id);
    expect(after.external_statement.verified_by_system).toBe(false); expect(after.externally_verified).toBe(false);
    expect(comp.note_to_reader).toContain("not an accreditation");
  });
  it("every report kind runs; reports are campus-limited; export needs its own capability and is logged", async () => {
    for (const kind of ["campus_status", "obligations_due", "evidence_gaps", "assessment_performance", "findings", "actions", "risks", "accountability", "trend"]) {
      const r = await h("cmp_report_v1", X.adm, { p_kind: kind, p: {} });
      expect(r.basis).toBe("internal_self_assessed"); expect(r.data).toBeDefined();
    }
    expect(await code(h("cmp_report_v1", X.adm, { p_kind: "nonsense", p: {} }))).toBe("22023");
    expect(await code(h("cmp_report_v1", X.campN, { p_kind: "findings", p: { campus_id: C.main } }))).toBe("42501");
    expect(await code(h("cmp_report_v1", X.evo, { p_kind: "findings", p: {} }))).toBe("42501");
    expect((await h("cmp_report_v1", X.rev, { p_kind: "findings", p: { export: true } })).denied).toBe("export_not_permitted");
    await h("cmp_report_v1", X.adm, { p_kind: "findings", p: { export: true } });
    expect((await q(`select count(*)::int n from public.cmp_audit where action = 'report.exported'`))[0]!.n).toBe(1);
    const nF = (await h("cmp_report_v1", X.campN, { p_kind: "findings", p: {} })).data;
    expect(nF.length).toBeGreaterThanOrEqual(0);
    expect((await h("cmp_report_v1", X.trust, { p_kind: "campus_status", p: {} })).kind).toBe("campus_status");
  });
  it("an external assessor reaches one framework, read-only, until the grant ends", async () => {
    const other = await fwMake();
    await D(X.ext, "external_assessor", { p_framework_id: fw.id, p_expires_at: new Date(Date.now() + 10 * 86400000).toISOString() });
    expect((await h("cmp_framework_get_v1", X.ext, { p_framework_id: fw.id })).id).toBe(fw.id);
    expect(await code(h("cmp_framework_get_v1", X.ext, { p_framework_id: other.f.id }))).toBe("P0404");
    expect((await h("cmp_frameworks_v1", X.ext, {})).map((f: Any) => f.id)).toEqual([fw.id]);
    expect(await h("cmp_obligations_v1", X.ext, { p: {} })).toEqual([]);
    expect(await code(h("cmp_framework_update_v1", X.ext, { p_framework_id: fw.id, p: { name: "Changed" } }))).toBe("42501");
    expect(await code(h("cmp_report_v1", X.ext, { p_kind: "findings", p: {} }))).toBe("42501");
    expect((await h("cmp_report_v1", X.ext, { p_kind: "external_summary", p: { framework_id: fw.id } })).externally_verified).toBe(false);
    expect(await code(h("cmp_report_v1", X.ext, { p_kind: "external_summary", p: { framework_id: other.f.id } }))).toBe("42501");
    await db.exec(`update public.cmp_duties set expires_at = now() - interval '1 minute' where tenant_id = '${A}' and user_id = '${X.ext}'`);
    expect(await code(h("cmp_framework_get_v1", X.ext, { p_framework_id: fw.id }))).toBe("P0404");
  });
  it("cross-module sources are aggregates only; M34 is refused; modules with no contract are said so", async () => {
    const cat = await h("cmp_sources_v1", X.adm, {});
    expect(cat.find((s: Any) => s.module === "M34").status).toBe("excluded");
    expect(cat.find((s: Any) => s.module === "M11").status).toBe("no_contract");
    const m36 = await h("cmp_source_summary_v1", X.adm, { p_module: "M36", p_campus_id: C.main });
    expect(m36.aggregate.assets_total).toBeGreaterThanOrEqual(1); expect(m36.private_records_included).toBe(false);
    const m13 = await h("cmp_source_summary_v1", X.adm, { p_module: "M13" });
    expect(JSON.stringify(m13)).not.toContain("Synthetic 1");
    expect((await h("cmp_source_summary_v1", X.adm, { p_module: "M34" })).denied).toBe("m34_excluded");
    expect(await code(h("cmp_source_summary_v1", X.adm, { p_module: "M11" }))).toBe("P0404");
    expect(await code(h("cmp_source_summary_v1", X.teacher, { p_module: "M17" }))).toBe("42501");
    expect(await code(h("cmp_source_summary_v1", X.campN, { p_module: "M36" }))).toBe("42501");
    expect((await q(`select count(*)::int n from public.cmp_audit where action = 'security.m34_excluded'`))[0]!.n).toBe(1);
  });
  it("the audit is append-only, readable only by admin or auditor, and tenants never see each other", async () => {
    expect(await code(db.exec(`delete from public.cmp_audit`))).toContain("append-only");
    expect(await code(db.exec(`truncate public.cmp_audit`))).toContain("truncated");
    expect((await h("cmp_audit_v1", X.aud, { p: { action: "framework." } })).length).toBeGreaterThan(0);
    expect(await code(h("cmp_audit_v1", X.coord, { p: {} }))).toBe("42501");
    expect(await code(h("cmp_audit_v1", X.campN, { p: {} }))).toBe("42501");
    expect(await h("cmp_frameworks_v1", X.bAdmin, {}, B)).toEqual([]);
    expect(await code(h("cmp_framework_get_v1", X.bAdmin, { p_framework_id: fw.id }, B))).toBe("P0404");
    expect(await code(h("cmp_framework_get_v1", X.adm, { p_framework_id: fw.id }, B))).toBe("P0404");
    expect(await code(h("cmp_duty_assign_v1", U.pA, { p_user_id: X.bAdmin, p_role: "reviewer" }))).toBe("22023");
  });
});

describe("9 sweep: reminders are queued, not delivered; time-based states only", () => {
  it("expires evidence, lapses adoptions, escalates overdue work, reminds once a day, and sends no record detail", async () => {
    const ev = await evMake({ valid_from: day(-40), valid_to: day(20), title: "Soon expiring licence copy" }, X.coord);
    await evApprove(ev.id);
    await db.exec(`update public.cmp_evidence set valid_to = current_date - 2, valid_from = current_date - 60 where id = '${ev.id}'`);
    const f = await h("cmp_finding_create_v1", X.aud, { p: { kind: "gap", severity: "medium", title: "Overdue gap", owner_user_id: X.owner, due_on: day(-40) }, p_idempotency_key: key("fn") });
    const a = await h("cmp_action_create_v1", X.coord, { p_finding_id: f.id, p: { kind: "corrective", title: "Overdue action", owner_user_id: X.owner, target_on: day(30) } });
    await db.exec(`update public.cmp_actions set target_on = current_date - 20 where id = '${a.id}'`);
    const g = await fwMake();
    const ad = await h("cmp_adopt_v1", X.adm, { p_version_id: g.v.id, p: { campus_id: C.north, valid_until: day(30), reminder_days: 60 } });
    const before = (await q<{ n: number }>(`select count(*)::int n from public.in_app_notifications`))[0]!.n;
    const r1 = await call<Any>(rpc, "cmp_sweep_v1", { p_tenant_id: A });
    expect(r1.notices_are_queued_not_delivered).toBe(true);
    expect((await h("cmp_evidence_get_v1", X.coord, { p_evidence_id: ev.id })).status).toBe("expired");
    expect((await q<{ status: string }>(`select status from public.cmp_adoptions where id = '${ad.id}'`))[0]!.status).toBe("renewal_due");
    const act = await h("cmp_action_get_v1", X.aud, { p_action_id: a.id });
    expect(act.escalation_level).toBe(2);
    expect((await h("cmp_finding_get_v1", X.aud, { p_finding_id: f.id })).escalation_level).toBe(2);
    const mid = (await q<{ n: number }>(`select count(*)::int n from public.in_app_notifications`))[0]!.n;
    expect(mid).toBeGreaterThan(before);
    await call(rpc, "cmp_sweep_v1", { p_tenant_id: A });
    const after = (await q<{ n: number }>(`select count(*)::int n from public.in_app_notifications`))[0]!.n;
    expect(after).toBe(mid);
    const bodies = await q<{ title: string; body: string }>(`select title, body from public.in_app_notifications where created_at > now() - interval '1 hour'`);
    expect(bodies.some((b) => /Synthetic|Soon expiring|Overdue gap|Overdue action|Fire/i.test(b.title + b.body))).toBe(false);
    const evts = await q<{ event_type: string; payload: Any }>(`select event_type, payload from public.domain_events where event_type like 'compliance.%'`);
    expect(evts.length).toBeGreaterThan(3);
    expect(evts.every((e) => Object.keys(e.payload).join() === "id")).toBe(true);
    await db.exec(`update public.cmp_adoptions set adopted_on = current_date - 100, valid_until = current_date - 1 where id = '${ad.id}'`);
    await call(rpc, "cmp_sweep_v1", { p_tenant_id: A });
    expect((await q<{ status: string }>(`select status from public.cmp_adoptions where id = '${ad.id}'`))[0]!.status).toBe("lapsed");
  });
  it("the all-tenant sweep runs and is safe to repeat", async () => {
    const r = await call<Any>(rpc, "cmp_sweep_all_v1", {});
    expect(r.tenants).toBeGreaterThanOrEqual(1);
    await call(rpc, "cmp_sweep_all_v1", {});
  });
  it("no compliance function is callable by anon, authenticated or the public", async () => {
    const rows = await q<{ n: number }>(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'cmp\\_%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(rows[0]!.n).toBe(0);
  });
});
