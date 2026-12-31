import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 22 on one database with Modules 3, 20 (teacher scope), 25 (documents) and 28 (campuses). Synthetic data only; no real health records.
 * Ten areas: profile, alerts, clinic visit, medication, incident + guardian notice, documents, welfare, emergency access, wrong-role/campus attempts, school isolation + concurrent edits.
 */
type Any = ReturnType<typeof JSON.parse>;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const NURSE = id("b", 61), NURSE_N = id("b", 62), COUNS = id("b", 63), SAFE = id("b", 64), TEACH = id("b", 65), TEACH2 = id("b", 66), PG1 = id("b", 67), PG2 = id("b", 68), PGX = id("b", 69), CLERK = id("b", 70);
const G1 = id("f", 61), G2 = id("f", 62), G3 = id("f", 63), GX = id("f", 64);
const SES = id("f", 70), CLS = id("f", 71), SEC = id("f", 72), SEC2 = id("f", 73), DOC = id("f", 74);
const A = T.A;
const S1 = stu(1), S2 = stu(2), S3 = stu(3), SN = stu(13);
const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const inDays = (d: number) => new Date(Date.now() + 5.5 * 3600_000 + d * 86400_000).toISOString().slice(0, 10);

let db: PGlite, rpc: Rpc;
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
let k = 0;
const key = (p: string) => `${p}-key-${++k}-${Math.random().toString(36).slice(2, 8)}`;

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  await db.exec(`
    insert into auth.users (id) values ('${NURSE}'), ('${NURSE_N}'), ('${COUNS}'), ('${SAFE}'), ('${TEACH}'), ('${TEACH2}'), ('${PG1}'), ('${PG2}'), ('${PGX}'), ('${CLERK}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${id("d", 61)}', '${A}', '${NURSE}', 'admin_staff', 'active'), ('${id("d", 62)}', '${A}', '${NURSE_N}', 'admin_staff', 'active'), ('${id("d", 63)}', '${A}', '${COUNS}', 'admin_staff', 'active'),
      ('${id("d", 64)}', '${A}', '${SAFE}', 'admin_staff', 'active'), ('${id("d", 65)}', '${A}', '${TEACH}', 'teacher', 'active'), ('${id("d", 66)}', '${A}', '${TEACH2}', 'teacher', 'active'),
      ('${id("d", 67)}', '${A}', '${PG1}', 'parent', 'active'), ('${id("d", 68)}', '${A}', '${PG2}', 'parent', 'active'), ('${id("d", 69)}', '${A}', '${PGX}', 'parent', 'active'), ('${id("d", 70)}', '${A}', '${CLERK}', 'admin_staff', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values
      ('${A}', '${id("d", 61)}', 'campus', '${C.main}'), ('${A}', '${id("d", 62)}', 'campus', '${C.north}'), ('${A}', '${id("d", 63)}', 'campus', '${C.main}'), ('${A}', '${id("d", 64)}', 'campus', '${C.main}'),
      ('${A}', '${id("d", 65)}', 'campus', '${C.main}'), ('${A}', '${id("d", 66)}', 'campus', '${C.main}'), ('${A}', '${id("d", 70)}', 'campus', '${C.main}');
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SES}', '${A}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');
    insert into public.classes (id, tenant_id, name, code) values ('${CLS}', '${A}', 'Class 5', 'C5');
    insert into public.sections (id, tenant_id, class_id, name) values ('${SEC}', '${A}', '${CLS}', 'A'), ('${SEC2}', '${A}', '${CLS}', 'B');
    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values ('${id("f", 76)}', '${A}', '${TEACH}', 'T-61', 'Synthetic Teacher One'), ('${id("f", 77)}', '${A}', '${TEACH2}', 'T-62', 'Synthetic Teacher Two');
    insert into public.teacher_assignments (tenant_id, academic_session_id, staff_id, section_id, subject_id, is_class_teacher) values
      ('${A}', '${SES}', '${id("f", 76)}', '${SEC}', null, true), ('${A}', '${SES}', '${id("f", 77)}', '${SEC2}', null, true);
    insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no) values
      ('${A}', '${S1}', '${SES}', '${CLS}', '${SEC}', 1), ('${A}', '${S2}', '${SES}', '${CLS}', '${SEC}', 2), ('${A}', '${S3}', '${SES}', '${CLS}', '${SEC2}', 1);
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values
      ('${G1}', '${A}', '${PG1}', 'Synthetic Parent One', '+919800000161'), ('${G2}', '${A}', '${PG2}', 'Synthetic Parent Two', '+919800000162'), ('${G3}', '${A}', null, 'Synthetic Parent No Login', '+919800000163'), ('${GX}', '${A}', '${PGX}', 'Synthetic Parent Other', '+919800000164');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary, can_pickup) values
      ('${A}', '${S1}', '${G1}', 'father', true, true), ('${A}', '${S1}', '${G2}', 'mother', false, false), ('${A}', '${S1}', '${G3}', 'other', false, false), ('${A}', '${S2}', '${GX}', 'father', true, true);
    insert into public.documents (id, tenant_id, title, category, created_by) values ('${DOC}', '${A}', 'Synthetic medical certificate', 'procurement', '${NURSE}');
  `);
}, 300_000);

const grant = (actor: string, user: string, role: string, campus: string | null = C.main) => t("medical_designation_save_v1", actor, { p: { user_id: user, role, campus_id: campus, action: "grant" } });

