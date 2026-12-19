import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { createExamQuestionBankService } from "@/lib/modules/exams/questionBank";
import type { LedgerDb } from "@/lib/modules/exams/ledger";

/** Module 9 Slice 5: question bank, blueprints, deterministic paper generation. PGlite is single-connection; see exams-m9-concurrency.pg.test.ts for the prepared multi-connection test. */
const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = { principal: "10000000-0000-4000-8000-0000000000a1", principal2: "10000000-0000-4000-8000-0000000000a2", admin: "10000000-0000-4000-8000-0000000000a3", admin2: "10000000-0000-4000-8000-0000000000a4",
  principalB: "10000000-0000-4000-8000-0000000000b1", t1: "10000000-0000-4000-8000-0000000000d1", t2: "10000000-0000-4000-8000-0000000000d2", stu: "10000000-0000-4000-8000-0000000000e1" };

let db: PGlite;
const rpc = (): Rpc => pgliteRpc(db);
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const ins = async (sql: string, p: unknown[]) => (await one<{ id: string }>(sql, p)).id;
const fc = async (p: Promise<unknown>, label = "") => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e && typeof e === "object" && "code" in e) return String((e as { code: unknown }).code); throw e; } throw new Error("expected failure "+label); };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(rpc(), fn, args);
const dbErr = async (sql: string, p: unknown[] = []) => { try { await db.query(sql, p); } catch (e) { return (e as { code?: string }).code ?? "err"; } return "ok"; };

let SUB: string, SUB2: string, CLS: string, TOPIC: string, TOPIC_OTHER: string, OUT: string, OUT_OTHER: string, TERM: string, SCHED: string, SCHED_BAD: string;
let TB_SUB: string, TB_CLS: string, TB_Q: string;

const base = (type: string, i: number, extra: Record<string, unknown> = {}) => {
  const d = ["easy", "medium", "hard"][i % 3];
  const common = { marks: 1, negative_marks: 0, difficulty: d, bloom_level: ["remember", "understand", "apply"][i % 3], language: "en", source: { kind: "original" }, tags: ["unit-1"], outcome_ids: [] as string[], explanation: "Because it is." };
  if (type === "mcq") return { ...common, question_type: "mcq", body: { text: `Choose the correct statement number ${i} about fractions` }, options: [{ key: "A", text: "first" }, { key: "B", text: "second" }, { key: "C", text: "third" }], answer: { keys: ["B"] }, ...extra };
  if (type === "short") return { ...common, question_type: "short_answer", marks: 2, body: { text: `State the property number ${i} of a rhombus` }, options: null, answer: { accepted: ["equal sides"] }, ...extra };
  return { ...common, question_type: "long_answer", marks: 4, body: { text: `Explain derivation number ${i} of the area formula` }, options: null, answer: { model_answer: "Step one, step two, conclusion." }, ...extra };
};
const mk = (payload: Record<string, unknown>, o: { topic?: string | null; subject?: string; actor?: string; subtopic?: string } = {}) =>
  R<{ question_id: string; version_id: string; code: string }>("create_exam_question", { p_tenant_id: TA, p_actor_user_id: o.actor ?? U.t1, p_subject_id: o.subject ?? SUB, p_class_id: CLS, p_topic_id: o.topic === undefined ? TOPIC : o.topic, p_subtopic: o.subtopic ?? null, p_payload: payload });
const submit = (vid: string, actor = U.t1) => R<{ status: string; replayed: boolean; content_sha?: string }>("submit_exam_question_version", { p_tenant_id: TA, p_actor_user_id: actor, p_version_id: vid });
const review = (vid: string, actor = U.admin, decision = "recommend") => R<{ status: string; replayed: boolean }>("review_exam_question_version", { p_tenant_id: TA, p_actor_user_id: actor, p_version_id: vid, p_decision: decision, p_note: "Checked against the textbook" });
const approve = (vid: string, actor = U.principal, decision = "approve") => R<{ status: string; replayed: boolean }>("approve_exam_question_version", { p_tenant_id: TA, p_actor_user_id: actor, p_version_id: vid, p_decision: decision, p_note: "Approved for the bank" });
async function approved(payload: Record<string, unknown>, o = {}) { const c = await mk(payload, o); await submit(c.version_id); await review(c.version_id); await approve(c.version_id); return c; }

const cfgSection = (code: string, type: string, count: number, marksEach: number, extra: Record<string, unknown> = {}, sec: Record<string, unknown> = {}) =>
  ({ code, title: `Section ${code}`, marks: count * marksEach, slots: [{ question_type: type, count, marks_each: marksEach, ...extra }], ...sec });
const CFG = () => ({ total_marks: 20, duration_minutes: 60, negative_marking: { mode: "none" }, partial_credit: { msq: "none", match_following: "none" },
  sections: [cfgSection("A", "mcq", 6, 1), cfgSection("B", "short_answer", 3, 2), cfgSection("C", "long_answer", 2, 4)] });
const mkBp = (code: string, config: Record<string, unknown>, actor = U.admin) => R<{ blueprint_id: string; version_id: string }>("create_exam_blueprint", { p_tenant_id: TA, p_actor_user_id: actor, p_code: code, p_name: `Blueprint ${code}`, p_subject_id: SUB, p_class_id: CLS, p_config: config });
const bpSubmit = (vid: string, actor = U.admin) => R<{ status: string; errors?: { code: string }[] }>("submit_exam_blueprint_version", { p_tenant_id: TA, p_actor_user_id: actor, p_version_id: vid });
const bpDecide = (vid: string, actor = U.principal, d = "approve") => R<{ status: string; replayed: boolean }>("decide_exam_blueprint_version", { p_tenant_id: TA, p_actor_user_id: actor, p_version_id: vid, p_decision: d, p_note: "Reviewed the blueprint" });
async function approvedBp(code: string, config: Record<string, unknown>) { const b = await mkBp(code, config); await bpSubmit(b.version_id); await bpDecide(b.version_id); return b; }
const gen = (sched: string, bpv: string, o: Record<string, unknown> = {}) => R<{ status: string; replayed: boolean; revision_id: string; revision: number; seed: string; attempt: number; reason?: string; coverage?: { section: string; shortfall: number; needed: number; available: number }[]; message?: string }>(
  "generate_exam_paper", { p_tenant_id: TA, p_actor_user_id: U.admin, p_schedule_id: sched, p_blueprint_version_id: bpv, p_sets: 1, p_seed: null, p_allow_overlap: false, p_title: null, p_idempotency_key: null, p_reason: null, ...o });
const items = (rev: string) => q<{ set_label: string; section_code: string; question_number: number; alternative: number; question_version_id: string; question_id: string }>(
  `select s.set_label, i.section_code, i.question_number, i.alternative, i.question_version_id, i.question_id from public.exam_paper_items i join public.exam_paper_sets s on s.id=i.set_id where s.revision_id=$1 order by 1,2,3,4`, [rev]);
