import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { ZodError } from "zod";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createStaffService } from "@/lib/modules/staff/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createAcademicIntelligenceService } from "@/lib/modules/academic-intelligence/service";
import { processAcademicEvent } from "@/lib/modules/academic-intelligence/event-processor";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1", principalB: "10000000-0000-4000-8000-0000000000b1", adminStaff: "10000000-0000-4000-8000-0000000000f2",
  teacher1: "10000000-0000-4000-8000-0000000000d1", teacher2: "10000000-0000-4000-8000-0000000000d2",
  parent: "10000000-0000-4000-8000-0000000000c1", parent2: "10000000-0000-4000-8000-0000000000c2", student: "10000000-0000-4000-8000-0000000000e1",
};
const LEVELS = ["Beginning", "Developing", "Proficient", "Advanced"];

let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return String(e.status); throw e; } throw new Error("expected failure"); };
const ctx = (tenantId: string, userId: string, role: string) => ({ tenantId, userId, role: role as never });
type Any = ReturnType<typeof JSON.parse>;

const svc = () => createAcademicIntelligenceService(rpc);
let ai: ReturnType<typeof svc>;
const principal = ctx(TA, U.principalA, "principal"), admin = ctx(TA, U.adminStaff, "admin_staff"), t1 = ctx(TA, U.teacher1, "teacher"), t2 = ctx(TA, U.teacher2, "teacher");
const parent = ctx(TA, U.parent, "parent"), parent2 = ctx(TA, U.parent2, "parent"), student = ctx(TA, U.student, "student"), principalB = ctx(TB, U.principalB, "principal");

interface Org { session: string; class1: string; secA: string; secB: string; subject: string; s1: string; s2: string; s3: string; s4: string; examSchedule: string }
let A: Org;
const ids = {} as Record<"fw" | "ch" | "topicPre" | "topicMain" | "cPre" | "cMain" | "gapS1" | "gapSection" | "draft" | "draft2", string>;