describe("designations", () => {
  it("only a principal can designate; staff only; idempotent", async () => {
    expect(await code(grant(NURSE, NURSE, "medical"))).toBe("42501");
    expect(await code(grant(U.pA, PG1, "medical"))).toBe("22023");
    const a = await grant(U.pA, NURSE, "medical"); const again = await grant(U.pA, NURSE, "medical");
    expect(again.id).toBe(a.id);
    await grant(U.pA, NURSE_N, "medical", C.north); await grant(U.pA, COUNS, "counsellor"); await grant(U.pA, SAFE, "safeguarding");
    expect((await t("medical_designation_list_v1", U.pA)).items.length).toBe(4);
  });
  it("a campus-limited principal cannot designate for another campus", async () => {
    expect(await code(grant(U.cpMain, NURSE, "counsellor", C.north))).toBe("42501");
  });
});

describe("1. profile creation and authorized updates", () => {
  it("medical staff create and read the profile; version moves; stale write refused", async () => {
    const r = await t("medical_profile_save_v1", NURSE, { p_student_id: S1, p: { blood_group: "O+", height_cm: 140.5, weight_kg: 34, emergency_treatment_note: "Carries an inhaler in her bag" }, p_expected_version: 0 });
    expect(r.version).toBe(1);
    const r2 = await t("medical_profile_save_v1", NURSE, { p_student_id: S1, p: { physician_name: "Dr Synthetic" }, p_expected_version: 1 });
    expect(r2.version).toBe(2);
    expect(await code(t("medical_profile_save_v1", NURSE, { p_student_id: S1, p: { weight_kg: 35 }, p_expected_version: 1 }))).toBe("P0409");
    const got = await t("medical_profile_get_v1", NURSE, { p_student_id: S1 });
    expect(got.profile.blood_group).toBe("O+"); expect(got.profile.physician_name).toBe("Dr Synthetic");
  });
  it("unknown fields and bad values are refused", async () => {
    expect(await code(t("medical_profile_save_v1", NURSE, { p_student_id: S1, p: { diagnosis: "x" } }))).toBe("22023");
    expect(await code(t("medical_profile_save_v1", NURSE, { p_student_id: S1, p: { blood_group: "Z+" } }))).toBe("22023");
  });
  it("the principal may read but not write; an ordinary clerk may do neither", async () => {
    expect((await t("medical_profile_get_v1", U.pA, { p_student_id: S1 })).profile.blood_group).toBe("O+");
    expect(await code(t("medical_profile_save_v1", U.pA, { p_student_id: S1, p: { weight_kg: 36 } }))).toBe("42501");
    expect(await code(t("medical_profile_get_v1", CLERK, { p_student_id: S1 }))).toBe("42501");
  });
  it("every read and write leaves an access log row and an audit row", async () => {
    const log = await q<{ action: string }>(`select action from public.med_access_log where student_id = '${S1}' order by seq`);
    expect(log.map((x) => x.action)).toEqual(expect.arrayContaining(["profile.write", "profile.read"]));
    const aud = await q(`select 1 from public.dpdp_audit_logs where tenant_id = '${A}' and action = 'medical.profile.saved'`);
    expect(aud.length).toBeGreaterThanOrEqual(2);
  });
});

describe("2. allergy and emergency alert visibility", () => {
  let allergy: Any;
  it("a severe allergy is an alert automatically, and contacts are referenced from the guardian record", async () => {
    allergy = await t("medical_condition_save_v1", NURSE, { p_student_id: S1, p: { kind: "allergy", name: "Penicillin", severity: "life_threatening", reaction: "Anaphylaxis", action_plan: "Adrenaline auto-injector, call 112" } });
    expect(allergy.is_alert).toBe(true);
    await t("medical_condition_save_v1", NURSE, { p_student_id: S1, p: { kind: "dietary", name: "Peanut-free diet", severity: "mild" } });
    const c = await t("medical_contact_save_v1", NURSE, { p_student_id: S1, p: { guardian_id: G1, priority: 1, can_authorize_treatment: true } });
    expect(c.active).toBe(true);
    expect(await code(t("medical_contact_save_v1", NURSE, { p_student_id: S1, p: { guardian_id: GX } }))).toBe("22023");
    await t("medical_contact_save_v1", NURSE, { p_student_id: S1, p: { full_name: "Synthetic Neighbour", phone: "+919800000199", relationship: "neighbour", priority: 2 } });
  });
  it("the teacher of the class sees only the alert card for their student", async () => {
    const card = await t("medical_alert_card_v1", TEACH, { p_student_id: S1 });
    expect(card.alerts.map((a: Any) => a.name)).toEqual(["Penicillin"]);
    expect(card.emergency_contacts.length).toBe(2);
    expect(card.blood_group).toBeUndefined(); expect(card.medications).toBeUndefined(); expect(card.history_summary).toBeUndefined();
    expect(card.emergency_contacts[0].can_authorize_treatment).toBeUndefined();
  });
  it("a teacher of another class gets 'not found', and a teacher cannot open the full profile", async () => {
    expect(await code(t("medical_alert_card_v1", TEACH2, { p_student_id: S1 }))).toBe("42501");
    expect(await code(t("medical_profile_get_v1", TEACH, { p_student_id: S1 }))).toBe("42501");
    const list = await t("medical_alerts_list_v1", TEACH);
    expect(list.items.map((x: Any) => x.student_id)).toEqual([S1]);
    expect(JSON.stringify(list)).not.toContain("blood");
  });
  it("a condition edit needs the right version and is audited", async () => {
    expect(await code(t("medical_condition_save_v1", NURSE, { p_student_id: S1, p: { id: allergy.id, severity: "severe" }, p_expected_version: 9 }))).toBe("P0409");
    const up = await t("medical_condition_save_v1", NURSE, { p_student_id: S1, p: { id: allergy.id, severity: "severe" }, p_expected_version: 1 });
    expect(up.version).toBe(2);
  });
});