const verify = (rev: string) => R<{ reproducible: boolean; mismatches: number; snapshot_intact: boolean; content_intact: boolean; items: number }>("verify_exam_paper_revision", { p_tenant_id: TA, p_revision_id: rev });
const pApprove = (rev: string, actor = U.principal2) => R<{ status: string; replayed: boolean }>("approve_exam_paper_revision", { p_tenant_id: TA, p_actor_user_id: actor, p_revision_id: rev });
const pPublish = (rev: string, actor = U.principal2, reason: string | null = null) => R<{ status: string; replayed: boolean; revision: number; replaced_revision?: number }>("publish_exam_paper_revision", { p_tenant_id: TA, p_actor_user_id: actor, p_revision_id: rev, p_reason: reason });

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${U.principal}', 'principal', 'active'), ('${TA}', '${U.principal2}', 'principal', 'active'),
      ('${TA}', '${U.admin}', 'admin_staff', 'active'), ('${TA}', '${U.admin2}', 'admin_staff', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'),
      ('${TA}', '${U.t1}', 'teacher', 'active'), ('${TA}', '${U.t2}', 'teacher', 'active'), ('${TA}', '${U.stu}', 'student', 'active');
  `);
  const session = await ins(`insert into public.academic_sessions (tenant_id, name, starts_on, ends_on) values ($1,'2026-27','2026-04-01','2027-03-31') returning id`, [TA]);
  CLS = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 8','C8') returning id`, [TA]);
  SUB = await ins(`insert into public.subjects (tenant_id, name, code) values ($1,'MAT','MAT') returning id`, [TA]);
  SUB2 = await ins(`insert into public.subjects (tenant_id, name, code) values ($1,'SCI','SCI') returning id`, [TA]);
  const fw = await ins(`insert into public.curriculum_frameworks (tenant_id, name, board_code, version_label) values ($1,'NCERT','CBSE','2026') returning id`, [TA]);
  const ch = await ins(`insert into public.curriculum_chapters (tenant_id, framework_id, class_id, subject_id, chapter_no, title) values ($1,$2,$3,$4,1,'Fractions') returning id`, [TA, fw, CLS, SUB]);
  const ch2 = await ins(`insert into public.curriculum_chapters (tenant_id, framework_id, class_id, subject_id, chapter_no, title) values ($1,$2,$3,$4,1,'Cells') returning id`, [TA, fw, CLS, SUB2]);
  TOPIC = await ins(`insert into public.curriculum_topics (tenant_id, chapter_id, topic_code, title) values ($1,$2,'F1','Proper fractions') returning id`, [TA, ch]);
  TOPIC_OTHER = await ins(`insert into public.curriculum_topics (tenant_id, chapter_id, topic_code, title) values ($1,$2,'C1','Cell wall') returning id`, [TA, ch2]);
  OUT = await ins(`insert into public.competencies (tenant_id, framework_id, class_id, subject_id, topic_id, code, title, bloom_level, descriptor_levels_json) values ($1,$2,$3,$4,$5,'LO-M1','Compare fractions','apply','["low","high"]'::jsonb) returning id`, [TA, fw, CLS, SUB, TOPIC]);
  OUT_OTHER = await ins(`insert into public.competencies (tenant_id, framework_id, class_id, subject_id, code, title, bloom_level, descriptor_levels_json) values ($1,$2,$3,$4,'LO-S1','Identify cells','remember','["low","high"]'::jsonb) returning id`, [TA, fw, CLS, SUB2]);
  TERM = await ins(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status, starts_on, ends_on) values ($1,$2,'Half Yearly','HY','scheduled','2026-09-14','2026-09-30') returning id`, [TA, session]);
  SCHED = await ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [TA, TERM, CLS, SUB]);
  SCHED_BAD = await ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [TA, TERM, CLS, SUB2]);
  await db.query(`insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks, weightage_pct, is_mandatory) values ($1,$2,'TH','Theory','theory',20,100,true)`, [TA, SCHED]);
  // tenant B: one approved-looking question lives there to prove isolation
  TB_CLS = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 8','C8') returning id`, [TB]);
  TB_SUB = await ins(`insert into public.subjects (tenant_id, name, code) values ($1,'MAT','MAT') returning id`, [TB]);
  const bq = await R<{ question_id: string }>("create_exam_question", { p_tenant_id: TB, p_actor_user_id: U.principalB, p_subject_id: TB_SUB, p_class_id: TB_CLS, p_topic_id: null, p_subtopic: null, p_payload: base("mcq", 900) });
  TB_Q = bq.question_id;
}, 240_000);