async function seed(): Promise<Org> {
  const actor = { tenantId: TA, userId: U.principalA };
  const academics = createAcademicsService(rpc), staff = createStaffService(rpc), sis = createSisService(rpc);
  const session = (await academics.create(actor, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await academics.activateSession(actor, session);
  const class1 = (await academics.create(actor, "class", { name: "Class 1", code: "C1" })).id as string;
  const secA = (await academics.create(actor, "section", { class_id: class1, name: "A" })).id as string;
  const secB = (await academics.create(actor, "section", { class_id: class1, name: "B" })).id as string;
  const subject = (await academics.create(actor, "subject", { name: "Maths", code: "MAT" })).id as string;
  const staff1 = (await staff.create(actor, { employee_code: "AT1", full_name: "Teacher One" })).id as string;
  const staff2 = (await staff.create(actor, { employee_code: "AT2", full_name: "Teacher Two" })).id as string;
  await staff.assign(actor, staff1, { academic_session_id: session, section_id: secA, is_class_teacher: true });
  await staff.assign(actor, staff2, { academic_session_id: session, section_id: secB, is_class_teacher: true });
  const kid = async (no: string, section: string) =>
    (await sis.createStudent(actor, { student: { admission_no: `A${no}`, full_name: `Student A${no}` }, guardian: { full_name: `Parent ${no}`, phone: `981000000${no}` }, enrollment: { academic_session_id: session, section_id: section, roll_no: Number(no) } })).student.id as string;
  const s1 = await kid("1", secA), s2 = await kid("2", secA), s3 = await kid("3", secA), s4 = await kid("4", secB);
  await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.teacher1, staff1]);
  await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.teacher2, staff2]);
  await db.query(`update public.guardians set user_id=$1 where tenant_id=$3 and phone=$2`, [U.parent, "+919810000001", TA]);
  await db.query(`update public.guardians set user_id=$1 where tenant_id=$3 and phone=$2`, [U.parent2, "+919810000004", TA]);
  await db.query(`update public.students set user_id=$1 where id=$2`, [U.student, s1]);
  const scale = (await one<{ id: string }>(`insert into public.grading_scales (tenant_id, name, bands_json) values ($1,'CBSE','[]') returning id`, [TA])).id;
  const term = (await one<{ id: string }>(`insert into public.exam_terms (tenant_id, academic_session_id, grading_scale_id, name, term_code, status) values ($1,$2,$3,'T1','T1','published') returning id`, [TA, session, scale])).id;
  const examSchedule = (await one<{ id: string }>(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [TA, term, class1, subject])).id;
  return { session, class1, secA, secB, subject, s1, s2, s3, s4, examSchedule };
}

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  ai = svc();
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'), ('${TA}', '${U.adminStaff}', 'admin_staff', 'active'),
      ('${TA}', '${U.teacher1}', 'teacher', 'active'), ('${TA}', '${U.teacher2}', 'teacher', 'active'),
      ('${TA}', '${U.parent}', 'parent', 'active'), ('${TA}', '${U.parent2}', 'parent', 'active'), ('${TA}', '${U.student}', 'student', 'active');
  `);
  A = await seed();
}, 240_000);

const TABLES = ["curriculum_frameworks", "curriculum_chapters", "curriculum_topics", "competencies", "assessment_competency_mappings", "student_competency_evidence",
  "competency_progress_snapshots", "holistic_observations", "learning_gap_detections", "academic_interventions", "ai_grading_jobs", "ai_grading_suggestions", "teacher_approval_records"];

describe("schema hardening", () => {
  it("enables AND forces RLS, tenant_id NOT NULL, no client writes, no write policies", async () => {
    for (const t of TABLES) {
      const r = await one<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`);
      expect(r, t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect((await one<{ is_nullable: string }>(`select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`, [t])).is_nullable).toBe("NO");
      expect(await denied(asUser(U.principalA, () => db.query(`delete from public.${t}`))), `${t} delete`).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`update public.${t} set tenant_id = tenant_id`))), `${t} update`).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`insert into public.${t} (tenant_id) values ($1)`, [TA]))), `${t} insert`).toBe("42501");
    }
    expect(await q(`select policyname from pg_policies where schemaname='public' and tablename = any($1) and cmd <> 'SELECT'`, [TABLES])).toEqual([]);
  });
  it("every acad_* SECURITY DEFINER function pins search_path and only service_role can run it", async () => {
    const fns = await q<{ proc: string; cfg: string[] | null; anon: boolean; authed: boolean; svc: boolean }>(`
      select p.oid::regprocedure::text as proc, p.proconfig as cfg,
             has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authed, has_function_privilege('service_role', p.oid, 'execute') as svc
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and p.proname like 'acad\\_%'`);
    expect(fns.length).toBeGreaterThanOrEqual(19);
    for (const f of fns) { expect(f.cfg?.join(","), f.proc).toContain("search_path="); expect(f.anon, f.proc).toBe(false); expect(f.authed, f.proc).toBe(false); expect(f.svc, f.proc).toBe(true); }
  });
  it("parents and students have no policy on educator-only tables", async () => {
    const pols = await q<{ tablename: string; qual: string }>(`select tablename, qual from pg_policies where schemaname='public' and tablename = any($1)`, [TABLES]);
    const sensitive = ["student_competency_evidence", "learning_gap_detections", "academic_interventions", "ai_grading_jobs", "ai_grading_suggestions", "teacher_approval_records"];
    for (const p of pols.filter((x) => sensitive.includes(x.tablename))) expect(p.qual, p.tablename).not.toMatch(/is_guardian_of|is_published_to_parent/);
  });
  it("explanation_json is not readable by clients", async () => {
    expect(await denied(asUser(U.principalA, () => db.query(`select explanation_json from public.competency_progress_snapshots`)))).toBe("42501");
  });
});