describe("3. clinic visit and treatment record", () => {
  let visit: Any;
  it("opens, updates, and closes a visit; only a sent-home outcome tells guardians", async () => {
    visit = await t("visit_open_v1", NURSE, { p_student_id: S1, p: { complaint: "Headache and mild fever", vitals: { temp_c: 38.1, pulse: 92 } } });
    expect(visit.visit_no).toMatch(/^CV\/\d{8}\/\d{3}$/);
    const u = await t("visit_update_v1", NURSE, { p_visit_id: visit.id, p: { assessment: "Viral fever likely", treatment: "Rest and fluids" }, p_expected_version: 1 });
    expect(u.version).toBe(2);
    expect(await code(t("visit_update_v1", NURSE, { p_visit_id: visit.id, p: { treatment: "x" }, p_expected_version: 1 }))).toBe("P0409");
    expect(await code(t("visit_close_v1", NURSE, { p_visit_id: visit.id, p: {} }))).toBe("22023");
    const c = await t("visit_close_v1", NURSE, { p_visit_id: visit.id, p: { outcome: "sent_home" } });
    expect(c.status).toBe("closed"); expect(c.guardians_notified).toBe(3);
    const n = await q(`select title, body from public.in_app_notifications where user_id = '${PG1}' order by created_at desc`);
    expect(n[0]!.title).toBe("Clinic visit for your child");
    expect(n[0]!.body).not.toMatch(/fever|headache/i);
  });
  it("closing again is a no-op, and a closed visit cannot be edited", async () => {
    expect((await t("visit_close_v1", NURSE, { p_visit_id: visit.id, p: { outcome: "sent_home" } })).replay).toBe(true);
    expect(await code(t("visit_update_v1", NURSE, { p_visit_id: visit.id, p: { treatment: "y" } }))).toBe("P0409");
    expect((await t("visit_list_v1", NURSE, { p: { student_id: S1 } })).items.length).toBe(1);
  });
  it("a visit for a student of another campus is not visible to this nurse", async () => {
    expect(await code(t("visit_open_v1", NURSE, { p_student_id: SN, p: { complaint: "Cough and cold" } }))).toBe("P0404");
    const own = await t("visit_open_v1", NURSE_N, { p_student_id: SN, p: { complaint: "Cough and cold" } });
    expect(await code(t("visit_get_v1", NURSE, { p_visit_id: own.id }))).toBe("P0404");
  });
});

describe("4. medication administration and history", () => {
  let med: Any;
  it("a medication needs guardian consent before it is given", async () => {
    med = await t("medication_save_v1", NURSE, { p_student_id: S1, p: { name: "Paracetamol 250mg", dose: "1 tablet", frequency: "when needed", min_interval_hours: 4, max_doses_per_day: 2 } });
    const held = await t("medication_administer_v1", NURSE, { p_medication_id: med.id, p: { idempotency_key: key("a") } });
    expect(held.administered).toBe(false); expect(held.reason).toBe("no guardian consent on file");
  });
  it("with consent: given once per key, interval and daily limit enforced, history append-only", async () => {
    await t("medical_consent_record_v1", NURSE, { p_student_id: S1, p: { guardian_id: G1, kind: "medication_administration" } });
    const kk = key("b");
    const one = await t("medication_administer_v1", NURSE, { p_medication_id: med.id, p: { idempotency_key: kk } });
    expect(one.administered).toBe(true);
    const replay = await t("medication_administer_v1", NURSE, { p_medication_id: med.id, p: { idempotency_key: kk } });
    expect(replay.replay).toBe(true); expect(replay.id).toBe(one.id);
    const soon = await t("medication_administer_v1", NURSE, { p_medication_id: med.id, p: { idempotency_key: key("c") } });
    expect(soon.reason).toBe("too soon after the last dose");
    const hist = await t("medication_history_v1", NURSE, { p_student_id: S1 });
    expect(hist.items.map((x: Any) => x.outcome).sort()).toEqual(["given", "held", "held"]);
    expect(await code(q(`update public.med_administrations set outcome = 'given'`))).toMatch(/append-only/);
    expect(await code(q(`delete from public.med_administrations`))).toMatch(/append-only/);
  });
  it("an override needs a written reason, the allergy block can only be overridden on the record, and a witness cannot be the nurse", async () => {
    const pen = await t("medication_save_v1", NURSE, { p_student_id: S1, p: { name: "Penicillin V", dose: "1 tablet", frequency: "daily", requires_consent: false } });
    const blocked = await t("medication_administer_v1", NURSE, { p_medication_id: pen.id, p: { idempotency_key: key("d") } });
    expect(blocked.reason).toBe("allergy conflict");
    expect(await code(t("medication_administer_v1", NURSE, { p_medication_id: pen.id, p: { idempotency_key: key("e"), emergency_override: true } }))).toBe("22023");
    expect(await code(t("medication_administer_v1", NURSE, { p_medication_id: pen.id, p: { idempotency_key: key("f"), witness_user_id: NURSE } }))).toBe("22023");
    const ok = await t("medication_administer_v1", NURSE, { p_medication_id: pen.id, p: { idempotency_key: key("g"), emergency_override: true, note: "Doctor on call approved by phone", witness_user_id: U.pA } });
    expect(ok.administered).toBe(true);
    const row = await q<{ emergency_override: boolean }>(`select emergency_override from public.med_administrations where id = '${ok.id}'`);
    expect(row[0]!.emergency_override).toBe(true);
  });
  it("stock is deducted from the earliest-expiring batch and never from an expired one", async () => {
    const sup = await t("supply_save_v1", NURSE, { p: { name: "Salbutamol inhaler", category: "medicine", campus_id: C.main, reorder_level: 2 } });
    await t("stock_receive_v1", NURSE, { p_supply_id: sup.id, p: { batch_no: "LATE", expiry_on: inDays(400), qty: 3 } });
    await t("stock_receive_v1", NURSE, { p_supply_id: sup.id, p: { batch_no: "EARLY", expiry_on: inDays(20), qty: 2 } });
    await q(`update public.med_batches set expiry_on = '${inDays(-1)}' where batch_no = 'EARLY'`);
    await t("stock_dispense_v1", NURSE, { p_supply_id: sup.id, p: { qty: 3 } });
    expect(await code(t("stock_dispense_v1", NURSE, { p_supply_id: sup.id, p: { qty: 1 } }))).toBe("P0409");
    const scan = await t("expiry_scan_v1", NURSE);
    expect(scan.expired_batches).toBe(1);
    expect((await t("expiry_scan_v1", NURSE)).expired_batches).toBe(0);
    const list = await t("stock_list_v1", NURSE);
    const row = list.items.find((x: Any) => x.id === sup.id);
    expect(Number(row.on_hand)).toBe(0); expect(row.below_reorder).toBe(true);
    expect(await code(t("stock_list_v1", TEACH))).toBe("42501");
  });
});

