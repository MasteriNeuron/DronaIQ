/**
 * Module 34 — Special Education & Safeguarding, on one database with M3 (students), M4 (guardians), M18 (notices), M25 (documents), M27/M28 (roles, campus scope).
 * Synthetic data only. No diagnosis is stored or inferred, no school role gives case access, and no notification or event carries case content.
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
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const uid = (n: number) => `e${String(n).padStart(7, "0")}-0000-4000-8000-000000000001`;
const X = { coord: uid(1), sped: uid(2), couns: uid(3), lead: uid(4), officer: uid(5), supAud: uid(6), sgAud: uid(7), teach: uid(8), teach2: uid(9), reporter: uid(10), coord2: uid(11), northLead: uid(12), parent: uid(13), pupil: uid(14), outsider: uid(15), lead2: uid(16), parent2: uid(17) };
const GUARD = "e0000099-0000-4000-8000-0000000000a1", GUARD2 = "e0000099-0000-4000-8000-0000000000a2";
const DEAD = "e0000000-0000-4000-8000-00000000dead";
const TODAY = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
let optNeed: string, optAcc: string, optCat: string, optHigh: string;
const keyN = { n: 0 }; const key = (p = "k") => `${p}-${String(++keyN.n).padStart(6, "0")}-synthetic`;
const firstProfile = async () => (await q<{ id: string }>(`select id from public.sup_profiles where tenant_id = '${A}' order by created_at limit 1`))[0]!.id;

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const staff = [X.coord, X.sped, X.couns, X.lead, X.officer, X.supAud, X.sgAud, X.teach, X.teach2, X.reporter, X.coord2, X.northLead, X.lead2];
  await db.exec(`insert into auth.users (id) values ${Object.values(X).map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ${staff.map((u) => `('${A}', '${u}', '${u === X.teach || u === X.teach2 || u === X.reporter ? "teacher" : "admin_staff"}', 'active')`).join(",")},
    ('${A}', '${X.parent}', 'parent', 'active'), ('${A}', '${X.parent2}', 'parent', 'active'), ('${A}', '${X.pupil}', 'student', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in (${staff.filter((u) => u !== X.northLead).map((u) => `'${u}'`).join(",")});
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id = '${X.northLead}';
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('${GUARD}', '${A}', '${X.parent}', 'Synthetic Guardian', '+919800000081'), ('${GUARD2}', '${A}', '${X.parent2}', 'Synthetic Guardian Two', '+919800000082');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ('${A}', '${stu(1)}', '${GUARD}', 'mother', true), ('${A}', '${stu(2)}', '${GUARD2}', 'father', true);`);
  const D = async (user: string, role: string, campus?: string) => h("sp_duty_assign_v1", U.pA, { p_user_id: user, p_role: role, p_campus_id: campus ?? null });
  await D(X.coord, "support_coordinator"); await D(X.coord2, "support_coordinator"); await D(X.sped, "special_educator"); await D(X.couns, "counsellor");
  await D(X.lead, "safeguarding_lead"); await D(X.lead2, "safeguarding_lead"); await D(X.officer, "safeguarding_officer"); await D(X.supAud, "support_auditor"); await D(X.sgAud, "safeguarding_auditor");
  await D(X.northLead, "safeguarding_lead", C.north);
  const opt = async (kind: string, c: string, name: string, rank = 0) => (await h("sp_option_save_v1", U.pA, { p: { kind, code: c, name, rank } })).id as string;
  optNeed = await opt("need_category", "reading", "Reading support"); optAcc = await opt("accommodation_category", "seating", "Seating");
  optCat = await opt("concern_category", "welfare", "Welfare"); optHigh = await opt("risk_level", "high", "High", 80); await opt("risk_level", "low", "Low", 10);
}, 600_000);

describe("1 duties: administrators give them and gain nothing", () => {
  it("only a principal or super admin assigns duties, never to a non-staff user, and never to themselves for safeguarding", async () => {
    expect(await code(h("sp_duty_assign_v1", X.coord, { p_user_id: X.sped, p_role: "counsellor" }))).toBe("42501");
    expect(await code(h("sp_duty_assign_v1", U.pA, { p_user_id: X.parent, p_role: "counsellor" }))).toBe("22023");
    expect(await code(h("sp_duty_assign_v1", U.pA, { p_user_id: X.teach, p_role: "wizard" }))).toBe("22023");
    expect((await h("sp_duty_assign_v1", U.pA, { p_user_id: U.pA, p_role: "safeguarding_lead" })).denied).toBe("self_grant");
    expect((await q(`select 1 from public.sp_audit where action = 'security.self_grant'`)).length).toBe(1);
  });
  it("a principal has no access to a case because of the role, and cannot tell whether a case exists", async () => {
    const r = await h("sg_concern_submit_v1", X.reporter, { p: { student_id: stu(1), body: "Synthetic concern text A", idempotency_key: key() } });
    const c = (await q<{ id: string }>(`select id from public.sg_cases where case_no = '${r.case_no}'`))[0]!.id;
    expect((await h("sg_case_get_v1", U.pA, { p_case_id: c })).denied).toBe("not_permitted");
    expect((await h("sg_case_get_v1", U.pA, { p_case_id: DEAD })).denied).toBe("not_permitted");
    expect((await h("sg_cases_v1", U.pA)).length).toBe(0);
    expect(await code(h("sg_audit_v1", U.pA))).toBe("42501");
  });
  it("duties can be ended and listed, and a duplicate live duty is refused", async () => {
    const d = await h("sp_duty_assign_v1", U.pA, { p_user_id: X.teach2, p_role: "counsellor" });
    expect(await code(h("sp_duty_assign_v1", U.pA, { p_user_id: X.teach2, p_role: "counsellor" }))).toBe("23505");
    await h("sp_duty_end_v1", U.pA, { p_duty_id: d.id });
    expect(await code(h("sp_duty_end_v1", U.pA, { p_duty_id: d.id }))).toBe("P0409");
    expect((await h("sp_duty_list_v1", U.pA)).length).toBeGreaterThan(5);
    expect(await code(h("sp_duty_list_v1", X.coord))).toBe("42501");
    expect((await h("sp_my_duties_v1", X.coord)).map((x: Any) => x.role)).toContain("support_coordinator");
  });
});

describe("2 support profiles: no diagnosis, need-to-know access", () => {
  let prof: string;
  it("a special educator creates a profile for a student; there is no diagnosis column", async () => {
    const p = await h("sup_profile_save_v1", X.sped, { p: { student_id: stu(1), need_category_ids: [optNeed], support_summary: "Reads best with larger print.", teaching_strategies: "Pre-teach vocabulary.", review_due: day(30) } });
    prof = p.id; expect(p.version).toBe(1);
    const cols = (await q<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'sup_profiles'`)).map((x) => x.column_name);
    expect(cols.filter((c) => /diagnos|disab|condition|medical|icd/i.test(c))).toEqual([]);
    expect(await code(h("sup_profile_save_v1", X.sped, { p: { student_id: stu(1) } }))).toBe("23505");
  });
  it("a teacher without a duty cannot create one, and an unknown category is refused", async () => {
    expect(await code(h("sup_profile_save_v1", X.teach, { p: { student_id: stu(2) } }))).toBe("42501");
    expect(await code(h("sup_profile_save_v1", X.sped, { p: { student_id: stu(3), need_category_ids: [optCat] } }))).toBe("22023");
  });
  it("a teacher who is not on the team cannot even tell the profile exists", async () => {
    expect(await code(h("sup_profile_get_v1", X.teach, { p_profile_id: prof }))).toBe("P0404");
    expect((await h("sup_profiles_v1", X.teach)).length).toBe(0);
  });
  it("a participating teacher sees only how to teach: no needs, no summary, no other adults", async () => {
    await h("sup_participant_set_v1", X.sped, { p_profile_id: prof, p_user_id: X.teach, p_role: "teacher" });
    const v = await h("sup_profile_get_v1", X.teach, { p_profile_id: prof });
    expect(v.teaching_strategies).toContain("Pre-teach");
    for (const k of ["need_category_ids", "support_summary", "participants", "lead_user_id", "review_due"]) expect(v).not.toHaveProperty(k);
    expect(await code(h("sup_plans_v1", X.teach, { p_profile_id: prof }))).toBe("P0404");
    expect(await code(h("sup_consents_v1", X.teach, { p_profile_id: prof }))).toBe("P0404");
  });
  it("the team lists show up, and the team can be changed", async () => {
    expect((await h("sup_profiles_v1", X.sped)).length).toBe(1);
    expect((await h("sup_profiles_v1", X.coord)).length).toBe(1);
    expect(await code(h("sup_participant_set_v1", X.sped, { p_profile_id: prof, p_user_id: X.parent, p_role: "teacher" }))).toBe("22023");
    await h("sup_participant_set_v1", X.sped, { p_profile_id: prof, p_user_id: X.teach, p_role: "teacher", p_remove: true });
    expect(await code(h("sup_profile_get_v1", X.teach, { p_profile_id: prof }))).toBe("P0404");
    await h("sup_participant_set_v1", X.sped, { p_profile_id: prof, p_user_id: X.teach, p_role: "teacher" });
  });
  it("edits are versioned and a stale edit is refused", async () => {
    const e = await h("sup_profile_save_v1", X.sped, { p: { id: prof, support_summary: "Updated." }, p_expected_version: 1 });
    expect(e.version).toBe(2);
    expect(await code(h("sup_profile_save_v1", X.sped, { p: { id: prof, support_summary: "Stale." }, p_expected_version: 1 }))).toBe("P0409");
  });
  it("a cross-school user cannot see or touch it", async () => {
    expect(await code(h("sup_profile_get_v1", U.pB, { p_profile_id: prof }, B))).toBe("P0404");
    expect(await code(h("sup_profile_get_v1", X.coord, { p_profile_id: prof }, B))).toBe("P0404");
  });
});

describe("3 plans: explicit states, nothing approved is overwritten", () => {
  let prof: string, plan1: string, plan2: string;
  beforeAll(async () => { prof = await firstProfile(); });
  it("a draft needs a goal, is approved by someone with the duty, and then cannot be edited", async () => {
    expect(await code(h("sup_plan_submit_v1", X.sped, { p_plan_id: (await h("sup_plan_create_v1", X.sped, { p_profile_id: prof, p: {} })).id }))).toBe("22023");
    const open = (await q<{ id: string }>(`select id from public.sup_plans where status = 'draft'`))[0]!.id;
    await h("sup_plan_archive_v1", X.sped, { p_plan_id: open, p_reason: "Empty draft discarded" });
    const p = await h("sup_plan_create_v1", X.sped, { p_profile_id: prof, p: { review_date: day(90), items: [{ kind: "goal", body: "Read a short passage aloud", measure: "3 of 4 attempts", guardian_visible: true }, { kind: "instruction", body: "Seat near the board" }] } });
    plan1 = p.id; expect(p.version_no).toBe(2); expect(p.items.length).toBe(2);
    expect(await code(h("sup_plan_create_v1", X.sped, { p_profile_id: prof, p: {} }))).toBe("P0409");
    expect((await h("sup_plan_submit_v1", X.sped, { p_plan_id: plan1 })).status).toBe("pending_approval");
    expect(await code(h("sup_plan_decide_v1", X.sped, { p_plan_id: plan1, p_approve: true }))).toBe("42501");
    expect(await code(h("sup_plan_decide_v1", X.teach, { p_plan_id: plan1, p_approve: true }))).toBe("42501");
    const ap = await h("sup_plan_decide_v1", X.coord, { p_plan_id: plan1, p_approve: true });
    expect(ap.status).toBe("approved"); expect(ap.approved_by).toBe(X.coord);
    expect(await code(h("sup_plan_item_save_v1", X.sped, { p_plan_id: plan1, p: { kind: "goal", body: "Late change" } }))).toBe("P0409");
    expect(await code(db.exec(`update public.sup_plan_items set body = 'tampered' where plan_id = '${plan1}'`))).toMatch(/42501|cannot be edited|approved plan/);
    expect(await code(db.exec(`update public.sup_plans set summary = 'tampered' where id = '${plan1}'`))).toMatch(/42501|cannot|frozen|edited|approved plan/);
  });
  it("a plan author cannot approve their own plan, and the attempt is audited", async () => {
    const p = await h("sup_plan_create_v1", X.coord, { p_profile_id: prof, p: { copy_current: true } });
    plan2 = p.id; expect(p.version_no).toBe(3); expect(p.parent_plan_id).toBe(plan1); expect(p.items.length).toBe(2);
    await h("sup_plan_submit_v1", X.coord, { p_plan_id: plan2 });
    expect((await h("sup_plan_decide_v1", X.coord, { p_plan_id: plan2, p_approve: true })).denied).toBe("self_approval");
    expect((await q(`select 1 from public.sp_audit where action = 'security.self_approval'`)).length).toBe(1);
    expect(await code(h("sup_plan_decide_v1", X.coord2, { p_plan_id: plan2, p_approve: false }))).toBe("22023");
  });
  it("approving a revision supersedes the old plan without deleting it", async () => {
    await h("sup_plan_decide_v1", X.coord2, { p_plan_id: plan2, p_approve: true });
    const rows = await q<{ version_no: number; status: string }>(`select version_no, status from public.sup_plans where profile_id = '${prof}' order by version_no`);
    expect(rows.map((r) => r.status)).toEqual(["archived", "superseded", "approved"]);
    expect((await h("sup_plans_v1", X.sped, { p_profile_id: prof })).length).toBe(3);
    expect(await code(h("sup_plan_archive_v1", X.sped, { p_plan_id: plan2, p_reason: "x" }))).toBe("22023");
    expect((await h("sup_plan_archive_v1", X.sped, { p_plan_id: plan2, p_reason: "Plan replaced by new term" })).status).toBe("archived");
  });
  it("progress is recorded against an approved plan and is append-only", async () => {
    const p3 = await h("sup_plan_create_v1", X.sped, { p_profile_id: prof, p: { items: [{ kind: "goal", body: "Goal three", guardian_visible: true }] } });
    expect(await code(h("sup_progress_add_v1", X.sped, { p_plan_id: p3.id, p: { note: "too early" } }))).toBe("P0409");
    await h("sup_plan_submit_v1", X.sped, { p_plan_id: p3.id }); await h("sup_plan_decide_v1", X.coord, { p_plan_id: p3.id, p_approve: true });
    const g = await h("sup_progress_add_v1", X.sped, { p_plan_id: p3.id, p: { note: "Read two lines unaided", rating: "progressing", guardian_visible: true } });
    expect(await code(db.exec(`update public.sup_progress set note = 'x' where id = '${g.id}'`))).toMatch(/42501|append|cannot/);
    expect(await code(db.exec(`delete from public.sup_progress where id = '${g.id}'`))).toMatch(/42501|append|cannot/);
    expect((await h("sup_plan_get_v1", X.sped, { p_plan_id: p3.id })).progress.length).toBe(1);
  });
});

describe("4 accommodations", () => {
  let prof: string, acc: string, exam: string;
  beforeAll(async () => { prof = await firstProfile(); });
  it("are requested by the team, decided by someone else, and time-bound", async () => {
    const a = await h("sup_accommodation_request_v1", X.sped, { p_profile_id: prof, p: { kind: "classroom", category_id: optAcc, instruction: "Front-row seat", effective_from: TODAY, effective_to: day(60) } });
    acc = a.id; expect(a.status).toBe("requested");
    expect(await code(h("sup_accommodation_decide_v1", X.sped, { p_accommodation_id: acc, p_approve: true }))).toBe("42501");
  });
  it("the requester cannot approve; a coordinator can; a teacher cannot", async () => {
    const a2 = await h("sup_accommodation_request_v1", X.coord, { p_profile_id: prof, p: { kind: "exam", instruction: "Extra time of 25%", effective_from: TODAY } });
    exam = a2.id;
    expect((await h("sup_accommodation_decide_v1", X.coord, { p_accommodation_id: exam, p_approve: true })).denied).toBe("self_approval");
    expect(await code(h("sup_accommodation_decide_v1", X.teach, { p_accommodation_id: acc, p_approve: true }))).toBe("42501");
    expect((await h("sup_accommodation_decide_v1", X.coord, { p_accommodation_id: acc, p_approve: true })).status).toBe("approved");
    expect(await code(h("sup_accommodation_decide_v1", X.coord2, { p_accommodation_id: acc, p_approve: true }))).toBe("P0409");
    expect((await h("sup_accommodation_decide_v1", X.coord2, { p_accommodation_id: exam, p_approve: true })).status).toBe("approved");
  });
  it("a participating teacher sees the approved instruction only while it is in effect", async () => {
    const v = await h("sup_profile_get_v1", X.teach, { p_profile_id: prof });
    expect(v.accommodations.map((x: Any) => x.instruction)).toContain("Front-row seat");
    expect(JSON.stringify(v)).not.toContain("decision_note");
    await h("sup_accommodation_withdraw_v1", X.sped, { p_accommodation_id: acc, p_reason: "No longer needed" });
    expect((await h("sup_profile_get_v1", X.teach, { p_profile_id: prof })).accommodations.map((x: Any) => x.instruction)).not.toContain("Front-row seat");
    expect(await code(h("sup_accommodation_withdraw_v1", X.sped, { p_accommodation_id: acc, p_reason: "again please" }))).toBe("P0409");
  });
  it("an exam accommodation is only a record, and the sweep expires lapsed ones", async () => {
    const a3 = await h("sup_accommodation_request_v1", X.sped, { p_profile_id: prof, p: { kind: "assistive", instruction: "Screen reader", effective_from: day(-10), effective_to: day(-1) } });
    await h("sup_accommodation_decide_v1", X.coord, { p_accommodation_id: a3.id, p_approve: true });
    const r = await call<Any>(rpc, "sp_sweep_v1", { p_tenant_id: A });
    expect(r.accommodations_expired).toBeGreaterThanOrEqual(1);
    expect((await q<{ status: string }>(`select status from public.sup_accommodations where id = '${a3.id}'`))[0]!.status).toBe("expired");
  });
});

describe("5 guardian consent and participation", () => {
  let prof: string;
  beforeAll(async () => { prof = await firstProfile(); });
  it("a guardian linked to the student records consent; another family's guardian cannot", async () => {
    const r = await h("sup_guardian_consent_v1", X.parent, { p_student_id: stu(1), p_purpose: "plan_participation", p_granted: true });
    expect(r.granted).toBe(true);
    expect(await code(h("sup_guardian_consent_v1", X.parent2, { p_student_id: stu(1), p_purpose: "plan_participation", p_granted: true }))).toBe("P0404");
    expect(await code(h("sup_guardian_consent_v1", X.teach, { p_student_id: stu(1), p_purpose: "plan_participation", p_granted: true }))).toBe("P0404");
    expect(await code(h("sup_guardian_consent_v1", X.parent, { p_student_id: stu(1), p_purpose: "everything", p_granted: true }))).toBe("22023");
  });
  it("being a guardian is not consent: without it the parent sees no goals or progress", async () => {
    const v = await h("sup_guardian_view_v1", X.parent, { p_student_id: stu(1) });
    expect(v.progress_updates_consent).toBe(false); expect(v.goals).toEqual([]); expect(v.progress).toEqual([]);
  });
  it("with consent the guardian sees only what staff marked shareable; withdrawing hides it again; history is kept", async () => {
    await h("sup_guardian_consent_v1", X.parent, { p_student_id: stu(1), p_purpose: "progress_updates", p_granted: true });
    const v = await h("sup_guardian_view_v1", X.parent, { p_student_id: stu(1) });
    expect(v.goals.map((g: Any) => g.body)).toEqual(["Goal three"]);
    expect(v.progress.length).toBe(1);
    const text = JSON.stringify(v);
    for (const s of ["support_summary", "need_category", "referral", "teaching_strategies", "Seat near the board", "decision_note", "Front-row"]) expect(text).not.toContain(s);
    await h("sup_guardian_consent_v1", X.parent, { p_student_id: stu(1), p_purpose: "progress_updates", p_granted: false });
    expect((await h("sup_guardian_view_v1", X.parent, { p_student_id: stu(1) })).goals).toEqual([]);
    expect((await h("sup_consents_v1", X.sped, { p_profile_id: prof })).history_count).toBe(3);
    expect(await code(db.exec(`update public.sup_consents set granted = true`))).toMatch(/42501|append|cannot/);
  });
  it("staff can record consent given on paper, only with a reason and only by a consent administrator", async () => {
    expect(await code(h("sup_consent_record_v1", X.sped, { p_profile_id: prof, p_guardian_id: GUARD, p_purpose: "assessment_documents", p_granted: true, p_note: "Signed form" }))).toBe("42501");
    expect(await code(h("sup_consent_record_v1", X.coord, { p_profile_id: prof, p_guardian_id: GUARD, p_purpose: "assessment_documents", p_granted: true, p_note: "" }))).toBe("22023");
    expect(await code(h("sup_consent_record_v1", X.coord, { p_profile_id: prof, p_guardian_id: GUARD2, p_purpose: "assessment_documents", p_granted: true, p_note: "Signed form" }))).toBe("P0404");
    expect((await h("sup_consent_record_v1", X.coord, { p_profile_id: prof, p_guardian_id: GUARD, p_purpose: "assessment_documents", p_granted: true, p_note: "Signed form, seen by coordinator" })).granted).toBe(true);
  });
  it("meetings can be scheduled, listed and shown to an invited guardian", async () => {
    const m = await h("sup_meeting_save_v1", X.sped, { p_profile_id: prof, p: { scheduled_at: new Date(Date.now() + 5 * 86400000).toISOString(), guardians_invited: true } });
    expect(m.status).toBe("scheduled");
    expect((await h("sup_meetings_v1", X.coord, { p_profile_id: prof })).length).toBe(1);
    expect((await h("sup_guardian_view_v1", X.parent, { p_student_id: stu(1) })).meetings.length).toBe(1);
    expect((await h("sup_meeting_save_v1", X.sped, { p_profile_id: prof, p: { id: m.id, status: "held", outcome: "Agreed to try pre-teaching" } })).status).toBe("held");
  });
});

describe("6 referrals (no access to a case or a medical record follows)", () => {
  let ref: string;
  it("any staff member can refer, once per key; the coordinator is told generically", async () => {
    const k = key("ref");
    const r = await h("sup_referral_create_v1", X.teach2, { p: { student_id: stu(2), to_role: "special_educator", reason: "Struggles with reading", idempotency_key: k } });
    ref = r.id; expect(r.status).toBe("submitted");
    expect((await h("sup_referral_create_v1", X.teach2, { p: { student_id: stu(2), to_role: "special_educator", reason: "again", idempotency_key: k } })).replayed).toBe(true);
    expect(await code(h("sup_referral_create_v1", X.teach, { p: { student_id: stu(2), to_role: "special_educator", reason: "again", idempotency_key: k } }))).toBe("P0409");
    expect(await code(h("sup_referral_create_v1", X.parent, { p: { student_id: stu(2), to_role: "counsellor", reason: "no", idempotency_key: key() } }))).toBe("42501");
    const n = await q<{ body: string; title: string }>(`select title, body from public.in_app_notifications where tenant_id = '${A}' and user_id = '${X.coord}' and title like '%referral%'`);
    expect(n.length).toBeGreaterThan(0); expect(JSON.stringify(n)).not.toMatch(/reading|struggles/i);
  });
  it("only the people involved see it; the referrer cannot decide it; an assignee must hold the duty", async () => {
    expect((await h("sup_referrals_v1", X.teach2)).length).toBe(1);
    expect((await h("sup_referrals_v1", X.teach)).length).toBe(0);
    expect((await h("sup_referrals_v1", X.couns)).length).toBe(0);
    expect((await h("sup_referral_decide_v1", X.teach2, { p_referral_id: ref, p_accept: true })).denied).toBe("self_decision");
    expect(await code(h("sup_referral_decide_v1", X.teach, { p_referral_id: ref, p_accept: true }))).toBe("P0404");
    expect(await code(h("sup_referral_decide_v1", X.coord, { p_referral_id: ref, p_accept: true, p_assign_to: X.couns }))).toBe("22023");
    expect(await code(h("sup_referral_decide_v1", X.coord, { p_referral_id: ref, p_accept: false }))).toBe("22023");
  });
  it("accepting assigns the educator, and completing closes open tasks", async () => {
    const a = await h("sup_referral_decide_v1", X.coord, { p_referral_id: ref, p_accept: true, p_assign_to: X.sped });
    expect(a.status).toBe("accepted"); expect(a.assigned_to).toBe(X.sped);
    const t = await h("sup_task_save_v1", X.sped, { p: { referral_id: ref, title: "Book a screening conversation", assigned_to: X.sped, due_on: day(7) } });
    expect((await h("sup_tasks_v1", X.sped)).length).toBeGreaterThan(0);
    expect(await code(h("sup_task_save_v1", X.teach, { p: { referral_id: ref, title: "x1x", assigned_to: X.teach } }))).toBe("P0404");
    expect(await code(h("sup_referral_complete_v1", X.teach2, { p_referral_id: ref }))).toBe("P0404");
    expect((await h("sup_referral_complete_v1", X.sped, { p_referral_id: ref, p_handover_note: "Plan started" })).status).toBe("completed");
    expect((await q<{ status: string }>(`select status from public.sup_tasks where id = '${t.id}'`))[0]!.status).toBe("cancelled");
    expect(await code(h("sup_referral_complete_v1", X.sped, { p_referral_id: ref }))).toBe("P0409");
  });
  it("a referrer can withdraw their own pending referral only; a referral gives no case access", async () => {
    const r = await h("sup_referral_create_v1", X.teach2, { p: { student_id: stu(3), to_role: "counsellor", reason: "Seems withdrawn", idempotency_key: key() } });
    expect(await code(h("sup_referral_withdraw_v1", X.teach, { p_referral_id: r.id }))).toBe("P0404");
    expect((await h("sup_referral_withdraw_v1", X.teach2, { p_referral_id: r.id })).status).toBe("withdrawn");
    expect((await h("sg_cases_v1", X.sped)).length).toBe(0);
  });
});

describe("7 safeguarding: intake", () => {
  it("anyone in the school can raise a concern, with details unknown, and gets only a receipt", async () => {
    const a = await h("sg_concern_submit_v1", X.parent, { p: { idempotency_key: key("c") } });
    expect(Object.keys(a).sort()).toEqual(["case_no", "received"]);
    const b = await h("sg_concern_submit_v1", X.pupil, { p: { body: "Synthetic student statement", idempotency_key: key("c") } });
    expect(b.received).toBe(true);
    const rows = await q<{ reporter_kind: string }>(`select reporter_kind from public.sg_cases order by created_at desc limit 2`);
    expect(rows.map((r) => r.reporter_kind).sort()).toEqual(["guardian", "student"]);
    expect((await q<{ body: string }>(`select body from public.sg_entries e join public.sg_cases c on c.id = e.case_id where c.case_no = '${a.case_no}'`))[0]!.body).toBe("Details are not yet known.");
  });
  it("the same key twice is one case; another person reusing it is refused", async () => {
    const k = key("c"); const a = await h("sg_concern_submit_v1", X.reporter, { p: { body: "Synthetic concern text B", idempotency_key: k } });
    expect((await h("sg_concern_submit_v1", X.reporter, { p: { body: "Synthetic concern text B", idempotency_key: k } })).case_no).toBe(a.case_no);
    expect(await code(h("sg_concern_submit_v1", X.teach, { p: { body: "x1x", idempotency_key: k } }))).toBe("P0409");
    expect(await code(h("sg_concern_submit_v1", X.reporter, { p: { body: "x1x", idempotency_key: "short" } }))).toBe("22023");
    expect(await code(h("sg_concern_submit_v1", X.outsider, { p: { body: "x1x", idempotency_key: key() } }))).toBe("42501");
  });
  it("the reporter gets no read access, not even to their own submission", async () => {
    const c = (await q<{ id: string }>(`select id from public.sg_cases where reporter_user_id = '${X.reporter}' limit 1`))[0]!.id;
    expect((await h("sg_case_get_v1", X.reporter, { p_case_id: c })).denied).toBe("not_permitted");
    expect((await h("sg_cases_v1", X.reporter)).length).toBe(0);
    expect(await code(h("sg_case_triage_v1", X.reporter, { p_case_id: c, p: {} }))).toBe("P0404");
  });
  it("leads are alerted with generic text and an opaque event; nothing describes the concern", async () => {
    const n = await q<{ title: string; body: string }>(`select title, body from public.in_app_notifications where tenant_id = '${A}' and user_id = '${X.lead}'`);
    expect(n.length).toBeGreaterThan(0);
    expect(JSON.stringify(n)).not.toMatch(/synthetic|statement|concern text|a0000001/i);
    const ev = await q<{ payload: Any }>(`select payload from public.domain_events where tenant_id = '${A}' and event_type like 'safeguarding.%'`);
    expect(ev.length).toBeGreaterThan(0);
    for (const e of ev) expect(Object.keys(e.payload)).toEqual(["case_id"]);
  });
});

describe("8 safeguarding: the case lifecycle", () => {
  let cs: string;
  beforeAll(async () => {
    const r = await h("sg_concern_submit_v1", X.reporter, { p: { student_id: stu(1), body: "Synthetic concern for lifecycle", urgency: "urgent", idempotency_key: key("c") } });
    cs = (await q<{ id: string }>(`select id from public.sg_cases where case_no = '${r.case_no}'`))[0]!.id;
  });
  it("a lead sees it; an officer, special educator, counsellor, coordinator, auditors and family do not", async () => {
    expect((await h("sg_case_get_v1", X.lead, { p_case_id: cs })).entries.length).toBe(1);
    for (const u of [X.officer, X.sped, X.couns, X.coord, X.teach, X.supAud, X.sgAud, X.parent, X.pupil]) expect((await h("sg_case_get_v1", u, { p_case_id: cs })).denied).toBe("not_permitted");
    expect((await q(`select 1 from public.sg_audit where action = 'security.case_read_denied' and case_id = '${cs}'`)).length).toBe(9);
  });
  it("a lead from another campus, or another school, cannot see it", async () => {
    expect((await h("sg_case_get_v1", X.northLead, { p_case_id: cs })).denied).toBe("not_permitted");
    expect((await h("sg_case_get_v1", U.pB, { p_case_id: cs }, B)).denied).toBe("not_permitted");
  });
  it("triage uses configurable categories and records a decision with a permitted reason", async () => {
    expect(await code(h("sg_case_triage_v1", X.lead, { p_case_id: cs, p: { category_id: optNeed } }))).toBe("22023");
    expect(await code(h("sg_case_triage_v1", X.lead, { p_case_id: cs, p: { reason_code: "actions_complete" } }))).toBe("22023");
    const t = await h("sg_case_triage_v1", X.lead, { p_case_id: cs, p: { category_id: optCat, risk_level_id: optHigh, note: "Initial look" } });
    expect(t.status).toBe("triaged"); expect(t.urgency).toBe("urgent");
    expect(await code(h("sg_case_triage_v1", X.lead, { p_case_id: cs, p: { urgency: "routine", expected_version: 1 } }))).toBe("P0409");
    expect((await h("sg_case_get_v1", X.lead, { p_case_id: cs })).decisions.map((d: Any) => d.kind)).toEqual(["submitted", "triage"]);
  });
  it("assignment excludes the reporter, needs a safeguarding duty, and only a lead may do it", async () => {
    expect(await code(h("sg_case_assign_v1", X.officer, { p_case_id: cs, p_lead_user_id: X.officer }))).toBe("P0404");
    expect(await code(h("sg_case_assign_v1", X.lead, { p_case_id: cs, p_lead_user_id: X.teach }))).toBe("22023");
    expect((await h("sg_case_assign_v1", X.lead, { p_case_id: cs, p_lead_user_id: X.reporter })).denied).toBe("conflict_of_interest");
    const a = await h("sg_case_assign_v1", X.lead, { p_case_id: cs, p_lead_user_id: X.officer });
    expect(a.status).toBe("open"); expect(a.lead_user_id).toBe(X.officer);
    const seen = await h("sg_case_get_v1", X.officer, { p_case_id: cs });
    expect(seen.entries.length).toBe(1); expect(seen.reporter_user_id).toBeFalsy();
  });
  it("entries keep their source, are append-only, and corrections are new attributed entries", async () => {
    const e = await h("sg_entry_add_v1", X.officer, { p_case_id: cs, p: { kind: "disclosure", source: "student", body: "Synthetic disclosure text" } });
    expect(await code(h("sg_entry_add_v1", X.officer, { p_case_id: cs, p: { kind: "disclosure", source: "the_school_thinks", body: "x1x" } }))).toBe("23514");
    expect(await code(h("sg_entry_add_v1", X.officer, { p_case_id: cs, p: { kind: "diagnosis", source: "staff", body: "xxx" } }))).toBe("22023");
    await h("sg_entry_correct_v1", X.officer, { p_case_id: cs, p_entry_id: e.id, p_body: "Correction: the date was wrong" });
    const full = await h("sg_case_get_v1", X.officer, { p_case_id: cs });
    expect(full.entries.filter((x: Any) => x.kind === "correction")[0].corrects_entry_id).toBe(e.id);
    expect(full.entries.find((x: Any) => x.id === e.id).body).toBe("Synthetic disclosure text");
    expect(await code(db.exec(`update public.sg_entries set body = 'edited' where id = '${e.id}'`))).toMatch(/42501|append|cannot/);
    expect(await code(db.exec(`delete from public.sg_entries where id = '${e.id}'`))).toMatch(/42501|append|cannot/);
    expect(await code(db.exec(`update public.sg_decisions set note = 'edited'`))).toMatch(/42501|append|cannot/);
    expect(await code(db.exec(`delete from public.sg_audit`))).toMatch(/42501|append|cannot/);
    expect(await code(h("sg_entry_correct_v1", X.officer, { p_case_id: cs, p_entry_id: DEAD, p_body: "nope" }))).toBe("P0404");
  });
  it("access can be granted to a reviewer and withdrawn; a reviewer only reads", async () => {
    expect(await code(h("sg_access_grant_v1", X.officer, { p_case_id: cs, p_user_id: X.lead2, p_role: "investigator" }))).toBe("P0404");
    expect(await code(h("sg_access_grant_v1", X.lead, { p_case_id: cs, p_user_id: X.teach, p_role: "reviewer" }))).toBe("22023");
    expect((await h("sg_access_grant_v1", X.lead, { p_case_id: cs, p_user_id: X.sgAud, p_role: "reviewer" })).role).toBe("reviewer");
    expect((await h("sg_case_get_v1", X.sgAud, { p_case_id: cs })).entries.length).toBeGreaterThan(0);
    expect(await code(h("sg_entry_add_v1", X.sgAud, { p_case_id: cs, p: { kind: "observation", source: "staff", body: "reviewers read only" } }))).toBe("P0404");
    const acc = (await q<{ id: string }>(`select id from public.sg_access where case_id = '${cs}' and user_id = '${X.sgAud}'`))[0]!.id;
    await h("sg_access_end_v1", X.lead, { p_case_id: cs, p_access_id: acc });
    expect((await h("sg_case_get_v1", X.sgAud, { p_case_id: cs })).denied).toBe("not_permitted");
  });
  it("the person the matter concerns never gets access, even holding a lead duty, and is not alerted", async () => {
    const before = (await q(`select 1 from public.in_app_notifications where user_id = '${X.lead2}'`)).length;
    const r = await h("sg_concern_submit_v1", X.reporter, { p: { student_id: stu(3), subject_user_id: X.lead2, body: "Synthetic concern about a colleague", idempotency_key: key("c") } });
    const c = (await q<{ id: string }>(`select id from public.sg_cases where case_no = '${r.case_no}'`))[0]!.id;
    expect((await h("sg_case_get_v1", X.lead2, { p_case_id: c })).denied).toBe("not_permitted");
    expect((await h("sg_cases_v1", X.lead2)).map((x: Any) => x.id)).not.toContain(c);
    expect((await h("sg_case_get_v1", X.lead, { p_case_id: c })).id).toBe(c);
    expect((await q(`select 1 from public.in_app_notifications where user_id = '${X.lead2}'`)).length).toBe(before);
    expect((await h("sg_case_assign_v1", X.lead, { p_case_id: c, p_lead_user_id: X.lead2 })).denied).toBe("conflict_of_interest");
  });
  it("follow-up actions go to safeguarding staff; a case with open actions cannot be closed", async () => {
    expect(await code(h("sg_action_save_v1", X.officer, { p_case_id: cs, p: { body: "Call the family", owner_user_id: X.teach, due_on: day(2) } }))).toBe("22023");
    const a = await h("sg_action_save_v1", X.officer, { p_case_id: cs, p: { body: "Call the family", owner_user_id: X.officer, due_on: day(-1) } });
    expect(await code(h("sg_case_close_v1", X.lead, { p_case_id: cs, p_reason_code: "actions_complete", p_note: "All actions are complete" }))).toBe("P0409");
    expect(await code(h("sg_action_save_v1", X.officer, { p_case_id: cs, p: { id: a.id, status: "bogus" } }))).toBe("22023");
    const sw = await call<Any>(rpc, "sp_sweep_v1", { p_tenant_id: A });
    expect(sw.reminders).toBeGreaterThanOrEqual(1);
    await h("sg_action_save_v1", X.officer, { p_case_id: cs, p: { id: a.id, status: "done" } });
  });
  it("an urgent case is never closed quietly: the case officer is refused; a lead needs a note and a reason code", async () => {
    expect((await h("sg_case_close_v1", X.officer, { p_case_id: cs, p_reason_code: "no_further_action", p_note: "Nothing further to do" })).denied).toBe("high_priority_close");
    expect(await code(h("sg_case_close_v1", X.lead, { p_case_id: cs, p_reason_code: "actions_complete", p_note: "short" }))).toBe("22023");
    expect(await code(h("sg_case_close_v1", X.lead, { p_case_id: cs, p_reason_code: "because", p_note: "A long enough note here" }))).toBe("22023");
    expect((await h("sg_case_close_v1", X.lead, { p_case_id: cs, p_reason_code: "actions_complete", p_note: "All actions are complete and reviewed" })).status).toBe("closed");
    expect(await code(h("sg_entry_add_v1", X.lead, { p_case_id: cs, p: { kind: "observation", source: "staff", body: "after closing" } }))).toBe("P0409");
    expect(await code(h("sg_case_close_v1", X.lead, { p_case_id: cs, p_reason_code: "actions_complete", p_note: "A long enough note here" }))).toBe("P0409");
  });
  it("only a lead reopens, with a reason; history is kept", async () => {
    expect(await code(h("sg_case_reopen_v1", X.officer, { p_case_id: cs, p_reason_code: "new_information", p_note: "More has come to light" }))).toBe("P0404");
    expect(await code(h("sg_case_reopen_v1", X.lead, { p_case_id: cs, p_reason_code: "no_further_action", p_note: "More has come to light" }))).toBe("22023");
    const r = await h("sg_case_reopen_v1", X.lead, { p_case_id: cs, p_reason_code: "new_information", p_note: "More has come to light" });
    expect(r.status).toBe("open"); expect(r.reopened_count).toBe(1); expect(r.closed_at).toBeNull();
    expect((await h("sg_case_get_v1", X.lead, { p_case_id: cs })).decisions.map((d: Any) => d.kind)).toContain("close");
    expect(await code(h("sg_case_reopen_v1", X.lead, { p_case_id: cs, p_reason_code: "new_information", p_note: "More has come to light" }))).toBe("P0409");
  });
  it("escalation raises urgency, records the decision, and alerts leads generically", async () => {
    const e = await h("sg_case_escalate_v1", X.officer, { p_case_id: cs, p: { reason_code: "external_referral_needed", external: true, urgency: "immediate", note: "Referred outside the school" } });
    expect(e.status).toBe("escalated"); expect(e.urgency).toBe("immediate");
    expect(await code(h("sg_case_escalate_v1", X.officer, { p_case_id: cs, p: { reason_code: "actions_complete" } }))).toBe("22023");
    expect((await h("sg_case_get_v1", X.lead, { p_case_id: cs })).decisions.map((d: Any) => d.kind)).toContain("external_referral");
  });
  it("acknowledgement is recorded as a fact; a notification alone is not receipt", async () => {
    expect((await h("sg_case_get_v1", X.lead, { p_case_id: cs })).acknowledgements.length).toBe(0);
    await h("sg_ack_v1", X.lead, { p_case_id: cs }); expect((await h("sg_ack_v1", X.lead, { p_case_id: cs })).replayed).toBe(true);
    expect(await code(h("sg_ack_v1", X.teach, { p_case_id: cs }))).toBe("P0404");
    expect((await h("sg_case_get_v1", X.lead, { p_case_id: cs })).acknowledgements.length).toBe(1);
  });
  it("every read, list and refused read is in the audit with no narrative; the case lists carry none", async () => {
    const list = await h("sg_cases_v1", X.lead); expect(list.length).toBeGreaterThan(2);
    expect(JSON.stringify(list)).not.toMatch(/Synthetic|"body"|entries/);
    const a = await h("sg_audit_v1", X.sgAud, { p: { limit: 500 } }).catch(() => h("sg_audit_v1", X.sgAud));
    expect(a.length).toBeGreaterThan(10);
    expect(JSON.stringify(a)).not.toMatch(/Synthetic|disclosure text|concern text/);
    expect(a.map((x: Any) => x.action)).toEqual(expect.arrayContaining(["case.submitted", "case.read", "case.closed", "case.reopened", "security.case_read_denied"]));
    expect(await code(h("sg_audit_v1", X.lead))).toBe("42501");
    expect((await q(`select 1 from public.sg_audit where action = 'audit.viewed'`)).length).toBeGreaterThan(0);
  });
});

describe("9 break-glass is narrow, time-limited and reviewed", () => {
  let cs: string, bg: string;
  beforeAll(async () => { const r = await h("sg_concern_submit_v1", X.reporter, { p: { student_id: stu(4), body: "Synthetic concern for break glass", idempotency_key: key("c") } }); cs = (await q<{ id: string }>(`select id from public.sg_cases where case_no = '${r.case_no}'`))[0]!.id; });
  it("needs a principal or super admin, a real justification, one to four hours; the read is audited and writes are refused", async () => {
    expect(await code(h("sg_breakglass_request_v1", X.coord, { p_case_id: cs, p_reason: "Because I would like to read it please", p_hours: 1, p_idempotency_key: key() }))).toBe("42501");
    expect(await code(h("sg_breakglass_request_v1", U.pA, { p_case_id: cs, p_reason: "short", p_hours: 1, p_idempotency_key: key() }))).toBe("22023");
    expect(await code(h("sg_breakglass_request_v1", U.pA, { p_case_id: cs, p_reason: "The designated leads are all unavailable today", p_hours: 9, p_idempotency_key: key() }))).toBe("22023");
    const k = key("bg");
    const g = await h("sg_breakglass_request_v1", U.pA, { p_case_id: cs, p_reason: "The designated leads are all unavailable today", p_hours: 2, p_idempotency_key: k });
    bg = g.id; expect((await h("sg_breakglass_request_v1", U.pA, { p_case_id: cs, p_reason: "The designated leads are all unavailable today", p_hours: 2, p_idempotency_key: k })).replayed).toBe(true);
    expect((await h("sg_case_get_v1", U.pA, { p_case_id: cs })).id).toBe(cs);
    expect(await code(h("sg_entry_add_v1", U.pA, { p_case_id: cs, p: { kind: "observation", source: "staff", body: "writes are refused" } }))).toBe("P0404");
    expect(await code(h("sg_case_assign_v1", U.pA, { p_case_id: cs, p_lead_user_id: X.officer }))).toBe("P0404");
    expect((await q(`select 1 from public.sg_audit where case_id = '${cs}' and action = 'case.breakglass_opened'`)).length).toBe(1);
  });
  it("is limited to that one case and is reviewed by someone else, which ends it", async () => {
    const other = (await q<{ id: string }>(`select id from public.sg_cases where id <> '${cs}' limit 1`))[0]!.id;
    expect((await h("sg_case_get_v1", U.pA, { p_case_id: other })).denied).toBe("not_permitted");
    expect((await h("sg_breakglass_pending_v1", X.lead)).length).toBe(1);
    expect(await code(h("sg_breakglass_review_v1", U.pA, { p_breakglass_id: bg, p_note: "reviewing myself" }))).toBe("P0404");
    await h("sg_breakglass_review_v1", X.lead, { p_breakglass_id: bg, p_note: "Justified and proportionate" });
    expect((await h("sg_case_get_v1", U.pA, { p_case_id: cs })).denied).toBe("not_permitted");
    expect(await code(h("sg_breakglass_review_v1", X.lead, { p_breakglass_id: bg, p_note: "again please" }))).toBe("P0409");
    expect(await code(db.exec(`update public.sg_breakglass set expires_at = now() + interval '30 days'`))).toMatch(/23514|check|42501/);
  });
  it("is refused for a case that does not exist, without saying so", async () => {
    expect(await code(h("sg_breakglass_request_v1", U.pA, { p_case_id: DEAD, p_reason: "A long enough reason to ask here", p_hours: 1, p_idempotency_key: key() }))).toBe("42501");
  });
});

describe("10 documents are authorised against the parent, not by link", () => {
  let doc: string, cs: string, prof: string;
  beforeAll(async () => {
    doc = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, created_by) values ('${A}', 'Synthetic assessment letter', 'general', '${U.pA}') returning id`))[0]!.id;
    cs = (await q<{ id: string }>(`select id from public.sg_cases where status <> 'closed' order by created_at limit 1`))[0]!.id;
    prof = await firstProfile();
  });
  it("support documents: only the team can link and list; a teacher on the team can neither", async () => {
    await h("sup_document_link_v1", X.sped, { p_ref_type: "profile", p_ref_id: prof, p_document_id: doc, p_kind: "assessment" });
    expect((await h("sup_documents_v1", X.sped, { p_ref_type: "profile", p_ref_id: prof })).length).toBe(1);
    expect(await code(h("sup_documents_v1", X.teach, { p_ref_type: "profile", p_ref_id: prof }))).toBe("P0404");
    expect(await code(h("sup_documents_v1", X.parent, { p_ref_type: "profile", p_ref_id: prof }))).toBe("P0404");
    expect(await code(h("sup_document_link_v1", X.sped, { p_ref_type: "profile", p_ref_id: prof, p_document_id: DEAD, p_kind: "assessment" }))).toBe("P0404");
    expect(await code(h("sup_document_link_v1", X.sped, { p_ref_type: "bogus", p_ref_id: prof, p_document_id: doc, p_kind: "assessment" }))).toBe("22023");
  });
  it("case documents: only people with case access can link, list or unlink; the document id alone is not a key", async () => {
    await h("sg_document_link_v1", X.lead, { p_case_id: cs, p_document_id: doc, p_kind: "evidence" });
    expect((await h("sg_documents_v1", X.lead, { p_case_id: cs })).length).toBe(1);
    for (const u of [X.sped, X.coord, X.teach, X.officer]) expect(await code(h("sg_documents_v1", u, { p_case_id: cs }))).toBe("P0404");
    expect(await code(h("sg_document_link_v1", X.teach, { p_case_id: cs, p_document_id: doc, p_kind: "evidence" }))).toBe("P0404");
    expect(await code(h("sg_document_link_v1", U.pB, { p_case_id: cs, p_document_id: doc, p_kind: "evidence" }, B))).toBe("P0404");
    const l = (await h("sg_documents_v1", X.lead, { p_case_id: cs }))[0].id;
    expect(await code(h("sg_document_unlink_v1", X.officer, { p_case_id: cs, p_link_id: l }))).toBe("P0404");
    await h("sg_document_unlink_v1", X.lead, { p_case_id: cs, p_link_id: l });
  });
});

describe("11 campus scope", () => {
  it("a lead who covers only one campus sees only that campus; a school-wide lead sees all", async () => {
    const r = await h("sg_concern_submit_v1", X.reporter, { p: { student_id: stu(13), body: "Synthetic north concern", idempotency_key: key("c") } });
    const north = (await q<{ id: string; campus_id: string }>(`select id, campus_id from public.sg_cases where case_no = '${r.case_no}'`))[0]!;
    expect(north.campus_id).toBe(C.north);
    expect((await h("sg_case_get_v1", X.northLead, { p_case_id: north.id })).id).toBe(north.id);
    expect((await h("sg_case_get_v1", X.lead, { p_case_id: north.id })).id).toBe(north.id);
    const main = (await q<{ id: string }>(`select id from public.sg_cases where campus_id = '${C.main}' limit 1`))[0]!.id;
    expect((await h("sg_case_get_v1", X.northLead, { p_case_id: main })).denied).toBe("not_permitted");
    expect((await h("sg_cases_v1", X.northLead)).every((c: Any) => c.campus_id === C.north)).toBe(true);
  });
  it("a coordinator for another campus cannot open a Main-campus profile", async () => {
    await h("sp_duty_assign_v1", U.pA, { p_user_id: X.teach2, p_role: "support_coordinator", p_campus_id: C.north });
    expect(await code(h("sup_profile_get_v1", X.teach2, { p_profile_id: await firstProfile() }))).toBe("P0404");
  });
});

describe("12 reports are aggregate-only and hide small groups", () => {
  it("shows counts, hides groups under five, and never shows a name or a narrative", async () => {
    const r = await h("sg_report_v1", X.lead);
    expect(JSON.stringify(r)).not.toMatch(/Synthetic|reporter|student/);
    expect(Object.values(r.by_status).every((v) => v === "<5" || (v as number) >= 5)).toBe(true);
    expect(await code(h("sg_report_v1", X.coord))).toBe("42501");
    expect(await code(h("sg_report_v1", X.teach))).toBe("42501");
    const s = await h("sup_report_v1", X.supAud);
    expect(s.active_profiles).toBe("<5"); expect(JSON.stringify(s)).not.toMatch(/Synthetic|full_name/);
    expect(await code(h("sup_report_v1", X.sped))).toBe("42501");
  });
  it("the support audit lists activity without content, and only to the support auditor", async () => {
    const a = await h("sp_audit_v1", X.supAud); expect(a.length).toBeGreaterThan(10);
    expect(JSON.stringify(a)).not.toMatch(/Synthetic|Reads best|support_summary/);
    expect(await code(h("sp_audit_v1", X.coord))).toBe("42501");
  });
});

describe("13 the database refuses what the service layer would", () => {
  it("every table is forced-RLS and closed to the signed-in roles", async () => {
    const t = await q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and (relname like 'sg\\_%' or relname like 'sup\\_%' or relname like 'sp\\_%') and relkind = 'r'`);
    expect(t.length).toBe(23); expect(t.every((x) => x.relrowsecurity && x.relforcerowsecurity)).toBe(true);
    const g = await q<{ n: number }>(`select count(*)::int n from information_schema.table_privileges where table_schema = 'public' and (table_name like 'sg\\_%' or table_name like 'sup\\_%' or table_name like 'sp\\_%') and grantee in ('anon', 'authenticated', 'PUBLIC')`);
    expect(g[0]!.n).toBe(0);
  });
  it("every public function is closed to anon and signed-in callers", async () => {
    const f = await q<{ n: number }>(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and (p.proname like 'sg\\_%' or p.proname like 'sup\\_%' or p.proname like 'sp\\_%') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(f[0]!.n).toBe(0);
  });
});