describe("curriculum graph", () => {
  it("builds framework, chapter, topics with a prerequisite, and competencies", async () => {
    const fw = await ai.curriculum.upsert(admin, { kind: "framework", data: { name: "CBSE", board_code: "CBSE", version_label: "2026" } });
    ids.fw = fw.id as string;
    const ch = await ai.curriculum.upsert(admin, { kind: "chapter", data: { framework_id: ids.fw, class_id: A.class1, subject_id: A.subject, chapter_no: 1, title: "Numbers" } });
    ids.ch = ch.id as string;
    ids.topicPre = (await ai.curriculum.upsert(admin, { kind: "topic", data: { chapter_id: ids.ch, topic_code: "T1", title: "Place value" } })).id as string;
    ids.topicMain = (await ai.curriculum.upsert(admin, { kind: "topic", data: { chapter_id: ids.ch, topic_code: "T2", title: "Fractions", prerequisite_topic_id: ids.topicPre } })).id as string;
    const base = { framework_id: ids.fw, class_id: A.class1, subject_id: A.subject, descriptor_levels_json: LEVELS };
    ids.cPre = (await ai.competencies.create(admin, { ...base, topic_id: ids.topicPre, code: "NUM.PV", title: "Reads place value" })).id as string;
    ids.cMain = (await ai.competencies.create(admin, { ...base, topic_id: ids.topicMain, code: "NUM.FR", title: "Compares fractions", bloom_level: "apply" })).id as string;
    expect((await ai.competencies.list(t1, { subject_id: A.subject })).total).toBe(2);
    expect((await ai.curriculum.list(t1, "topic", { chapter_id: ids.ch })).items.map((x) => x.topic_code)).toEqual(["T1", "T2"]);
  });
  it("rejects prerequisite loops, duplicates, self-prerequisites and bad level lists", async () => {
    expect(await failCode(ai.curriculum.upsert(admin, { kind: "topic", data: { chapter_id: ids.ch, topic_code: "T1", title: "dup" } }))).toBe("23505");
    expect(await denied(db.query(`update public.curriculum_topics set prerequisite_topic_id = id where id = $1`, [ids.topicPre]))).toBe("22023");
    expect(await failCode(rpc.rpc("acad_curriculum_upsert", { p_tenant_id: TA, p_actor: U.adminStaff, p_kind: "topic", p_data: { id: ids.topicPre, prerequisite_topic_id: ids.topicMain } }).then((r) => { if (r.error) throw new RpcError("x", r.error.code, r.error.message); }))).toBe("22023");
    await expect(ai.competencies.create(admin, { framework_id: ids.fw, class_id: A.class1, subject_id: A.subject, code: "X", title: "x", descriptor_levels_json: ["only one"] })).rejects.toBeInstanceOf(ZodError);
    await expect(ai.curriculum.upsert(admin, { kind: "framework", data: { name: "x", board_code: "x", version_label: "1", extra: 1 } })).rejects.toBeInstanceOf(ZodError);
  });
  it("maps an exam to a competency, idempotently, and rejects an unknown source", async () => {
    const m = { source_type: "exam_schedule", source_id: A.examSchedule, competency_id: ids.cMain, weight: 2 };
    await ai.mapAssessment(admin, m); await ai.mapAssessment(admin, { ...m, weight: 3 });
    expect(await q(`select weight from public.assessment_competency_mappings where tenant_id=$1`, [TA])).toEqual([{ weight: "3.00" }]);
    expect(await failCode(ai.mapAssessment(admin, { ...m, source_id: "00000000-0000-4000-8000-00000000dead" }))).toBe("P0404");
  });
});