describe("5. injury or illness report and guardian notification", () => {
  let inc: Any;
  it("a teacher of the child reports; a serious incident tells guardians and the clinic at once, once", async () => {
    const kk = key("i");
    inc = await t("incident_report_v1", TEACH, { p_student_id: S1, p: { kind: "injury", severity: "serious", description: "Fell from the climbing frame, wrist swollen", location: "Playground", idempotency_key: kk } });
    expect(inc.incident_no).toMatch(/^INC\/\d{8}\/\d{3}$/); expect(inc.guardians_notified).toBe(3);
    const again = await t("incident_report_v1", TEACH, { p_student_id: S1, p: { kind: "injury", severity: "serious", description: "Fell from the climbing frame, wrist swollen", idempotency_key: kk } });
    expect(again.replay).toBe(true); expect(again.id).toBe(inc.id);
    expect((await q(`select 1 from public.med_notices where source_id = '${inc.id}'`)).length).toBe(3);
    expect((await q(`select status from public.med_notices where source_id = '${inc.id}' and guardian_id = '${G3}'`))[0]).toMatchObject({ status: "no_login" });
    expect((await q(`select 1 from public.in_app_notifications where user_id = '${NURSE}' and title = 'Urgent incident reported'`)).length).toBe(1);
  });
  it("the reporter sees only status; a teacher of another class cannot report for this student", async () => {
    const mine = await t("incident_mine_v1", TEACH);
    expect(mine.items[0]).toMatchObject({ incident_no: inc.incident_no, status: "reported" }); expect(mine.items[0].description).toBeUndefined();
    expect(await code(t("incident_get_v1", TEACH, { p_incident_id: inc.id }))).toBe("42501");
    expect(await code(t("incident_report_v1", TEACH2, { p_student_id: S1, p: { kind: "injury", description: "Another teacher's claim" } }))).toBe("42501");
  });
  it("the first-aid and emergency-response trail is append-only and moves the status", async () => {
    await t("incident_event_v1", NURSE, { p_incident_id: inc.id, p: { kind: "first_aid", note: "Ice pack and splint" } });
    const amb = await t("incident_event_v1", NURSE, { p_incident_id: inc.id, p: { kind: "ambulance_called", note: "108 called" } });
    expect(amb.status).toBe("under_care"); expect(amb.hospital_referral).toBe(true);
    await t("incident_event_v1", NURSE, { p_incident_id: inc.id, p: { kind: "reviewed" } });
    await t("incident_event_v1", NURSE, { p_incident_id: inc.id, p: { kind: "closed" } });
    expect(await code(t("incident_event_v1", NURSE, { p_incident_id: inc.id, p: { kind: "observation" } }))).toBe("P0409");
    const got = await t("incident_get_v1", NURSE, { p_incident_id: inc.id });
    expect(got.events.map((e: Any) => e.kind)).toEqual(["reported", "guardian_called", "first_aid", "ambulance_called", "reviewed", "closed"]);
    expect(JSON.stringify(got.events)).not.toContain("key:");
    expect(await code(q(`update public.med_incident_events set note = 'x'`))).toMatch(/append-only/);
  });
  it("guardians see the notice and can acknowledge it; the stranger parent cannot", async () => {
    const mine = await t("medical_parent_notices_v1", PG1);
    expect(mine.items.length).toBeGreaterThan(0); expect(mine.items.every((x: Any) => x.student_id === S1)).toBe(true);
    expect((await t("medical_parent_notices_v1", PGX)).items).toEqual([]);
    const nid = mine.items[0].id;
    expect((await t("notice_ack_v1", PG1, { p_notice_id: nid })).status).toBe("acknowledged");
    expect((await t("notice_ack_v1", PG1, { p_notice_id: nid })).replay).toBe(true);
    expect(await code(t("notice_ack_v1", PGX, { p_notice_id: nid }))).toBe("P0404");
  });
});