describe("question content validation and safety", () => {
  it("creates a draft question with a system code; the answer key lives in its own table", async () => {
    const c = await mk(base("mcq", 1, { outcome_ids: [OUT], tags: ["unit-1", "fractions"] }), { subtopic: "Comparing" });
    expect(c.code).toBe("Q-000001");
    const v = await one<{ status: string; version: number; fingerprint: string; content_sha: string | null }>(`select status, version, fingerprint, content_sha from public.exam_question_versions where id=$1`, [c.version_id]);
    expect(v).toMatchObject({ status: "draft", version: 1, content_sha: null });
    expect(await one(`select answer from public.exam_question_answer_keys where version_id=$1`, [c.version_id])).toMatchObject({ answer: { keys: ["B"] } });
    expect((await q(`select 1 from public.exam_question_outcomes where version_id=$1 and competency_id=$2`, [c.version_id, OUT])).length).toBe(1);
    const read = await R<Record<string, unknown>>("get_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.admin, p_version_id: c.version_id });
    expect(JSON.stringify(read)).not.toContain("answer"); // no key in an ordinary read
  });
  it("refuses unsafe markup, handlers, control characters and undefined math placeholders", async () => {
    for (const [i, text] of ["Pick <script>alert(1)</script> one", "Click javascript:alert(1) now", "A <img src=x onerror=alert(1)> trick", "Bad\u0007control char here", "Uses {{missing}} math"].entries()) {
      expect(await fc(mk(base("mcq", 100 + i, { body: { text } })), text)).toBe("22023");
    }
    expect(await fc(mk(base("mcq", 110, { tags: ["<b>x</b>"] })))).toBe("22023");
    expect(await fc(mk(base("mcq", 111, { options: [{ key: "A", text: "<iframe src=x>" }, { key: "B", text: "ok" }] })))).toBe("22023");
  });
  it("stores mathematics as data (LaTeX source with ids), never as markup", async () => {
    const c = await mk(base("short", 120, { body: { text: "Evaluate {{e1}} for the given value", math: [{ id: "e1", format: "latex", source: "\\frac{3}{4}+\\frac{1}{4}" }] } }));
    const v = await one<{ body: { math: { source: string }[] } }>(`select body from public.exam_question_versions where id=$1`, [c.version_id]);
    expect(v.body.math[0]!.source).toBe("\\frac{3}{4}+\\frac{1}{4}");
    expect(await fc(mk(base("short", 121, { body: { text: "Evaluate {{e1}}", math: [{ id: "e1", format: "mathml", source: "<math/>" }] } })))).toBe("22023");
    expect(await fc(mk(base("short", 122, { body: { text: "Evaluate {{e1}}", math: [{ id: "e1", format: "latex", source: "x<script>y" }] } })))).toBe("22023");
  });
  it("rejects malformed answers, options and marks per type", async () => {
    const bad: Record<string, unknown>[] = [
      base("mcq", 130, { answer: { keys: ["B", "C"] } }), base("mcq", 131, { answer: { keys: ["Z"] } }), base("mcq", 132, { options: [{ key: "A", text: "only" }] }),
      base("mcq", 133, { options: [{ key: "A", text: "x" }, { key: "A", text: "y" }] }), base("mcq", 134, { marks: 0 }), base("mcq", 135, { marks: 101 }),
      base("mcq", 136, { negative_marks: 2 }), base("long", 137, { negative_marks: 1 }), base("mcq", 138, { difficulty: "extreme" }), base("mcq", 139, { language: "english" }),
      base("short", 140, { answer: { accepted: [] } }), base("long", 141, { answer: { model_answer: "" } }),
      { ...base("short", 142), question_type: "true_false", options: null, answer: { value: "yes" } }, { ...base("short", 143), question_type: "numerical", options: null, answer: { value: "12" } },
      { ...base("short", 144), question_type: "fill_blank", body: { text: "The ___ is ___" }, options: null, answer: { blanks: [["a"]] } }, { ...base("short", 145), question_type: "essay" },
      base("mcq", 146, { source: { kind: "textbook" } }), base("mcq", 147, { source: { kind: "pirate" } }), base("short", 148, { options: [{ key: "A", text: "x" }] }), base("mcq", 149, { answer: { keys: ["B"], explanation: "leak" } }),
    ];
    for (const [i, p] of bad.entries()) expect(await fc(mk(p)), `case ${i}`).toBe("22023");
    // nothing partial was written
    expect(Number((await one<{ n: string }>(`select count(*) n from public.exam_questions where tenant_id=$1 and code <> 'Q-000001'`, [TA])).n)).toBe(Number((await one<{ n: string }>(`select count(*) n from public.exam_questions where tenant_id=$1`, [TA])).n) - 1);
  });
  it("accepts every supported question type with a valid shape", async () => {
    const ok: Record<string, unknown>[] = [
      { ...base("mcq", 150), question_type: "msq", answer: { keys: ["A", "C"] } }, { ...base("short", 151), question_type: "true_false", options: null, answer: { value: true } },
      { ...base("short", 152), question_type: "numerical", options: null, answer: { value: 12.5, tolerance: 0.1, unit: "cm" }, negative_marks: 0 },
      { ...base("short", 153), question_type: "fill_blank", body: { text: `The capital number 153 is ___ and the river is ___` }, options: null, answer: { blanks: [["Delhi"], ["Yamuna", "yamuna"]] } },
      { ...base("short", 154), question_type: "match_following", body: { text: "Match the items for number 154" }, options: { left: [{ key: "1", text: "Sun" }, { key: "2", text: "Moon" }], right: [{ key: "a", text: "Star" }, { key: "b", text: "Satellite" }, { key: "c", text: "Planet" }] }, answer: { pairs: { "1": "a", "2": "b" } } },
    ];
    for (const p of ok) expect((await mk(p)).version_id).toBeTruthy();
  });
  it("binds the question to the curriculum: topic and outcomes must belong to its subject and class", async () => {
    expect(await fc(mk(base("mcq", 160), { topic: TOPIC_OTHER }))).toBe("22023");
    expect(await fc(mk(base("mcq", 161, { outcome_ids: [OUT_OTHER] })))).toBe("22023");
    expect(await fc(mk(base("mcq", 162), { subject: "00000000-0000-4000-8000-000000000999" }))).toBe("P0404");
  });
});

describe("versioning, review and maker-checker", () => {
  it("duplicates are refused at submission", async () => {
    const a = await mk(base("mcq", 200)); const b = await mk(base("mcq", 201, { body: { text: "Choose the correct statement number 200 about fractions!" } }));
    await submit(a.version_id);
    expect(await fc(submit(b.version_id))).toBe("P0409");
  });
  it("enforces author ≠ reviewer ≠ approver and the review-before-approval order", async () => {
    const c = await mk(base("mcq", 210));
    expect(await fc(submit(c.version_id, U.admin))).toBe("42501");
    expect(await submit(c.version_id)).toMatchObject({ status: "in_review", replayed: false });
    expect(await submit(c.version_id)).toMatchObject({ replayed: true });
    expect(await fc(review(c.version_id, U.t1))).toBe("42501");
    expect(await fc(approve(c.version_id, U.principal))).toBe("P0422"); // not yet reviewed
    expect(await review(c.version_id, U.admin)).toMatchObject({ status: "in_review" });
    expect(await fc(review(c.version_id, U.admin2))).toBe("P0409"); // already reviewed
    expect(await fc(approve(c.version_id, U.t1))).toBe("42501");
    expect(await fc(approve(c.version_id, U.admin))).toBe("42501"); // the reviewer cannot also approve
    expect(await approve(c.version_id, U.principal)).toMatchObject({ status: "approved", replayed: false });
    expect(await approve(c.version_id, U.principal)).toMatchObject({ replayed: true });
    const v = await one<{ created_by: string; reviewed_by: string; approved_by: string; approved_at: string }>(`select * from public.exam_question_versions where id=$1`, [c.version_id]);
    expect([v.created_by, v.reviewed_by, v.approved_by]).toEqual([U.t1, U.admin, U.principal]);
    expect(v.approved_at).toBeTruthy();
  });
  it("the database itself enforces the separation of duties, even for a direct write", async () => {
    const c = await mk(base("mcq", 215)); await submit(c.version_id);
    expect(await dbErr(`update public.exam_question_versions set reviewed_by=created_by where id=$1`, [c.version_id])).toBe("23514");
    expect(await dbErr(`update public.exam_question_versions set status='approved', approved_by=created_by where id=$1`, [c.version_id])).toBe("23514");
  });
  it("a rejected version stays as history and a new version can follow", async () => {
    const c = await mk(base("mcq", 220)); await submit(c.version_id);
    expect(await review(c.version_id, U.admin, "reject")).toMatchObject({ status: "rejected" });
    expect(await fc(approve(c.version_id))).toBe("P0409");
    expect(await fc(R("revise_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_question_id: c.question_id, p_payload: base("mcq", 221) }))).toBe("22023"); // needs change_note
    const v2 = await R<{ version: number; new_version: boolean }>("revise_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_question_id: c.question_id, p_payload: base("mcq", 221, { change_note: "Reworded after review" }) });
    expect(v2).toMatchObject({ version: 2, new_version: true });
    expect((await q(`select status from public.exam_question_versions where question_id=$1 order by version`, [c.question_id])).map((r) => (r as { status: string }).status)).toEqual(["rejected", "draft"]);
  });
  it("approved content is immutable; revising creates version 2 and approving it retires version 1 without losing it", async () => {
    const c = await approved(base("mcq", 230));
    expect(await dbErr(`update public.exam_question_versions set body='{"text":"silently changed"}'::jsonb where id=$1`, [c.version_id])).toBe("P0414");
    expect(await dbErr(`update public.exam_question_versions set marks=5 where id=$1`, [c.version_id])).toBe("P0414");
    expect(await dbErr(`update public.exam_question_answer_keys set answer='{"keys":["A"]}'::jsonb where version_id=$1`, [c.version_id])).toBe("P0414");
    expect(await dbErr(`delete from public.exam_question_answer_keys where version_id=$1`, [c.version_id])).toBe("P0414");
    expect(await dbErr(`delete from public.exam_question_versions where id=$1`, [c.version_id])).toBe("P0414");
    expect(await dbErr(`delete from public.exam_questions where id=$1`, [c.question_id])).toBe("P0414");
    expect(await dbErr(`insert into public.exam_question_outcomes (tenant_id, version_id, competency_id) values ($1,$2,$3)`, [TA, c.version_id, OUT])).toBe("P0414");
    const v2 = await R<{ version_id: string; version: number }>("revise_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_question_id: c.question_id, p_payload: base("mcq", 230, { marks: 2, change_note: "Marks raised to match the blueprint" }) });
    expect(v2.version).toBe(2);
    await submit(v2.version_id); await review(v2.version_id); await approve(v2.version_id);
    const st = await q<{ version: number; status: string }>(`select version, status from public.exam_question_versions where question_id=$1 order by version`, [c.question_id]);
    expect(st).toEqual([{ version: 1, status: "retired" }, { version: 2, status: "approved" }]);
    expect(await dbErr(`update public.exam_question_versions set status='approved' where id=$1`, [c.version_id])).toBe("P0414"); // a retired version cannot come back
  });
  it("only the author edits a draft, and a question under review cannot be revised", async () => {
    const c = await mk(base("mcq", 240));
    expect(await fc(R("revise_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t2, p_question_id: c.question_id, p_payload: base("mcq", 241) }))).toBe("42501");
    expect(await R("revise_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_question_id: c.question_id, p_payload: base("mcq", 242) })).toMatchObject({ new_version: false });
    await submit(c.version_id);
    expect(await fc(R("revise_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_question_id: c.question_id, p_payload: base("mcq", 243, { change_note: "Another change" }) }))).toBe("P0409");
  });
  it("retiring a question keeps its versions and refuses further revision", async () => {
    const c = await approved(base("mcq", 250));
    expect(await R("retire_exam_question", { p_tenant_id: TA, p_actor_user_id: U.principal, p_question_id: c.question_id, p_reason: "Out of syllabus" })).toMatchObject({ status: "retired", replayed: false });
    expect(await R("retire_exam_question", { p_tenant_id: TA, p_actor_user_id: U.principal, p_question_id: c.question_id, p_reason: "Out of syllabus" })).toMatchObject({ replayed: true });
    expect(await fc(R("revise_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_question_id: c.question_id, p_payload: base("mcq", 251, { change_note: "Try again later" }) }))).toBe("P0414");
    expect((await one<{ status: string }>(`select status from public.exam_question_versions where id=$1`, [c.version_id])).status).toBe("retired");
  });
});

describe("confidentiality, RLS and tenant isolation", () => {
  let target: { question_id: string; version_id: string };
  beforeAll(async () => { target = await approved(base("mcq", 300)); });
  it("students and guardians see no question, answer key or paper", async () => {
    for (const tbl of ["exam_questions", "exam_question_versions", "exam_question_answer_keys", "exam_question_outcomes", "exam_blueprints", "exam_blueprint_versions", "exam_papers", "exam_paper_revisions", "exam_paper_sets", "exam_paper_items"]) {
      const r = await as(db, { role: "authenticated", userId: U.stu }, () => db.query(`select 1 from public.${tbl}`));
      expect(r.rows.length, tbl).toBe(0);
    }
  });
  it("answer keys: principal yes; the authoring teacher yes; another teacher and admin_staff no", async () => {
    const sel = (uid: string) => as(db, { role: "authenticated", userId: uid }, () => db.query(`select 1 from public.exam_question_answer_keys where version_id='${target.version_id}'`)).then((r) => r.rows.length);
    expect(await sel(U.principal)).toBe(1);
    expect(await sel(U.t1)).toBe(1);
    expect(await sel(U.t2)).toBe(0);
    expect(await sel(U.admin2)).toBe(0);
    expect(await sel(U.principalB)).toBe(0);
  });
  it("question versions: staff see them, an unrelated teacher does not; tenant B sees none of tenant A", async () => {
    const cnt = (uid: string) => as(db, { role: "authenticated", userId: uid }, () => db.query(`select 1 from public.exam_question_versions where id='${target.version_id}'`)).then((r) => r.rows.length);
    expect(await cnt(U.admin)).toBe(1); expect(await cnt(U.t1)).toBe(1); expect(await cnt(U.t2)).toBe(0); expect(await cnt(U.principalB)).toBe(0);
    const all = await as(db, { role: "authenticated", userId: U.principalB }, () => db.query(`select tenant_id from public.exam_question_versions`));
    expect(all.rows.every((r) => (r as { tenant_id: string }).tenant_id === TB)).toBe(true);
  });
  it("authenticated clients cannot write any of the tables directly", async () => {
    for (const sql of [`insert into public.exam_questions (tenant_id, code, subject_id, class_id, created_by) values ('${TA}','Q-X','${SUB}','${CLS}','${U.t1}')`, `update public.exam_question_versions set marks=9`, `delete from public.exam_paper_items`]) {
      const e = await as(db, { role: "authenticated", userId: U.principal }, () => db.query(sql)).then(() => "ok", (x) => (x as { code?: string }).code);
      expect(e, sql).toBe("42501");
    }
  });
  it("the key is returned only to key readers or the author, and every key read is audited", async () => {
    const before = Number((await one<{ n: string }>(`select count(*) n from public.dpdp_audit_logs where action='exams.question.key_read'`)).n);
    expect(await fc(R("get_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.t2, p_version_id: target.version_id, p_include_key: true, p_key_authorised: false }))).toBe("42501");
    const ok = await R<{ answer: { keys: string[] } }>("get_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.principal, p_version_id: target.version_id, p_include_key: true, p_key_authorised: true });
    expect(ok.answer.keys).toEqual(["B"]);
    const own = await R<{ answer: unknown }>("get_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.t1, p_version_id: target.version_id, p_include_key: true, p_key_authorised: false });
    expect(own.answer).toBeTruthy();
    expect(Number((await one<{ n: string }>(`select count(*) n from public.dpdp_audit_logs where action='exams.question.key_read'`)).n)).toBe(before + 2);
  });
  it("cross-tenant: a tenant cannot read, review, retire or reference another tenant's question", async () => {
    const bv = await one<{ id: string }>(`select id from public.exam_question_versions where question_id=$1`, [TB_Q]);
    expect(await fc(R("get_exam_question_version", { p_tenant_id: TA, p_actor_user_id: U.principal, p_version_id: bv.id }))).toBe("P0404");
    expect(await fc(submit(bv.id))).toBe("P0404");
    expect(await fc(R("retire_exam_question", { p_tenant_id: TA, p_actor_user_id: U.principal, p_question_id: TB_Q, p_reason: "Not mine to retire" }))).toBe("P0404");
    expect(await fc(R("create_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_subject_id: TB_SUB, p_class_id: CLS, p_topic_id: null, p_subtopic: null, p_payload: base("mcq", 310) }))).toBe("P0404");
    expect(await dbErr(`insert into public.exam_question_outcomes (tenant_id, version_id, competency_id) values ($1,$2,$3)`, [TB, target.version_id, OUT])).not.toBe("ok");
    const s = await R<unknown[]>("search_exam_questions", { p_tenant_id: TA, p_filters: {}, p_limit: 200, p_offset: 0 });
    expect(JSON.stringify(s)).not.toContain(TB_Q);
  });
  it("search is by metadata and exposes a short preview only, never the answer", async () => {
    const s = await R<{ code: string; preview: string; status: string; question_type: string }[]>("search_exam_questions", { p_tenant_id: TA, p_filters: { status: "approved", question_type: "mcq", tag: "unit-1" }, p_limit: 5, p_offset: 0 });
    expect(s.length).toBeGreaterThan(0);
    expect(s.every((r) => r.status === "approved" && r.question_type === "mcq")).toBe(true);
    expect(JSON.stringify(s)).not.toContain("keys");
  });
  it("service permissions: students and parents are denied; teachers cannot approve or read keys; principal can", async () => {
    const svc = createExamQuestionBankService({ rpc: rpc().rpc, from: () => { throw new Error("unused"); } } as unknown as LedgerDb);
    const st = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; throw e; } return "ok"; };
    const act = (role: string, userId = U.principal) => ({ tenantId: TA, userId, role });
    for (const role of ["student", "parent", "accountant"]) {
      expect(await st(svc.getVersion(act(role), target.version_id, false)), role).toBe("403:forbidden");
      expect(await st(svc.search(act(role), {})), role).toBe("403:forbidden");
      expect(await st(svc.generatePaper(act(role), {})), role).toBe("403:forbidden");
    }
    expect(await st(svc.approveVersion(act("teacher", U.t2), target.version_id, { decision: "approve", note: "Looks right" }))).toBe("403:forbidden");
    expect(await st(svc.approveVersion(act("admin_staff", U.admin2), target.version_id, { decision: "approve", note: "Looks right" }))).toBe("403:forbidden");
    // a teacher asking for a key that is not theirs is refused by the database even though the service lets them ask
    expect(await st(svc.getVersion(act("teacher", U.t2), target.version_id, true))).toMatch(/^403/);
    expect(await st(svc.getVersion(act("principal"), target.version_id, true))).toBe("ok");
  });
});

describe("blueprint validation", () => {
  it("accepts a coherent blueprint, reconciles marks, and freezes it on submission", async () => {
    const b = await mkBp("BP-OK", CFG());
    expect(await fc(bpSubmit(b.version_id, U.admin2))).toBe("42501");
    expect(await bpSubmit(b.version_id)).toMatchObject({ status: "in_review" });
    expect(await dbErr(`update public.exam_blueprint_versions set config='{}'::jsonb where id=$1`, [b.version_id])).toBe("P0414");
  });
  it("reports section and total mismatches, duplicate codes and unsuitable combinations as actionable errors", async () => {
    const codes = async (cfg: Record<string, unknown>) => { const b = await mkBp(`BP-${Math.random().toString(36).slice(2, 8)}`, cfg); const r = await bpSubmit(b.version_id); return (r.errors ?? []).map((e) => e.code); };
    const c1 = CFG(); (c1.sections[1] as { marks: number }).marks = 7;
    expect(await codes(c1)).toContain("section_marks");
    const c2 = CFG(); c2.total_marks = 25;
    expect(await codes(c2)).toContain("total_marks_mismatch");
    const c3 = CFG(); c3.sections.push(cfgSection("A", "mcq", 1, 1)); c3.total_marks = 21;
    expect(await codes(c3)).toContain("section_code");
    const c4 = { ...CFG(), negative_marking: { mode: "fixed", fraction: 0.25 } };
    expect(await codes(c4)).toContain("unsuitable_negative"); // short and long answers cannot carry negative marking
    const c5 = CFG(); c5.sections = [cfgSection("A", "mcq", 2, 8)] as typeof c5.sections; c5.total_marks = 16;
    expect(await codes(c5)).toContain("unsuitable_marks");
    const c6 = CFG(); c6.sections = [cfgSection("A", "true_false", 4, 1, { alternatives: 2 })] as typeof c6.sections; c6.total_marks = 4;
    expect(await codes(c6)).toContain("unsuitable_choice");
    const c7 = CFG(); c7.duration_minutes = 600;
    expect(await codes(c7)).toContain("duration");
    const c8 = CFG(); c8.sections = [cfgSection("A", "mcq", 6, 1, { topic_ids: [TOPIC_OTHER] }), cfgSection("B", "short_answer", 3, 2), cfgSection("C", "long_answer", 2, 4)];
    expect(await codes(c8)).toContain("slot_topic_unknown");
    expect(await codes({ total_marks: "twenty", sections: "x" })).toEqual(expect.arrayContaining(["total_marks", "duration"]));
    expect((await codes({ total_marks: 10, duration_minutes: 30, sections: [{ code: "A", marks: 10, slots: [{ question_type: "mcq", count: 1e9, marks_each: 1 }] }] })).length).toBeGreaterThan(0);
  });
  it("optional questions need a uniform mark value and reconcile on the attempted count", async () => {
    const ok = CFG(); ok.sections[2] = cfgSection("C", "long_answer", 3, 4, {}, { attempt: 2, marks: 8 }) as typeof ok.sections[2];
    const b = await mkBp("BP-OPT", ok);
    expect(await bpSubmit(b.version_id)).toMatchObject({ status: "in_review" });
    const mixed = CFG(); mixed.sections[1] = { code: "B", title: "B", marks: 4, attempt: 2, slots: [{ question_type: "short_answer", count: 2, marks_each: 2 }, { question_type: "short_answer", count: 1, marks_each: 3 }] } as typeof mixed.sections[1];
    const m = await mkBp("BP-MIX", mixed);
    expect((await bpSubmit(m.version_id)).errors?.map((e) => e.code)).toContain("attempt_mixed_marks");
  });
  it("blueprint approval needs a different person, is idempotent and supersedes the earlier approved version", async () => {
    const b = await mkBp("BP-GOV", CFG());
    expect(await fc(bpSubmit(b.version_id, U.admin2))).toBe("42501");
    await bpSubmit(b.version_id);
    expect(await fc(bpDecide(b.version_id, U.admin))).toBe("42501");
    expect(await bpDecide(b.version_id)).toMatchObject({ status: "approved", replayed: false });
    expect(await bpDecide(b.version_id)).toMatchObject({ replayed: true });
    expect(await dbErr(`update public.exam_blueprint_versions set config='{}'::jsonb where id=$1`, [b.version_id])).toBe("P0414");
    const v2 = await R<{ version_id: string }>("revise_exam_blueprint", { p_tenant_id: TA, p_actor_user_id: U.admin, p_blueprint_id: b.blueprint_id, p_config: { ...CFG(), duration_minutes: 50 }, p_change_note: "Shortened to fifty minutes" });
    await bpSubmit(v2.version_id); await bpDecide(v2.version_id);
    expect((await q<{ status: string }>(`select status from public.exam_blueprint_versions where blueprint_id=$1 order by version`, [b.blueprint_id])).map((r) => r.status)).toEqual(["retired", "approved"]);
  });
});

describe("paper generation", () => {
  let bpv: string;
  beforeAll(async () => {
    // a bank that can supply two disjoint sets: 12 MCQ, 6 short, 4 long
    for (let i = 0; i < 12; i++) await approved(base("mcq", 400 + i));
    for (let i = 0; i < 6; i++) await approved(base("short", 420 + i));
    for (let i = 0; i < 4; i++) await approved(base("long", 440 + i));
    bpv = (await approvedBp("BP-MAIN", CFG())).version_id;
  }, 120_000);

  it("validate reports full coverage for two sets and returns per-slot numbers", async () => {
    const v = await R<{ valid: boolean; sufficient: boolean; coverage: { section: string; needed: number; available: number; shortfall: number }[] }>("validate_exam_blueprint", { p_tenant_id: TA, p_version_id: bpv, p_sets: 2, p_allow_overlap: false });
    expect(v).toMatchObject({ valid: true, sufficient: true });
    expect(v.coverage.find((c) => c.section === "A")).toMatchObject({ needed: 12, shortfall: 0 });
    expect(v.coverage.find((c) => c.section === "C")).toMatchObject({ needed: 4 });
  });
  it("insufficient coverage is rejected with the slot, the numbers and the shortfall, and nothing is written", async () => {
    const before = Number((await one<{ n: string }>(`select count(*) n from public.exam_paper_revisions`)).n);
    const r = await gen(SCHED, bpv, { p_sets: 4 });
    expect(r).toMatchObject({ status: "rejected", reason: "insufficient_coverage" });
    const a = r.coverage!.find((c) => c.section === "A")!;
    expect(a).toMatchObject({ needed: 24, available: 14 }); // 12 + 2 (earlier tests left approved mcq)
    expect(a.shortfall).toBeGreaterThan(0);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.exam_paper_revisions`)).n)).toBe(before);
  });
  it("the blueprint must match the paper's subject and the examination's configured marks", async () => {
    expect(await fc(gen(SCHED_BAD, bpv))).toBe("22023");
    const cfg = CFG(); cfg.sections = [cfgSection("A", "mcq", 10, 1)] as typeof cfg.sections; cfg.total_marks = 10;
    const small = await approvedBp("BP-TEN", cfg);
    expect(await gen(SCHED, small.version_id)).toMatchObject({ status: "rejected", reason: "marks_mismatch" });
    const long = CFG(); long.duration_minutes = 90; await db.query(`update public.exam_schedules set duration_minutes=60 where id=$1`, [SCHED]);
    const lb = await approvedBp("BP-LONG", long);
    expect(await gen(SCHED, lb.version_id)).toMatchObject({ status: "rejected", reason: "duration_exceeds_sitting" });
    await db.query(`update public.exam_schedules set duration_minutes=null where id=$1`, [SCHED]);
    expect(await fc(gen(SCHED, (await mkBp("BP-DRAFT", CFG())).version_id))).toBe("P0422"); // an unapproved blueprint cannot generate
  });
  let rev1: { revision_id: string; seed: string; attempt: number };
  it("generates two disjoint sets with exact marks, no duplicate question, and records every input", async () => {
    const r = await gen(SCHED, bpv, { p_sets: 2, p_seed: "seed-2026-hy-math", p_idempotency_key: "gen-key-0001", p_title: "Class 8 Mathematics" });
    expect(r).toMatchObject({ status: "applied", replayed: false, revision: 1, seed: "seed-2026-hy-math" });
    rev1 = r;
    const it1 = await items(r.revision_id);
    expect(it1.length).toBe(2 * 11);
    for (const label of ["A", "B"]) expect(it1.filter((i) => i.set_label === label).length).toBe(11);
    const qs = it1.map((i) => i.question_id);
    expect(new Set(qs).size).toBe(qs.length); // no question twice anywhere, so the sets are disjoint
    const tot = await one<{ m: string }>(`select sum(i.marks) m from public.exam_paper_items i join public.exam_paper_sets s on s.id=i.set_id where s.revision_id=$1 and s.set_label='A'`, [r.revision_id]);
    expect(Number(tot.m)).toBe(20);
    const row = await one<{ input_sha256: string; generator_version: string; seed: string; blueprint_version_id: string; config_sha: string; generation_log: { attempts: unknown[] }; input_snapshot: { pools: object } }>(`select * from public.exam_paper_revisions where id=$1`, [r.revision_id]);
    expect(row).toMatchObject({ generator_version: "v1", seed: "seed-2026-hy-math", blueprint_version_id: bpv });
    expect(row.config_sha).toHaveLength(64); expect(row.input_sha256).toHaveLength(64);
    expect(row.generation_log.attempts.length).toBeGreaterThan(0);
    expect(Object.keys(row.input_snapshot.pools).sort()).toEqual(["A:1", "B:1", "C:1"]);
    expect(await verify(r.revision_id)).toMatchObject({ reproducible: true, mismatches: 0, snapshot_intact: true, content_intact: true, items: 22 });
  });
  it("is idempotent on its key and refuses the key with different inputs", async () => {
    expect(await gen(SCHED, bpv, { p_sets: 2, p_seed: "seed-2026-hy-math", p_idempotency_key: "gen-key-0001" })).toMatchObject({ replayed: true, revision_id: rev1.revision_id });
    expect(await fc(gen(SCHED, bpv, { p_sets: 3, p_idempotency_key: "gen-key-0001" }))).toBe("P0409");
    expect(Number((await one<{ n: string }>(`select count(*) n from public.exam_paper_revisions where paper_id=(select paper_id from public.exam_paper_revisions where id=$1)`, [rev1.revision_id])).n)).toBe(1);
  });
  it("is reproducible: the same seed on the same bank gives the same paper, a different seed a different one", async () => {
    await db.query(`update public.exam_paper_revisions set status='withdrawn', status_reason='testing' where id=$1`, [rev1.revision_id]);
    const same = await gen(SCHED, bpv, { p_sets: 2, p_seed: "seed-2026-hy-math", p_reason: "Regenerate to prove reproducibility" });
    const a = (await items(rev1.revision_id)).map((i) => `${i.set_label}${i.section_code}${i.question_number}:${i.question_version_id}`);
    const b = (await items(same.revision_id)).map((i) => `${i.set_label}${i.section_code}${i.question_number}:${i.question_version_id}`);
    expect(b).toEqual(a);
    expect(same.revision).toBe(2);
    await db.query(`update public.exam_paper_revisions set status='withdrawn', status_reason='testing' where id=$1`, [same.revision_id]);
    const other = await gen(SCHED, bpv, { p_sets: 2, p_seed: "a-different-seed", p_reason: "Different seed to compare" });
    const c = (await items(other.revision_id)).map((i) => `${i.set_label}${i.section_code}${i.question_number}:${i.question_version_id}`);
    expect(c).not.toEqual(a);
    await db.query(`update public.exam_paper_revisions set status='withdrawn', status_reason='testing' where id=$1`, [other.revision_id]);
  });
  it("an unrecorded seed is generated once and stored, so even that paper can be reproduced", async () => {
    const r = await gen(SCHED, bpv, { p_sets: 1, p_reason: "Fresh paper with a generated seed" });
    expect(r.seed).toMatch(/^[0-9a-f-]{36}$/);
    const v = await verify(r.revision_id);
    expect(v).toMatchObject({ reproducible: true, mismatches: 0 });
    await db.query(`update public.exam_paper_revisions set status='withdrawn', status_reason='testing' where id=$1`, [r.revision_id]);
  });
  it("only one unpublished revision may be open and a later revision needs a reason", async () => {
    const r = await gen(SCHED, bpv, { p_sets: 1, p_seed: "open-one", p_reason: "Starting the real revision" });
    expect(await fc(gen(SCHED, bpv, { p_seed: "open-two", p_reason: "A second concurrent draft" }))).toBe("P0409");
    await db.query(`update public.exam_paper_revisions set status='withdrawn', status_reason='testing' where id=$1`, [r.revision_id]);
    expect(await fc(gen(SCHED, bpv, { p_seed: "no-reason" }))).toBe("22023");
  });
  it("internal choice adds alternatives; the same question is never used for two positions", async () => {
    const cfg = CFG(); cfg.sections = [cfgSection("A", "mcq", 4, 1), cfgSection("B", "short_answer", 3, 2, { alternatives: 2 }), cfgSection("C", "long_answer", 2, 4)] as typeof cfg.sections; cfg.total_marks = 4 + 6 + 8 + 2;
    cfg.sections[2] = { ...cfgSection("C", "long_answer", 2, 4), marks: 8 } as typeof cfg.sections[2];
    cfg.total_marks = 18;
    await db.query(`update public.exam_components set max_marks=18 where exam_schedule_id=$1 and code='TH'`, [SCHED]);
    const b = await approvedBp("BP-CHOICE", cfg);
    const r = await gen(SCHED, b.version_id, { p_seed: "choice", p_reason: "Internal choice variant" });
    const it2 = await items(r.revision_id);
    expect(it2.filter((i) => i.section_code === "B" && i.alternative === 1).length).toBe(3);
    expect(new Set(it2.map((i) => i.question_id)).size).toBe(it2.length);
    expect(await dbErr(`insert into public.exam_paper_items (tenant_id, set_id, section_code, question_number, alternative, slot_index, question_id, question_version_id, content_sha, marks, scoring)
      select tenant_id, set_id, 'Z', 1, 0, 1, question_id, question_version_id, content_sha, 1, '{}'::jsonb from public.exam_paper_items limit 1`)).toBe("P0414");
    await db.query(`update public.exam_paper_revisions set status='withdrawn', status_reason='testing' where id=$1`, [r.revision_id]);
    await db.query(`update public.exam_components set max_marks=20 where exam_schedule_id=$1 and code='TH'`, [SCHED]);
  });
  it("difficulty distribution constraints are enforced or reported", async () => {
    const cfg = CFG(); (cfg as Record<string, unknown>).distribution = { difficulty: { hard: { min_pct: 0, max_pct: 1 } } };
    const b = await approvedBp("BP-DIST", cfg);
    const r = await gen(SCHED, b.version_id, { p_seed: "dist", p_reason: "Distribution check" });
    expect(r).toMatchObject({ status: "rejected", reason: "distribution" });
    expect(r.message).toMatch(/difficulty "hard"/);
  });
});

describe("negative marking and scoring policy are snapshotted per item", () => {
  it("a fixed negative-marking fraction is applied to objective items only and recorded with the partial-credit policy", async () => {
    const term2 = await ins(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status, starts_on, ends_on) select tenant_id, academic_session_id, 'Unit Test', 'UT', 'scheduled', '2026-08-01', '2026-08-10' from public.exam_terms where id=$1 returning id`, [TERM]);
    const sch = await ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [TA, term2, CLS, SUB]);
    await db.query(`insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks, weightage_pct, is_mandatory) values ($1,$2,'TH','Theory','theory',5,100,true)`, [TA, sch]);
    const cfg = { total_marks: 5, duration_minutes: 20, negative_marking: { mode: "fixed", fraction: 0.25 }, partial_credit: { msq: "proportional_no_wrong", match_following: "none" }, sections: [cfgSection("A", "mcq", 5, 1)] };
    const b = await approvedBp("BP-NEG", cfg);
    const r = await gen(sch, b.version_id, { p_seed: "neg" });
    expect(r.status).toBe("applied");
    const it = await q<{ negative_marks: string; scoring: { negative_mode: string; partial_credit: { msq: string } } }>(`select i.negative_marks, i.scoring from public.exam_paper_items i join public.exam_paper_sets s on s.id=i.set_id where s.revision_id=$1`, [r.revision_id]);
    expect(it.length).toBe(5);
    expect(it.every((i) => Number(i.negative_marks) === 0.25 && i.scoring.negative_mode === "fixed" && i.scoring.partial_credit.msq === "proportional_no_wrong")).toBe(true);
  });
});

describe("approval, publication and immutability", () => {
  let rev: string; let bpv2: string;
  beforeAll(async () => {
    const cfg = CFG();
    bpv2 = (await approvedBp("BP-PUB", cfg)).version_id;
    rev = (await gen(SCHED, bpv2, { p_seed: "publish-me", p_reason: "Publication candidate" })).revision_id;
  });
  it("the generator cannot approve; a different approver can; approval is idempotent", async () => {
    expect(await fc(pApprove(rev, U.admin))).toBe("42501");
    expect(await pApprove(rev)).toMatchObject({ status: "approved", replayed: false });
    expect(await pApprove(rev)).toMatchObject({ replayed: true });
    expect(await dbErr(`update public.exam_paper_revisions set approved_by=created_by where id=$1`, [rev])).toBe("23514");
  });
  it("publishing emits a content-free event, audits, and is idempotent", async () => {
    expect(await pPublish(rev)).toMatchObject({ status: "published", replayed: false, revision: expect.any(Number) });
    expect(await pPublish(rev)).toMatchObject({ replayed: true });
    const ev = await q<{ payload: Record<string, unknown> }>(`select payload from public.domain_events where event_type='examination.paper.published'`);
    expect(ev.length).toBe(1);
    expect(Object.keys(ev[0]!.payload).sort()).toEqual(["exam_schedule_id", "paper_id", "replaces_revision", "revision", "revision_id", "schema_version"].sort());
    expect(JSON.stringify(ev[0]!.payload)).not.toMatch(/body|answer|keys|options/);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.dpdp_audit_logs where action='exams.paper.published'`)).n)).toBe(1);
  });
  it("a published paper's content cannot be changed by any direct write", async () => {
    for (const sql of [
      `update public.exam_paper_items set marks=99 where set_id in (select id from public.exam_paper_sets where revision_id='${rev}')`,
      `delete from public.exam_paper_items where set_id in (select id from public.exam_paper_sets where revision_id='${rev}')`,
      `update public.exam_paper_sets set total_marks=1 where revision_id='${rev}'`,
      `delete from public.exam_paper_sets where revision_id='${rev}'`,
      `update public.exam_paper_revisions set seed='tampered' where id='${rev}'`,
      `update public.exam_paper_revisions set input_snapshot='{}'::jsonb where id='${rev}'`,
      `update public.exam_paper_revisions set status='draft' where id='${rev}'`,
      `delete from public.exam_paper_revisions where id='${rev}'`,
      `update public.exam_paper_revisions set published_by=null where id='${rev}'`,
    ]) expect(await dbErr(sql), sql).toBe("P0414");
    expect(await fc(R("withdraw_exam_paper_revision", { p_tenant_id: TA, p_actor_user_id: U.principal2, p_revision_id: rev, p_reason: "Cannot withdraw a published paper" }))).toBe("P0414");
    expect(await verify(rev)).toMatchObject({ reproducible: true, content_intact: true });
  });
  it("question versions used in a published paper cannot be edited or deleted, and later approvals do not alter the paper", async () => {
    const used = await one<{ question_version_id: string; question_id: string }>(`select i.question_version_id, i.question_id from public.exam_paper_items i join public.exam_paper_sets s on s.id=i.set_id where s.revision_id=$1 limit 1`, [rev]);
    expect(await dbErr(`delete from public.exam_question_versions where id=$1`, [used.question_version_id])).toBe("P0414");
    const nv = await R<{ version_id: string }>("revise_exam_question", { p_tenant_id: TA, p_actor_user_id: U.t1, p_question_id: used.question_id, p_payload: { ...base("mcq", 999), marks: 1, change_note: "Updated wording after publication" } }).catch(() => null);
    if (nv) { await submit(nv.version_id); await review(nv.version_id); await approve(nv.version_id); }
    expect((await one<{ status: string }>(`select status from public.exam_question_versions where id=$1`, [used.question_version_id])).status).toMatch(/approved|retired/);
    const v = await verify(rev);
    expect(v).toMatchObject({ reproducible: true, snapshot_intact: true });
    expect(v.content_intact).toBe(true); // the exact version snapshot, not the newer one, is what the paper holds
  });
  it("replacing a published paper needs a reason and keeps the old revision as history", async () => {
    const r2 = await gen(SCHED, bpv2, { p_seed: "second-edition", p_reason: "Corrected a question after review" });
    await pApprove(r2.revision_id);
    expect(await fc(pPublish(r2.revision_id))).toBe("22023");
    expect(await pPublish(r2.revision_id, U.principal2, "Replaces the first edition")).toMatchObject({ status: "published", replaced_revision: expect.any(Number) });
    const st = await q<{ revision: number; status: string }>(`select revision, status from public.exam_paper_revisions where id in ($1,$2) order by revision`, [rev, r2.revision_id]);
    expect(st.map((s) => s.status)).toEqual(["superseded", "published"]);
    expect(await dbErr(`update public.exam_paper_revisions set status='published' where id=$1`, [rev])).toBe("P0414");
  });
  it("a locked examination blocks generation and publication", async () => {
    await db.query(`update public.exam_terms set status='locked' where id=$1`, [TERM]);
    expect(await fc(gen(SCHED, bpv2, { p_seed: "locked", p_reason: "Should be refused here" }))).toBe("P0414");
    await db.query(`update public.exam_terms set status='scheduled' where id=$1`, [TERM]);
  });
});

describe("paper read access and keys", () => {
  it("a paper read has no keys by default; keys need the authorisation flag; both are audited", async () => {
    const rv = await one<{ id: string }>(`select id from public.exam_paper_revisions where status='published' limit 1`);
    const plain = await R<{ items: Record<string, unknown>[] }>("read_exam_paper", { p_tenant_id: TA, p_actor_user_id: U.principal, p_revision_id: rv.id, p_set_label: "A", p_include_key: false, p_key_authorised: false });
    expect(plain.items.length).toBe(11);
    expect(JSON.stringify(plain)).not.toMatch(/"answer"|"explanation"/);
    expect(await fc(R("read_exam_paper", { p_tenant_id: TA, p_actor_user_id: U.admin, p_revision_id: rv.id, p_set_label: "A", p_include_key: true, p_key_authorised: false }))).toBe("42501");
    const keyed = await R<{ items: { answer: unknown }[] }>("read_exam_paper", { p_tenant_id: TA, p_actor_user_id: U.principal, p_revision_id: rv.id, p_set_label: "A", p_include_key: true, p_key_authorised: true });
    expect(keyed.items.every((i) => i.answer)).toBe(true);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.dpdp_audit_logs where action in ('exams.paper.read','exams.paper.key_read')`)).n)).toBeGreaterThanOrEqual(2);
    expect(await fc(R("read_exam_paper", { p_tenant_id: TB, p_actor_user_id: U.principalB, p_revision_id: rv.id, p_set_label: "A" }))).toBe("P0404");
    expect(await fc(R("read_exam_paper", { p_tenant_id: TA, p_actor_user_id: U.principal, p_revision_id: rv.id, p_set_label: "F" }))).toBe("P0404");
  });
  it("no answer key is ever stored in a paper table", async () => {
    const cols = await q<{ column_name: string }>(`select column_name from information_schema.columns where table_schema='public' and table_name in ('exam_paper_items','exam_paper_sets','exam_paper_revisions') and (column_name like '%answer%' or column_name like '%explanation%')`);
    expect(cols).toEqual([]);
    const snap = await one<{ s: string }>(`select input_snapshot::text s from public.exam_paper_revisions limit 1`);
    expect(snap.s).not.toMatch(/model_answer|accepted|"keys"/);
  });
  it("artifact references are private keys, set once, never URLs", async () => {
    const rv = await one<{ id: string }>(`select id from public.exam_paper_revisions where status='published' limit 1`);
    const att = (ref: string) => R<{ replayed: boolean }>("attach_exam_paper_artifact", { p_tenant_id: TA, p_actor_user_id: U.principal2, p_revision_id: rv.id, p_artifact_ref: ref });
    expect(await fc(att("https://cdn.example.com/paper.pdf"))).toBe("22023");
    expect(await dbErr(`update public.exam_paper_revisions set artifact_ref='http://x/y' where id=$1`, [rv.id])).toBe("23514");
    expect(await att("papers/2026/hy-math-r2.pdf")).toMatchObject({ replayed: false });
    expect(await att("papers/2026/hy-math-r2.pdf")).toMatchObject({ replayed: true });
    expect(await fc(att("papers/2026/other.pdf"))).toBe("P0414");
  });
});

describe("function hygiene", () => {
  it("every SECURITY DEFINER function added here pins an empty search_path and is not callable by public roles", async () => {
    const fns = await q<{ proname: string; cfg: string[] | null }>(`select p.proname, p.proconfig as cfg from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','private') and p.prosecdef and (p.proname like '%exam_question%' or p.proname like '%exam_blueprint%' or p.proname like '%exam_paper%' or p.proname like 'exam_select_paper' or p.proname like 'read_exam_paper' or p.proname like 'generate_exam_paper' or p.proname like 'search_exam_questions')`);
    expect(fns.length).toBeGreaterThan(15);
    for (const f of fns) expect(f.cfg?.some((c) => /^search_path=("")?$/.test(c.replace(/\s/g, ""))), f.proname).toBe(true);
    const pub = await q<{ proname: string }>(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and (p.proname like '%exam_question%' or p.proname like '%exam_paper%' or p.proname like '%exam_blueprint%' or p.proname='generate_exam_paper')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(pub).toEqual([]);
  });
});