describe("evidence pipeline: evidence -> snapshot -> gap, atomically", () => {
  it("records evidence, recalculates the explainable snapshot and opens a gap", async () => {
    const pre = await ai.recordEvidence(t1, { academic_session_id: A.session, section_id: A.secA, student_id: A.s1, competency_id: ids.cPre, evidence_type: "quiz", score_pct: 40 });
    expect(pre.snapshot).toMatchObject({ status: "needs_support", confidence: "low", evidence_count: 1 });
    expect(pre.snapshot.explanation_json).toBeUndefined();
    const r = await ai.recordEvidence(t1, { academic_session_id: A.session, section_id: A.secA, student_id: A.s1, competency_id: ids.cMain, evidence_type: "exam", score_pct: 30, source_id: A.examSchedule });
    expect(r.snapshot).toMatchObject({ estimated_mastery_pct: 30, status: "needs_support", algorithm_version: "v1_recency_weighted" });
    expect(r.gaps).toHaveLength(1);
    expect(r.gaps[0]).toMatchObject({ scope: "student", gap_type: "prerequisite_gap", severity: "priority", status: "open" });
    const stored = await one<{ explanation_json: Any }>(`select explanation_json from public.competency_progress_snapshots where student_id=$1 and competency_id=$2`, [A.s1, ids.cMain]);
    expect(stored.explanation_json.items[0]).toMatchObject({ type: "exam", score_pct: 30, share_pct: 100 });
  });
  it("opens a section gap once three students need support, and reports it only to the teacher of that section", async () => {
    for (const [s, pct] of [[A.s2, 30], [A.s3, 35]] as const) await ai.recordEvidence(t1, { academic_session_id: A.session, section_id: A.secA, student_id: s, competency_id: ids.cMain, evidence_type: "exam", score_pct: pct });
    const view = (await ai.classGaps(t1, A.secA)) as Any;
    const section = view.gaps.find((g: Any) => g.scope === "section" && g.competency_id === ids.cMain);
    expect(section).toMatchObject({ severity: "priority", affected_student_count: 3, competency_code: "NUM.FR", prerequisite_topic_title: "Place value" });
    ids.gapS1 = view.gaps.find((g: Any) => g.scope === "student" && g.student_id === A.s1 && g.competency_id === ids.cMain).id;
    ids.gapSection = section.id;
    expect(await failCode(ai.classGaps(t2, A.secA))).toBe("42501");
    expect(await failCode(ai.classGaps(parent, A.secA))).toBe("42501");
    expect(await failCode(ai.classGaps(student, A.secA))).toBe("42501");
    expect(((await ai.classGaps(admin, A.secB)) as Any).gaps).toEqual([]);
  });
  it("only a teacher of the section can add evidence, and only for students enrolled there", async () => {
    const e = { academic_session_id: A.session, section_id: A.secA, student_id: A.s1, competency_id: ids.cMain, evidence_type: "quiz", score_pct: 50 };
    expect(await failCode(ai.recordEvidence(t2, e))).toBe("42501");
    expect(await failCode(ai.recordEvidence(t1, { ...e, student_id: A.s4 }))).toBe("P0415");
    expect(await failCode(ai.recordEvidence(t1, { ...e, competency_id: "00000000-0000-4000-8000-00000000dead" }))).toBe("P0404");
    await expect(ai.recordEvidence(t1, { ...e, score_pct: 120 })).rejects.toBeInstanceOf(ZodError);
    expect(await q(`select 1 from public.student_competency_evidence where student_id=$1 and score_pct=50`, [A.s1])).toEqual([]);
  });
  it("a failed commit leaves no evidence behind (atomic)", async () => {
    const before = (await one<{ n: number }>(`select count(*)::int n from public.student_competency_evidence`)).n;
    const bad = await rpc.rpc("acad_commit_evidence", { p_tenant_id: TA, p_actor: U.teacher1, p_role: "teacher", p_data: {
      academic_session_id: A.session, section_id: A.secA, student_id: A.s1, competency_id: ids.cMain, evidence: { evidence_type: "quiz", score_pct: 70 },
      snapshot: { estimated_mastery_pct: 140, status: "secure", confidence: "low", evidence_count: 1, explanation_json: {} } } });
    expect(bad.error?.code).toBe("23514");
    expect((await one<{ n: number }>(`select count(*)::int n from public.student_competency_evidence`)).n).toBe(before);
  });
  it("turns a graded-exam event into evidence through the pure adapter", async () => {
    const out = processAcademicEvent({ type: "assessment.graded", student_id: A.s2, section_id: A.secA, exam_schedule_id: A.examSchedule, marks: 20, max_marks: 25, occurred_at: new Date().toISOString() }, [{ competency_id: ids.cMain, weight: 2 }]);
    if (out.action !== "record_evidence") throw new Error("expected evidence");
    for (const e of out.evidence) await ai.recordEvidence(t1, { academic_session_id: A.session, section_id: e.section_id, student_id: e.student_id, competency_id: e.competency_id, evidence_type: e.evidence_type, source_id: e.source_id ?? undefined, score_pct: e.score_pct ?? undefined, reliability_weight: e.reliability_weight, observed_at: e.observed_at });
    const s = await one<{ evidence_count: number; confidence: string }>(`select evidence_count, confidence from public.competency_progress_snapshots where student_id=$1 and competency_id=$2`, [A.s2, ids.cMain]);
    expect(s).toMatchObject({ evidence_count: 2, confidence: "medium" });
  });
});