describe("6. medical document upload and authorized retrieval", () => {
  it("links an M25 document, lists it to medical staff only, and records each opening", async () => {
    const d = await t("medical_doc_link_v1", NURSE, { p_student_id: S1, p: { doc_kind: "medical_certificate", label: "Fit to return", document_ref: `m25:doc:${DOC}`, valid_from: today } });
    expect((await t("medical_doc_link_v1", NURSE, { p_student_id: S1, p: { doc_kind: "medical_certificate", document_ref: `m25:doc:${DOC}` } })).id).toBe(d.id);
    expect(await code(t("medical_doc_link_v1", NURSE, { p_student_id: S1, p: { doc_kind: "report", document_ref: `m25:doc:${id("f", 99)}` } }))).toBe("P0404");
    expect((await t("medical_doc_list_v1", NURSE, { p_student_id: S1 })).items.length).toBe(1);
    expect(await code(t("medical_doc_list_v1", TEACH, { p_student_id: S1 }))).toBe("42501");
    expect(await code(t("medical_doc_list_v1", PG1, { p_student_id: S1 }))).toBe("42501");
    expect((await t("medical_doc_open_v1", U.pA, { p_doc_id: d.id })).document_ref).toBe(`m25:doc:${DOC}`);
    expect(await code(t("medical_doc_open_v1", NURSE_N, { p_doc_id: d.id }))).toBe("P0404");
    expect((await q(`select 1 from public.dpdp_audit_logs where action = 'medical.document.opened'`)).length).toBe(1);
    expect((await t("medical_doc_remove_v1", NURSE, { p_doc_id: d.id })).status).toBe("removed");
    expect((await t("medical_doc_remove_v1", NURSE, { p_doc_id: d.id })).replay).toBe(true);
  });
  it("immunization and screening records, a parent view without welfare data", async () => {
    await t("immunization_save_v1", NURSE, { p_student_id: S1, p: { vaccine: "MMR", dose_no: 1, status: "given", given_on: inDays(-300) } });
    await t("immunization_save_v1", NURSE, { p_student_id: S1, p: { vaccine: "Typhoid", dose_no: 1, status: "due", due_on: inDays(-5) } });
    expect(await code(t("immunization_save_v1", NURSE, { p_student_id: S1, p: { vaccine: "Polio", status: "given" } }))).toBe("22023");
    const list = await t("immunization_list_v1", NURSE, { p: { student_id: S1 } });
    expect(list.items.find((x: Any) => x.vaccine === "Typhoid").status).toBe("overdue");
    expect(await code(t("screening_save_v1", NURSE, { p_student_id: S1, p: { kind: "vision", screened_on: today, outcome: "follow_up" } }))).toBe("22023");
    const s = await t("screening_save_v1", NURSE, { p_student_id: S1, p: { kind: "vision", screened_on: today, outcome: "follow_up", follow_up_on: inDays(14), result: { left: "6/9", right: "6/6" } } });
    expect(s.guardians_notified).toBe(3);
    const view = await t("medical_parent_view_v1", PG1, { p_student_id: S1 });
    expect(view.conditions.map((c: Any) => c.name)).toContain("Penicillin"); expect(view.conditions[0].action_plan).toBeNull();
    expect(view.immunizations.length).toBe(2); expect(JSON.stringify(view)).not.toMatch(/safeguard|counsel|welfare/i);
    expect(await code(t("medical_parent_view_v1", PGX, { p_student_id: S1 }))).toBe("P0404");
    expect(await code(t("medical_parent_view_v1", PG1, { p_student_id: S2 }))).toBe("P0404");
  });
});