describe("human-in-the-loop interventions", () => {
  it("system drafts wait for approval; approving moves the gap in_intervention", async () => {
    const out = (await ai.interventions.create(t1, { section_id: A.secA, from_gap_id: ids.gapS1 })) as Any;
    expect(out.drafts.length).toBeGreaterThanOrEqual(1);
    for (const d of out.drafts) expect(d).toMatchObject({ status: "recommended", recommended_by_system: true, approved_by_user_id: null });
    expect(d0(out).intervention_type).toBe("targeted_worksheet");
    ids.draft = d0(out).id; ids.draft2 = out.drafts[1]?.id;
    expect(Number(d0(out).baseline_mastery_pct)).toBeCloseTo(30, 0);
    // a draft cannot become "in progress" or "completed" without a person
    expect(await denied(db.query(`update public.academic_interventions set status='in_progress' where id=$1`, [ids.draft]))).toBe("23514");
    expect(await failCode(ai.interventions.complete(t1, ids.draft, {}))).toBe("P0409");
    const ok = (await ai.interventions.approve(t1, ids.draft)) as Any;
    expect(ok).toMatchObject({ status: "approved", approved_by_user_id: U.teacher1 });
    expect((await one<{ status: string }>(`select status from public.learning_gap_detections where id=$1`, [ids.gapS1])).status).toBe("in_intervention");
    expect(await failCode(ai.interventions.approve(t1, ids.draft))).toBe("P0409");
    if (ids.draft2) expect(((await ai.interventions.dismiss(t1, ids.draft2)) as Any).status).toBe("dismissed");
  });
  it("another teacher or a parent cannot approve or even see it", async () => {
    const out = (await ai.interventions.create(t1, { section_id: A.secA, from_gap_id: ids.gapSection })) as Any;
    expect(await failCode(ai.interventions.approve(t2, out.drafts[0].id))).toBe("42501");
    expect(await failCode(ai.interventions.approve(parent, out.drafts[0].id))).toBe("42501");
    expect((await ai.interventions.list(t2)).items).toEqual([]);
    expect(await failCode(ai.interventions.list(parent))).toBe("42501");
    expect(await q(`select 1 from public.academic_interventions`).then((r) => r.length)).toBeGreaterThan(0);
    expect((await asUser(U.parent, () => db.query(`select 1 from public.academic_interventions`))).rows).toEqual([]);
    expect((await asUser(U.teacher2, () => db.query(`select 1 from public.academic_interventions`))).rows).toEqual([]);
    expect((await asUser(U.teacher1, () => db.query(`select 1 from public.academic_interventions`))).rows.length).toBeGreaterThan(0);
  });
  it("a teacher-authored plan is approved at once, and every student must be enrolled in the section", async () => {
    const plan = { academic_session_id: A.session, section_id: A.secA, competency_id: ids.cMain, gap_detection_id: ids.gapSection, student_ids: [A.s2, A.s3], intervention_type: "small_group", title: "Fractions group", action_plan: "Twice a week" };
    expect(((await ai.interventions.create(t1, plan)) as Any)).toMatchObject({ status: "approved", recommended_by_system: false, approved_by_user_id: U.teacher1 });
    expect(await failCode(ai.interventions.create(t1, { ...plan, student_ids: [A.s2, A.s4] }))).toBe("P0415");
    await expect(ai.interventions.create(t1, { ...plan, student_ids: [] })).rejects.toBeInstanceOf(ZodError);
  });
  it("completion measures the lift from post-approval evidence and resolves the gap", async () => {
    for (const [type, pct] of [["quiz", 95], ["homework", 92]] as const) await ai.recordEvidence(t1, { academic_session_id: A.session, section_id: A.secA, student_id: A.s1, competency_id: ids.cMain, evidence_type: type, score_pct: pct });
    const done = (await ai.interventions.complete(t1, ids.draft, { outcome_summary: "Back on track" })) as Any;
    expect(done).toMatchObject({ outcome: "improved", gap_resolved: true });
    expect(done.delta).toBeGreaterThanOrEqual(10);
    expect(done.intervention).toMatchObject({ status: "completed", outcome_summary: "Back on track" });
    expect(Number(done.intervention.post_mastery_pct) - Number(done.intervention.baseline_mastery_pct)).toBeGreaterThan(50);
    expect((await one<{ status: string }>(`select status from public.learning_gap_detections where id=$1`, [ids.gapS1])).status).toBe("resolved");
    expect(await failCode(ai.interventions.complete(t1, ids.draft, {}))).toBe("P0409");
    const a = await ai.analytics(principal);
    expect(a.gaps.resolved).toBeGreaterThanOrEqual(1);
    expect(a.intervention_lift.completed_measured).toBe(1);
    expect(a.intervention_lift.improved).toBe(1);
  });
});

describe("what families can and cannot see", () => {
  it("shows nothing until a teacher publishes, then only soft, published material", async () => {
    const before = (await ai.studentCompetencies(parent, A.s1)) as Any;
    expect(before).toMatchObject({ audience: "family", competencies: [], observations: [], recent_evidence: [] });
    expect((await asUser(U.parent, () => db.query(`select 1 from public.competency_progress_snapshots`))).rows).toEqual([]);

    expect(await failCode(ai.publish(t2, { kind: "snapshots", academic_session_id: A.session, section_id: A.secA, student_id: A.s1 }))).toBe("42501");
    expect(await failCode(ai.publish(parent, { kind: "snapshots", academic_session_id: A.session, section_id: A.secA }))).toBe("42501");
    expect(((await ai.publish(t1, { kind: "snapshots", academic_session_id: A.session, section_id: A.secA, student_id: A.s1 })) as Any).updated).toBe(2);

    const after = (await ai.studentCompetencies(parent, A.s1)) as Any;
    expect(after.competencies).toHaveLength(2);
    for (const c of after.competencies) {
      expect(Object.keys(c).sort()).toEqual(["code", "competency_id", "domain", "label", "mastery_pct", "title", "title_hi", "updated_at"]);
      expect(["Building foundations", "Developing", "Secure", "Exemplary"]).toContain(c.label);
    }
    expect(JSON.stringify(after)).not.toMatch(/needs_support|explanation|confidence|gap|priority/);
    const staff = (await ai.studentCompetencies(t1, A.s1)) as Any;
    expect(staff.audience).toBe("staff");
    expect(staff.competencies.find((c: Any) => c.code === "NUM.FR").explanation.items.length).toBeGreaterThan(1);
  });
  it("row-level security matches: published snapshots only, own child only", async () => {
    expect((await asUser(U.parent, () => db.query(`select student_id from public.competency_progress_snapshots`))).rows.map((r: Any) => r.student_id)).toEqual([A.s1, A.s1]);
    expect((await asUser(U.student, () => db.query(`select 1 from public.competency_progress_snapshots`))).rows).toHaveLength(2);
    expect((await asUser(U.parent2, () => db.query(`select 1 from public.competency_progress_snapshots`))).rows).toEqual([]);
    expect(await failCode(ai.studentCompetencies(parent2, A.s1))).toBe("42501");
    expect(await failCode(ai.studentCompetencies(parent, A.s2))).toBe("42501");
    expect(await failCode(ai.studentCompetencies(ctx(TA, U.student, "student"), A.s2))).toBe("42501");
    expect(((await ai.studentCompetencies(student, A.s1)) as Any).competencies).toHaveLength(2);
    expect(await failCode(ai.studentCompetencies(t2, A.s1))).toBe("42501");
    for (const t of ["student_competency_evidence", "learning_gap_detections", "academic_interventions", "ai_grading_jobs", "ai_grading_suggestions", "teacher_approval_records", "assessment_competency_mappings"]) {
      for (const u of [U.parent, U.student, U.parent2]) expect((await asUser(u, () => db.query(`select 1 from public.${t}`))).rows, `${t} as ${u}`).toEqual([]);
    }
    expect(await denied(asUser(U.parent, () => db.query(`select explanation_json from public.competency_progress_snapshots`)))).toBe("42501");
    expect(await denied(asUser(U.parent, () => db.query(`select public.acad_class_gaps($1,$2,'parent',$3,null)`, [TA, U.parent, A.secA])))).toBe("42501");
    expect(await denied(asUser(U.teacher1, () => db.query(`select public.acad_publish($1,$2,'teacher','{}'::jsonb)`, [TA, U.teacher1])))).toBe("42501");
  });
  it("holistic observations are private until published, and only a section teacher can write them", async () => {
    const o = { academic_session_id: A.session, section_id: A.secA, student_id: A.s1, domain: "social_emotional", descriptor_level: "Proficient", observation_text: "Helps classmates during group work" };
    const row = (await ai.recordObservation(t1, o)) as Any;
    expect(row).toMatchObject({ voice: "teacher", is_published_to_parent: false, recorded_by: U.teacher1 });
    expect(((await ai.studentCompetencies(parent, A.s1)) as Any).observations).toEqual([]);
    expect((await asUser(U.parent, () => db.query(`select 1 from public.holistic_observations`))).rows).toEqual([]);
    await ai.publish(t1, { kind: "observations", academic_session_id: A.session, section_id: A.secA, student_id: A.s1, observation_id: row.id });
    expect(((await ai.studentCompetencies(parent, A.s1)) as Any).observations).toHaveLength(1);
    expect((await asUser(U.student, () => db.query(`select 1 from public.holistic_observations`))).rows).toHaveLength(1);
    expect((await asUser(U.parent2, () => db.query(`select 1 from public.holistic_observations`))).rows).toEqual([]);
    expect(await failCode(ai.recordObservation(t2, o))).toBe("42501");
    expect(await failCode(ai.recordObservation(t1, { ...o, student_id: A.s4 }))).toBe("P0415");
    expect(await failCode(ai.recordObservation(parent, o))).toBe("42501");
    await expect(ai.recordObservation(t1, { ...o, observation_text: "   " })).rejects.toBeInstanceOf(ZodError);
  });
});