describe("7. welfare referral and restricted case access", () => {
  let ref: Any, cs: Any;
  it("a teacher refers; the referrer sees only the status", async () => {
    ref = await t("welfare_refer_v1", TEACH, { p_student_id: S1, p: { route: "counselling", reason: "Withdrawn and crying often in the last two weeks" } });
    expect((await t("welfare_refer_v1", TEACH, { p_student_id: S1, p: { route: "counselling", reason: "Withdrawn and crying often in the last two weeks" } })).replay).toBe(true);
    expect((await t("welfare_my_referrals_v1", TEACH)).items[0]).toMatchObject({ status: "submitted", route: "counselling" });
    expect(JSON.stringify(await t("welfare_my_referrals_v1", TEACH))).not.toContain("crying");
    expect(await code(t("welfare_refer_v1", TEACH2, { p_student_id: S1, p: { route: "counselling", reason: "Not my class at all, but still" } }))).toBe("42501");
  });
  it("the queue is visible to the counsellor only; counselling needs consent unless urgent", async () => {
    expect((await t("welfare_referral_list_v1", COUNS)).items.length).toBe(1);
    expect((await t("welfare_referral_list_v1", TEACH)).items).toEqual([]);
    expect((await t("welfare_referral_list_v1", SAFE)).items).toEqual([]);
    expect(await code(t("welfare_case_open_v1", COUNS, { p_student_id: S1, p: { kind: "counselling", referral_id: ref.id } }))).toBe("P0409");
    await t("medical_consent_record_v1", NURSE, { p_student_id: S1, p: { guardian_id: G1, kind: "counselling" } });
    cs = await t("welfare_case_open_v1", COUNS, { p_student_id: S1, p: { kind: "counselling", referral_id: ref.id } });
    expect(cs.case_no).toMatch(/^WC\/\d{8}\/\d{3}$/);
    expect((await t("welfare_case_open_v1", COUNS, { p_student_id: S1, p: { kind: "counselling", referral_id: ref.id } })).replay).toBe(true);
  });
  it("notes are readable by the counsellor only; the principal sees the case exists but not its content", async () => {
    await t("welfare_note_add_v1", COUNS, { p_case_id: cs.id, p_body: "Session one: discussed friendship difficulties." });
    expect((await t("welfare_notes_list_v1", COUNS, { p_case_id: cs.id })).items.length).toBe(1);
    expect(await code(t("welfare_notes_list_v1", U.pA, { p_case_id: cs.id }))).toBe("42501");
    const asPrincipal = await t("welfare_case_get_v1", U.pA, { p_case_id: cs.id });
    expect(asPrincipal.concern).toBeNull(); expect(asPrincipal.visibility).toBe("meta");
    for (const who of [TEACH, NURSE, CLERK, SAFE]) expect(await code(t("welfare_case_get_v1", who, { p_case_id: cs.id }))).toBe("P0404");
    expect(await code(t("welfare_case_get_v1", PG1, { p_case_id: cs.id }))).toBe("P0404");
    expect(await code(t("welfare_notes_list_v1", PG1, { p_case_id: cs.id }))).toBe("P0404");
  });
  it("escalation to safeguarding is no longer done in M22: it is refused with a pointer to the safeguarding module, and the case is unchanged (platform hardening)", async () => {
    expect(await code(t("welfare_escalate_v1", COUNS, { p_case_id: cs.id, p: { reason: "short" } }))).toBe("22023");
    expect(await code(t("welfare_escalate_v1", COUNS, { p_case_id: cs.id, p: { reason: "Disclosure that suggests risk of harm at home" } }))).toBe("22023");
    expect((await t("welfare_case_get_v1", COUNS, { p_case_id: cs.id })).kind).toBe("counselling");
    // A historical safeguarding case (created before the boundary) is simulated by switching the guard off for one statement. It is never created through a function any more.
    await q(`alter table public.wel_cases disable trigger wel_cases_no_new_safeguarding`);
    await q(`update public.wel_cases set kind = 'safeguarding', status = 'escalated', assigned_to = null, version = version + 1 where id = '${cs.id}'`);
    await q(`alter table public.wel_cases enable trigger wel_cases_no_new_safeguarding`);
    await q(`insert into public.wel_case_notes (tenant_id, campus_id, case_id, author_id, body) select tenant_id, campus_id, id, '${COUNS}', 'Escalated to safeguarding: historical' from public.wel_cases where id = '${cs.id}'`);
    expect(await code(t("welfare_case_get_v1", COUNS, { p_case_id: cs.id }))).toBe("P0404");
    expect((await t("welfare_notes_list_v1", SAFE, { p_case_id: cs.id })).items.length).toBe(2);
    // A principal no longer reads safeguarding case content through the general medical-lead path.
    expect(await code(t("welfare_notes_list_v1", U.pA, { p_case_id: cs.id }))).toBe("P0404");
    expect(await code(t("welfare_case_get_v1", U.pA, { p_case_id: cs.id }))).toBe("P0404");
  });
  it("follow-ups, update with version, closing needs a note and no open follow-ups", async () => {
    const f = await t("welfare_followup_save_v1", SAFE, { p_case_id: cs.id, p: { due_on: inDays(7), purpose: "Check in with the child" } });
    expect(await code(t("welfare_followup_save_v1", SAFE, { p_case_id: cs.id, p: { due_on: inDays(7), purpose: "x", assigned_to: COUNS } }))).toBe("22023");
    const cur = await t("welfare_case_get_v1", SAFE, { p_case_id: cs.id });
    expect(await code(t("welfare_case_update_v1", SAFE, { p_case_id: cs.id, p: { status: "in_progress" }, p_expected_version: cur.version + 3 }))).toBe("P0409");
    expect((await t("welfare_case_update_v1", SAFE, { p_case_id: cs.id, p: { status: "in_progress" }, p_expected_version: cur.version })).status).toBe("in_progress");
    expect(await code(t("welfare_case_close_v1", SAFE, { p_case_id: cs.id, p_note: "Resolved with family and agency" }))).toBe("P0409");
    await t("welfare_followup_save_v1", SAFE, { p_case_id: cs.id, p: { id: f.id, status: "done" } });
    expect(await code(t("welfare_case_close_v1", SAFE, { p_case_id: cs.id, p_note: "short" }))).toBe("22023");
    expect((await t("welfare_case_close_v1", SAFE, { p_case_id: cs.id, p_note: "Resolved with family and agency" })).status).toBe("closed");
    expect((await t("welfare_case_close_v1", SAFE, { p_case_id: cs.id, p_note: "Resolved with family and agency" })).replay).toBe(true);
    expect(await code(t("welfare_note_add_v1", SAFE, { p_case_id: cs.id, p_body: "late note here" }))).toBe("P0409");
    const events = await q<{ kind: string }>(`select kind from public.wel_case_events where case_id = '${cs.id}' order by seq`);
    expect(events.map((x) => x.kind)).toEqual(expect.arrayContaining(["opened", "closed"]));
    expect(await code(q(`delete from public.wel_case_notes`))).toMatch(/append-only/);
  });
  it("a new safeguarding referral or case is refused in M22 (platform hardening); safeguarding concerns go to the safeguarding module", async () => {
    expect(await code(t("welfare_refer_v1", TEACH, { p_student_id: S1, p: { route: "safeguarding", reason: "Unexplained bruising on the arms observed today" } }))).toBe("22023");
    expect(await code(t("welfare_case_open_v1", SAFE, { p_student_id: S1, p: { kind: "safeguarding", severity: "high" } }))).toBe("22023");
    const r = await t("welfare_refer_v1", TEACH, { p_student_id: S1, p: { route: "counselling", reason: "Withdrawn since the start of term and sleeping in class" } });
    expect(r.referral_no).toBeTruthy();
  });
});