describe("teacher-approved AI grading scaffold", () => {
  const job = (extra: object = {}) => ({ academic_session_id: A.session, section_id: A.secA, student_id: A.s1, exam_schedule_id: A.examSchedule, submission_storage_key: "tenant-a/answers/s1-maths.pdf", rubric_json: { q1: "method", q2: "answer" }, provider_name: "stub", ...extra });
  const marksBefore = async () => ({ marks: (await one<{ n: number }>(`select count(*)::int n from public.exam_marks`)).n, hw: (await one<{ n: number }>(`select count(*)::int n from public.homework_submissions`)).n });

  it("accepts internal object keys only", async () => {
    for (const bad of ["https://evil.example/x.pdf", "../x.pdf", "/etc/passwd", "a/../b", "data:text/plain,hi"]) await expect(ai.grading.create(t1, job({ submission_storage_key: bad })), bad).rejects.toBeInstanceOf(ZodError);
    expect(await denied(db.query(`insert into public.ai_grading_jobs (tenant_id, academic_session_id, exam_schedule_id, section_id, student_id, submission_storage_key, rubric_json, created_by) values ($1,$2,$3,$4,$5,'https://x.example/a',$6,$7)`, [TA, A.session, A.examSchedule, A.secA, A.s1, "{}", U.teacher1]))).toBe("22023");
    expect(await denied(db.query(`insert into public.ai_grading_jobs (tenant_id, academic_session_id, section_id, student_id, submission_storage_key, rubric_json, created_by) values ($1,$2,$3,$4,'a/b.pdf',$5,$6)`, [TA, A.session, A.secA, A.s1, "{}", U.teacher1]))).toBe("23514");
    await expect(ai.grading.create(t1, { ...job(), homework_assignment_id: A.examSchedule })).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(ai.grading.create(t2, job()))).toBe("42501");
    expect(await failCode(ai.grading.create(t1, job({ student_id: A.s4 })))).toBe("P0415");
  });
  it("drafts are suggestions only, and approval records the decision without touching marks", async () => {
    const before = await marksBefore();
    const created = (await ai.grading.create(t1, job())) as Any;
    expect(created).toMatchObject({ status: "queued", submission_storage_key: "tenant-a/answers/s1-maths.pdf" });
    await expect(ai.grading.attachSuggestions(t1, created.id, [{ question_ref: "q1", suggested_marks: 6, max_marks: 5 }])).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(ai.grading.approve(t1, created.id, { decision: "approve" }))).toBe("P0409");
    const attached = (await ai.grading.attachSuggestions(t1, created.id, [
      { question_ref: "q1", suggested_marks: 4, max_marks: 5, confidence: 0.9, suggested_feedback: "Good method" },
      { question_ref: "q2", suggested_marks: 3, max_marks: 5, confidence: 0.4 },
    ])) as Any;
    expect(attached).toMatchObject({ status: "suggestions_ready", suggestions: 2 });
    const view = (await ai.grading.get(t1, created.id)) as Any;
    expect(view.suggestions.map((s: Any) => [s.question_ref, s.is_uncertain, s.final_marks])).toEqual([["q1", false, null], ["q2", true, null]]);
    expect(view.approval).toBeNull();

    expect(await failCode(ai.grading.approve(t2, created.id, { decision: "approve" }))).toBe("42501");
    expect(await failCode(ai.grading.approve(principal, created.id, { decision: "approve" }))).toBe("42501");
    expect(await failCode(ai.grading.approve(parent, created.id, { decision: "approve" }))).toBe("42501");
    expect(await failCode(ai.grading.approve(t1, created.id, { decision: "approve", edits: [{ question_ref: "q1", final_marks: 9 }] }))).toBe("22023");
    expect(await failCode(ai.grading.approve(t1, created.id, { decision: "approve", edits: [{ question_ref: "zz", final_marks: 1 }] }))).toBe("P0404");
    expect((await one<{ status: string }>(`select status from public.ai_grading_jobs where id=$1`, [created.id])).status).toBe("suggestions_ready");

    const approved = (await ai.grading.approve(t1, created.id, { decision: "approve", edits: [{ question_ref: "q2", final_marks: 4, final_feedback: "Partial credit for working" }], review_note: "Checked by hand" })) as Any;
    expect(approved).toMatchObject({ decision: "approved_with_edits", total_suggested_marks: 7, total_final_marks: 8, review_note: "Checked by hand" });
    expect((await one<{ status: string }>(`select status from public.ai_grading_jobs where id=$1`, [created.id])).status).toBe("approved");
    expect(await q(`select question_ref, final_marks from public.ai_grading_suggestions where grading_job_id=$1 order by question_ref`, [created.id])).toEqual([{ question_ref: "q1", final_marks: "4.00" }, { question_ref: "q2", final_marks: "4.00" }]);
    expect(await marksBefore()).toEqual(before);
    expect(await failCode(ai.grading.approve(t1, created.id, { decision: "approve" }))).toBe("P0409");
    expect(await failCode(ai.grading.attachSuggestions(t1, created.id, [{ question_ref: "q1", suggested_marks: 1, max_marks: 5 }]))).toBe("P0409");
    expect((await q(`select action from public.dpdp_audit_logs where tenant_id=$1 and action like 'academic.grading_%' order by created_at`, [TA])).map((r: Any) => r.action)).toEqual(expect.arrayContaining(["academic.grading_job_created", "academic.grading_suggestions_attached", "academic.grading_approved_with_edits"]));
  });
  it("a teacher can reject a draft; the grading records are staff-only", async () => {
    const created = (await ai.grading.create(t1, job({ student_id: A.s2 }))) as Any;
    await ai.grading.attachSuggestions(t1, created.id, [{ question_ref: "q1", suggested_marks: 5, max_marks: 5 }]);
    const rejected = (await ai.grading.approve(t1, created.id, { decision: "reject", review_note: "Handwriting unreadable" })) as Any;
    expect(rejected).toMatchObject({ decision: "rejected", total_final_marks: null });
    expect((await one<{ status: string }>(`select status from public.ai_grading_jobs where id=$1`, [created.id])).status).toBe("rejected");
    expect((await ai.grading.list(t1)).items.length).toBe(2);
    expect((await ai.grading.list(t2)).items).toEqual([]);
    expect(await failCode(ai.grading.get(t2, created.id))).toBe("42501");
    expect(await failCode(ai.grading.list(student))).toBe("42501");
    expect((await asUser(U.teacher2, () => db.query(`select 1 from public.ai_grading_suggestions`))).rows).toEqual([]);
    expect((await asUser(U.teacher1, () => db.query(`select 1 from public.teacher_approval_records`))).rows).toHaveLength(2);
  });
});