describe("8. emergency access and immutable audit", () => {
  it("any staff member on the campus opens the card with a reason; guardians and the clinic are told; the same minute twice is the same access", async () => {
    const kk = key("em");
    expect(await code(t("emergency_access_v1", CLERK, { p_student_id: S1, p: { idempotency_key: kk, reason: "short" } }))).toBe("22023");
    const r = await t("emergency_access_v1", CLERK, { p_student_id: S1, p: { idempotency_key: kk, reason: "Child collapsed in the corridor, nurse not reachable" } });
    expect(r.replay).toBe(false); expect(r.card.conditions.map((c: Any) => c.name)).toContain("Penicillin"); expect(r.card.contacts.length).toBe(2); expect(r.guardians_notified).toBe(3);
    const again = await t("emergency_access_v1", CLERK, { p_student_id: S1, p: { idempotency_key: kk, reason: "Child collapsed in the corridor, nurse not reachable" } });
    expect(again.replay).toBe(true); expect(again.access_id).toBe(r.access_id);
    const other = await t("emergency_access_v1", CLERK, { p_student_id: S1, p: { idempotency_key: key("em"), reason: "Reading it again during the emergency" } });
    expect(other.access_id).toBe(r.access_id);
    expect(await code(t("emergency_access_v1", CLERK, { p_student_id: S2, p: { idempotency_key: kk, reason: "Reusing a key for another child" } }))).toBe("P0409");
    expect((await q(`select 1 from public.in_app_notifications where user_id = '${PG1}' and title = 'Emergency medical information accessed'`)).length).toBe(1);
    expect((await q(`select 1 from public.in_app_notifications where user_id = '${NURSE}' and title = 'Emergency medical access'`)).length).toBe(1);
  });
  it("a different campus cannot use it, parents cannot, and it is rate limited", async () => {
    expect(await code(t("emergency_access_v1", NURSE_N, { p_student_id: S1, p: { idempotency_key: key("em"), reason: "Wrong campus attempt should fail" } }))).toBe("P0404");
    expect(await code(t("emergency_access_v1", PG1, { p_student_id: S1, p: { idempotency_key: key("em"), reason: "A parent should not use this" } }))).toBe("42501");
    for (let i = 3; i <= 8; i++) {
      const ok = i <= 7;
      const p = t("emergency_access_v1", TEACH2, { p_student_id: stu(i), p: { idempotency_key: key("rl"), reason: "Rate limit probe, synthetic emergency" } });
      if (ok) await p; else expect(await code(p)).toBe("P0414");
    }
  });
  it("the log of emergency access is readable by the principal and the nurse, and cannot be edited by anyone", async () => {
    expect((await t("emergency_access_list_v1", U.pA)).items.length).toBeGreaterThanOrEqual(1);
    expect((await t("emergency_access_list_v1", NURSE)).items.every((x: Any) => x.campus_id === C.main)).toBe(true);
    expect(await code(t("emergency_access_list_v1", CLERK))).toBe("42501");
    expect(await code(q(`update public.med_emergency_access set reason = 'edited'`))).toMatch(/append-only/);
    expect(await code(q(`delete from public.med_access_log`))).toMatch(/append-only/);
    expect(await code(q(`truncate public.med_access_log`))).toMatch(/append-only/);
    const log = await t("medical_access_log_v1", U.pA, { p: { emergency: true } });
    expect(log.items.length).toBeGreaterThan(0); expect(log.items.every((x: Any) => x.emergency)).toBe(true);
    expect(await code(t("medical_access_log_v1", NURSE))).toBe("42501");
  });
});