describe("analytics are scoped to what the caller may see", () => {
  it("principal sees the school, a teacher only their sections", async () => {
    const all = await ai.analytics(principal);
    expect(all.heatmap).toEqual([expect.objectContaining({ section: "Class 1 A", subject: "Maths" })]);
    expect(Object.values(all.mastery_distribution).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(4);
    expect((await ai.analytics(t2)).heatmap).toEqual([]);
    expect(await failCode(ai.analytics(t2, { section_id: A.secA }))).toBe("42501");
    expect((await ai.analytics(t1, { section_id: A.secA })).heatmap).toHaveLength(1);
    expect(await failCode(ai.analytics(parent))).toBe("42501");
  });
});

describe("tenant isolation", () => {
  it("another school sees none of these rows, and cannot reach them through the services", async () => {
    await ai.curriculum.upsert(principalB, { kind: "framework", data: { name: "B board", board_code: "ICSE", version_label: "1" } });
    for (const t of TABLES) {
      expect((await one<{ n: number }>(`select count(*)::int n from public.${t} where tenant_id=$1`, [TA])).n, `${t} populated in A`).toBeGreaterThan(0);
      const seen = (await asUser(U.principalB, () => db.query(`select tenant_id from public.${t}`))).rows as Array<{ tenant_id: string }>;
      expect(seen.every((r) => r.tenant_id === TB), t).toBe(true);
    }
    expect((await ai.curriculum.list(principalB, "framework")).items).toHaveLength(1);
    expect(await failCode(ai.classGaps(principalB, A.secA))).toBe("42501");
    expect(await failCode(ai.studentCompetencies(principalB, A.s1))).toBe("P0404");
    expect(await failCode(ai.interventions.approve(principalB, ids.draft))).toBe("P0404");
    expect(await failCode(ai.grading.get(principalB, ids.draft))).toBe("P0404");
  });
  it("composite foreign keys refuse a competency or student from another school", async () => {
    const bFw = (await one<{ id: string }>(`select id from public.curriculum_frameworks where tenant_id=$1`, [TB])).id;
    expect(await denied(db.query(`insert into public.competencies (tenant_id, framework_id, class_id, subject_id, code, title, descriptor_levels_json) values ($1,$2,$3,$4,'X','x','["a","b"]')`, [TA, bFw, A.class1, A.subject]))).toBe("23503");
    expect(await denied(db.query(`insert into public.student_competency_evidence (tenant_id, academic_session_id, student_id, section_id, competency_id, evidence_type, score_pct) values ($1,$2,$3,$4,$5,'quiz',50)`, [TB, A.session, A.s1, A.secA, ids.cMain]))).toBe("23503");
  });
});

const d0 = (o: Any) => o.drafts[0];