describe("9. unauthorized teacher, guardian and campus access", () => {
  it("none of the read functions answer a guardian, a clerk or a teacher with medical data", async () => {
    for (const fn of ["medical_profile_get_v1", "medication_list_v1", "medication_history_v1", "medical_consent_list_v1", "medical_doc_list_v1", "screening_list_v1", "medical_disclosure_list_v1"]) {
      for (const who of [PG1, TEACH, CLERK]) expect(await code(t(fn, who, { p_student_id: S1 })), `${fn} ${who}`).toMatch(/^42501$/);
    }
    for (const who of [PG1, TEACH, CLERK]) expect(await code(t("visit_list_v1", who))).toBe("42501");
  });
  it("a principal limited to the main campus cannot read a north student, and a north nurse cannot read a main student", async () => {
    expect(await code(t("medical_profile_get_v1", U.cpMain, { p_student_id: SN }))).toBe("P0404");
    expect(await code(t("medical_profile_get_v1", NURSE_N, { p_student_id: S1 }))).toBe("P0404");
    expect(await code(t("medical_profile_get_v1", NURSE, { p_student_id: SN }))).toBe("P0404");
  });
  it("sharing outside the school needs a documented data-sharing consent that names the recipient", async () => {
    expect(await code(t("medical_disclosure_v1", NURSE, { p_student_id: S1, p: { recipient: "Star Insurance", categories: ["allergy"], purpose: "Trip insurance quote" } }))).toBe("P0409");
    await t("medical_consent_record_v1", NURSE, { p_student_id: S1, p: { guardian_id: G1, kind: "data_sharing", scope: "Star Insurance for trip cover" } });
    expect(await code(t("medical_disclosure_v1", NURSE, { p_student_id: S1, p: { recipient: "Another Insurer", categories: ["allergy"], purpose: "Trip insurance quote" } }))).toBe("P0409");
    const d = await t("medical_disclosure_v1", NURSE, { p_student_id: S1, p: { recipient: "Star Insurance", categories: ["allergy"], purpose: "Trip insurance quote" } });
    expect(d.id).toBeTruthy();
    expect((await t("medical_disclosure_list_v1", NURSE, { p_student_id: S1 })).items.length).toBe(1);
    const gone = await t("medical_parent_consent_v1", PG1, { p_student_id: S1, p: { kind: "data_sharing", action: "revoke" } });
    expect(gone.status).toBe("revoked");
    expect(await code(t("medical_disclosure_v1", NURSE, { p_student_id: S1, p: { recipient: "Star Insurance", categories: ["allergy"], purpose: "Trip insurance quote" } }))).toBe("P0409");
  });
  it("a consent can only come from a guardian linked to this child", async () => {
    expect(await code(t("medical_consent_record_v1", NURSE, { p_student_id: S1, p: { guardian_id: GX, kind: "screening" } }))).toBe("22023");
    expect(await code(t("medical_parent_consent_v1", PGX, { p_student_id: S1, p: { kind: "screening" } }))).toBe("P0404");
  });
  it("reports hide small groups and welfare reports are only for welfare staff", async () => {
    const rep = await t("medical_report_v1", NURSE, { p: { report: "incidents" } });
    expect(rep.rows.every((r: Any) => r.count === "<5")).toBe(true);
    expect(await code(t("medical_report_v1", NURSE, { p: { report: "welfare" } }))).toBe("42501");
    expect((await t("medical_report_v1", COUNS, { p: { report: "welfare" } })).report).toBe("welfare");
    const dash = await t("medical_dashboard_v1", NURSE);
    expect(dash.medical.open_incidents).toBeDefined(); expect(dash.welfare).toBeUndefined();
    expect((await t("medical_dashboard_v1", SAFE)).welfare).toBeDefined();
    expect(await code(t("medical_dashboard_v1", CLERK))).toBe("42501");
  });
});

describe("10. school isolation, direct table access and concurrent edits", () => {
  it("another school cannot see or touch this school's students, designations or documents", async () => {
    expect(await code(t("medical_profile_get_v1", U.pB, { p_student_id: S1 }, T.B))).toBe("P0404");
    expect(await code(t("medical_profile_save_v1", U.pA, { p_student_id: S1, p: { weight_kg: 1 } }, T.B))).toBe("42501");
    expect(await code(t("welfare_case_get_v1", U.pB, { p_case_id: id("f", 1) }, T.B))).toBe("P0404");
    expect((await t("medical_designation_list_v1", U.pB, {}, T.B)).items).toEqual([]);
  });
  it("no client role can read or write a medical table directly", async () => {
    for (const tbl of ["med_profiles", "med_conditions", "wel_cases", "wel_case_notes", "med_access_log", "med_emergency_access"]) {
      const g = await q<{ r: string }>(`select string_agg(distinct grantee, ',') r from information_schema.role_table_grants where table_schema = 'public' and table_name = '${tbl}' and grantee in ('anon', 'authenticated', 'PUBLIC')`);
      expect(g[0]!.r, tbl).toBeNull();
      const rls = await q<{ r: boolean; f: boolean }>(`select relrowsecurity r, relforcerowsecurity f from pg_class where oid = 'public.${tbl}'::regclass`);
      expect(rls[0]).toEqual({ r: true, f: true });
    }
  });
  it("two concurrent profile edits on the same version: exactly one wins", async () => {
    const cur = (await t("medical_profile_get_v1", NURSE, { p_student_id: S1 })).profile.version;
    const res = await Promise.allSettled([
      t("medical_profile_save_v1", NURSE, { p_student_id: S1, p: { weight_kg: 40 }, p_expected_version: cur }),
      t("medical_profile_save_v1", NURSE, { p_student_id: S1, p: { weight_kg: 41 }, p_expected_version: cur }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await t("medical_profile_get_v1", NURSE, { p_student_id: S1 })).profile.version).toBe(cur + 1);
  });
  it("daily maintenance runs once a day", async () => {
    const a = await t("medical_maintenance_v1", U.pA); const b = await t("medical_maintenance_v1", U.pA);
    expect(a.ran).toBe(true); expect(b.ran).toBe(false);
    expect(await code(t("medical_maintenance_v1", NURSE))).toBe("42501");
  });
});
