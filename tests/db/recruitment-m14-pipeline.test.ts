import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { TA, U, api as mkApi, seedRec, iso, dateIn, hex, nextN, type Exec } from "./rec-fixture";

/** Module 14 on PGlite: configuration, planning, requisitions, postings, candidates, applications, screening, assessments, interviews. Concurrency lives in recruitment-m14-concurrency.pg.test.ts. */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
const api = () => mkApi(x);
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } return "OK"; };
const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
let a: ReturnType<typeof mkApi>;

beforeAll(async () => { db = await createDb(); await seedRec(x); a = api(); }, 240_000);

describe("configuration", () => {
  it("applies defaults, merges changes and rejects unknown or invalid settings", async () => {
    const r = await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ min_panel_size: 2, offer_valid_days: 10 }) }));
    expect(r.config.min_panel_size).toBe(2);
    expect(r.config.offer_chain).toEqual([["principal"]]);
    expect(await fc(R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ made_up: 1 }) })))).toBe("22023");
    expect(await fc(R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ offer_chain: [["janitor"]] }) })))).toBe("22023");
    expect(await fc(R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ min_panel_size: 0 }) })))).toBe("22023");
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ min_panel_size: 1, offer_valid_days: 14 }) }));
  });
});

describe("workforce plans and requisitions", () => {
  it("a plan needs a different approver and an approved plan caps requisitioned headcount", async () => {
    const p = await R("upsert_rec_workforce_plan", A(U.admin, { p_academic_year: "2026-27", p_department: "Maths", p_designation: "TGT Maths", p_planned: 3, p_current: 1, p_budget_paise: 100000000, p_notes: null }));
    expect(await fc(R("approve_rec_workforce_plan", A(U.admin, { p_plan_id: p.plan_id })))).toBe("42501");
    expect(await fc(R("create_rec_requisition", A(U.admin, { p_plan_id: p.plan_id, p_department: "Maths", p_designation: "TGT Maths", p_staff_category: "teaching", p_employment_type: "full_time", p_campus_ref: null, p_headcount: 1, p_salary_min_paise: null, p_salary_max_paise: null, p_justification: "Growth in section count", p_target_join_date: null })))).toBe("P0422");
    await R("approve_rec_workforce_plan", A(U.principal, { p_plan_id: p.plan_id }));
    expect((await R("approve_rec_workforce_plan", A(U.principal, { p_plan_id: p.plan_id }))).replayed).toBe(true);
    await a.requisition({ plan: p.plan_id, dept: "Maths", desig: "TGT Maths", headcount: 2 });
    expect(await fc(a.requisition({ plan: p.plan_id, dept: "Maths", desig: "TGT Maths", headcount: 1 }))).toBe("P0422");
    expect(await fc(R("create_rec_requisition", A(U.admin, { p_plan_id: p.plan_id, p_department: "Other", p_designation: "TGT Maths", p_staff_category: "teaching", p_employment_type: "full_time", p_campus_ref: null, p_headcount: 1, p_salary_min_paise: null, p_salary_max_paise: null, p_justification: "Mismatched department", p_target_join_date: null })))).toBe("22023");
    expect(await fc(R("upsert_rec_workforce_plan", A(U.admin, { p_academic_year: "2026-27", p_department: "Maths", p_designation: "TGT Maths", p_planned: 9, p_current: 1, p_budget_paise: null, p_notes: null })))).toBe("P0414");
  });

  it("requisition approval is maker-checker: not the requester, not a teacher, and never the same person twice", async () => {
    const c = await R("create_rec_requisition", A(U.admin, { p_plan_id: null, p_department: "Sports", p_designation: "PE Teacher", p_staff_category: "teaching", p_employment_type: "full_time", p_campus_ref: null, p_headcount: 1, p_salary_min_paise: null, p_salary_max_paise: null, p_justification: "New sports programme", p_target_join_date: null }));
    expect(await fc(R("decide_rec_requisition", A(U.principal, { p_requisition_id: c.requisition_id, p_decision: "approve", p_note: "Too early to decide" })))).toBe("P0409");   // still draft
    await R("submit_rec_requisition", A(U.admin, { p_requisition_id: c.requisition_id }));
    expect((await R("submit_rec_requisition", A(U.admin, { p_requisition_id: c.requisition_id }))).replayed).toBe(true);
    expect(await fc(R("decide_rec_requisition", A(U.admin, { p_requisition_id: c.requisition_id, p_decision: "approve", p_note: "Approving my own" })))).toBe("42501");
    expect(await fc(R("decide_rec_requisition", A(U.t1, { p_requisition_id: c.requisition_id, p_decision: "approve", p_note: "Teacher cannot approve" })))).toBe("42501");
    expect(await fc(R("decide_rec_requisition", A(U.principal, { p_requisition_id: c.requisition_id, p_decision: "approve", p_note: "x" })))).toBe("22023");
    const ok = await R("decide_rec_requisition", A(U.principal, { p_requisition_id: c.requisition_id, p_decision: "approve", p_note: "Approved by principal" }));
    expect(ok.status).toBe("approved");
    expect(await fc(R("decide_rec_requisition", A(U.principal2, { p_requisition_id: c.requisition_id, p_decision: "approve", p_note: "Late second approval" })))).toBe("P0409");
  });

  it("a configured two-level chain needs two different approvers and a reject ends it", async () => {
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ requisition_chain: [["admin_staff"], ["principal"]] }) }));
    const mk = async (dept: string) => { const c = await R("create_rec_requisition", A(U.admin, { p_plan_id: null, p_department: dept, p_designation: "Clerk", p_staff_category: "admin", p_employment_type: "contract", p_campus_ref: null, p_headcount: 1, p_salary_min_paise: null, p_salary_max_paise: null, p_justification: "Front office cover", p_target_join_date: null })); await R("submit_rec_requisition", A(U.admin, { p_requisition_id: c.requisition_id })); return c.requisition_id as string; };
    const r1 = await mk("Office1");
    expect(await fc(R("decide_rec_requisition", A(U.principal, { p_requisition_id: r1, p_decision: "approve", p_note: "Wrong level first" })))).toBe("42501");
    const l1 = await R("decide_rec_requisition", A(U.admin2, { p_requisition_id: r1, p_decision: "approve", p_note: "Level one approval" }));
    expect(l1.status).toBe("submitted");
    const l2 = await R("decide_rec_requisition", A(U.principal, { p_requisition_id: r1, p_decision: "approve", p_note: "Level two approval" }));
    expect(l2.status).toBe("approved");
    const r2 = await mk("Office2");
    expect((await R("decide_rec_requisition", A(U.admin2, { p_requisition_id: r2, p_decision: "reject", p_note: "Not needed this year" }))).status).toBe("rejected");
    expect((await q<{ n: number }>(`select count(*)::int n from public.rec_approvals where entity_id = $1`, [r2]))[0]!.n).toBe(1);
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ requisition_chain: [["principal"]] }) }));
  });

  it("approvals are immutable evidence", async () => {
    await expect(db.query(`update public.rec_approvals set decision = 'reject'`)).rejects.toMatchObject({ code: "P0414" });
    await expect(db.query(`delete from public.rec_approvals`)).rejects.toMatchObject({ code: "P0414" });
  });
});

describe("job descriptions, forms and postings", () => {
  it("versions drafts, separates author from approver, freezes approved content and retires the old version", async () => {
    const j1 = await R("save_rec_job_description", A(U.admin, { p_code: "JD-ART", p_title: "Art teacher", p_summary: "Teach art to middle school.", p_responsibilities: JSON.stringify(["Teach"]), p_qualifications: JSON.stringify(["BFA"]) }));
    expect(await fc(R("approve_rec_job_description", A(U.admin, { p_jd_id: j1.jd_id })))).toBe("42501");
    await R("approve_rec_job_description", A(U.principal, { p_jd_id: j1.jd_id }));
    await expect(db.query(`update public.rec_job_descriptions set title = 'Changed' where id = $1`, [j1.jd_id])).rejects.toMatchObject({ code: "P0414" });
    const j2 = await R("save_rec_job_description", A(U.admin, { p_code: "JD-ART", p_title: "Art teacher", p_summary: "Teach art, v2 wording.", p_responsibilities: JSON.stringify(["Teach", "Run exhibitions"]), p_qualifications: JSON.stringify(["BFA"]) }));
    expect(j2.version).toBe(2);
    await R("approve_rec_job_description", A(U.principal2, { p_jd_id: j2.jd_id }));
    expect((await q<{ status: string }>(`select status from public.rec_job_descriptions where id = $1`, [j1.jd_id]))[0]!.status).toBe("retired");
    expect(await fc(R("save_rec_job_description", A(U.admin, { p_code: "JD-X", p_title: "Bad <script>alert(1)</script>", p_summary: "Teach art to middle school.", p_responsibilities: JSON.stringify(["Teach"]), p_qualifications: JSON.stringify(["BFA"]) })))).toBe("22023");
  });

  it("validates application form definitions", async () => {
    expect(await fc(R("save_rec_application_form", A(U.admin, { p_code: "F-BAD", p_fields: JSON.stringify([{ key: "Bad Key", label: "x", type: "text" }]) })))).toBe("22023");
    expect(await fc(R("save_rec_application_form", A(U.admin, { p_code: "F-BAD", p_fields: JSON.stringify([{ key: "pick", label: "x", type: "choice", options: ["only"] }]) })))).toBe("22023");
  });

  it("a posting needs an approved requisition, JD and form; publishing is idempotent and respects the window", async () => {
    const draftReq = await R("create_rec_requisition", A(U.admin, { p_plan_id: null, p_department: "Lab", p_designation: "Lab assistant", p_staff_category: "non_teaching", p_employment_type: "full_time", p_campus_ref: null, p_headcount: 1, p_salary_min_paise: null, p_salary_max_paise: null, p_justification: "Lab support needed", p_target_join_date: null }));
    const jd = await a.approvedJd(), form = await a.approvedForm();
    const post = (req: string, o: Record<string, unknown> = {}) => R("create_rec_posting", A(U.admin, { p_requisition_id: req, p_jd_id: jd, p_form_id: form, p_channel: "internal", p_public_slug: null, p_vacancies: 1, p_opens_at: iso(-1), p_closes_at: iso(5), ...o }));
    expect(await fc(post(draftReq.requisition_id))).toBe("P0422");
    const req = await a.requisition({ headcount: 2 });
    expect(await fc(post(req, { p_vacancies: 3 }))).toBe("P0422");
    expect(await fc(post(req, { p_channel: "public", p_public_slug: null }))).toBe("23514");
    const p = await post(req);
    await R("publish_rec_posting", A(U.admin, { p_posting_id: p.posting_id }));
    expect((await R("publish_rec_posting", A(U.admin, { p_posting_id: p.posting_id }))).replayed).toBe(true);
    const unapprovedJd = (await R("save_rec_job_description", A(U.admin, { p_code: "JD-UN", p_title: "Unapproved", p_summary: "Not approved yet text.", p_responsibilities: JSON.stringify(["x1"]), p_qualifications: JSON.stringify(["y1"]) }))).jd_id;
    expect(await fc(post(req, { p_jd_id: unapprovedJd }))).toBe("P0422");
    const expired = await post(req, { p_opens_at: iso(-10), p_closes_at: iso(-1) });
    expect(await fc(R("publish_rec_posting", A(U.admin, { p_posting_id: expired.posting_id })))).toBe("P0422");
  });
});

describe("candidates, consent and personal data", () => {
  it("registration requires consent and a contact, de-duplicates on email, and blocks unsafe text", async () => {
    const base = { p_full_name: "Test Person", p_email: "dup@example.test", p_phone: null, p_qualification: "B.Ed", p_experience_years: 2, p_source: "direct", p_referrer_user_id: null, p_notice_version: "v1", p_consent_processing: true, p_consent_talent_pool: false, p_consent_evidence: null };
    expect(await fc(R("register_rec_candidate", A(U.admin, { ...base, p_consent_processing: false })))).toBe("22023");
    expect(await fc(R("register_rec_candidate", A(U.admin, { ...base, p_email: null })))).toBe("22023");
    expect(await fc(R("register_rec_candidate", A(U.admin, { ...base, p_full_name: "<script>x</script>" })))).toBe("22023");
    const c1 = await R("register_rec_candidate", A(U.admin, base));
    const c2 = await R("register_rec_candidate", A(U.admin, { ...base, p_email: "DUP@example.test" }));
    expect(c2.replayed).toBe(true); expect(c2.candidate_id).toBe(c1.candidate_id);
    expect((await q<{ n: number }>(`select count(*)::int n from public.rec_candidate_consents where candidate_id = $1`, [c1.candidate_id]))[0]!.n).toBe(2);   // processing + communication
  });

  it("contact details are readable only through the logged RPC and every read leaves an access record", async () => {
    const c = await a.candidate();
    expect(await fc(R("read_rec_candidate", A(U.admin, { p_candidate_id: c, p_purpose: "x", p_include_documents: false })))).toBe("22023");
    const r = await R("read_rec_candidate", A(U.admin, { p_candidate_id: c, p_purpose: "schedule the interview call", p_include_documents: true }));
    expect(r.email).toMatch(/@example\.test$/);
    const log = await q<{ actor_user_id: string; access_kind: string }>(`select actor_user_id, access_kind from public.rec_candidate_access_log where candidate_id = $1`, [c]);
    expect(log).toHaveLength(1); expect(log[0]!.actor_user_id).toBe(U.admin); expect(log[0]!.access_kind).toBe("document");
    await expect(db.query(`delete from public.rec_candidate_access_log`)).rejects.toMatchObject({ code: "P0414" });
  });

  it("documents store private keys only, are de-duplicated by hash and reviewed", async () => {
    const c = await a.candidate();
    const doc = (extra: Record<string, unknown> = {}) => R("add_rec_candidate_document", A(U.admin, { p_candidate_id: c, p_application_id: null, p_doc_type: "resume", p_storage_key: `recruitment/${TA}/${c}/resume-1`, p_sha256: hex(777), p_mime_type: "application/pdf", p_size_bytes: 2048, p_uploaded_via: "staff", ...extra }));
    expect(await fc(doc({ p_storage_key: "https://evil.example/resume.pdf" }))).toBe("22023");
    expect(await fc(doc({ p_storage_key: "../etc/passwd" }))).toBe("22023");
    expect(await fc(doc({ p_mime_type: "application/x-msdownload" }))).toBe("23514");
    expect(await fc(doc({ p_size_bytes: 99_999_999 }))).toBe("23514");
    const d1 = await doc();
    expect((await doc()).replayed).toBe(true);
    expect((await R("review_rec_candidate_document", A(U.admin, { p_document_id: d1.document_id, p_decision: "accepted" }))).status).toBe("accepted");
  });

  it("withdrawing processing consent withdraws open applications and shortens retention", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const c = await a.candidate();
    const app = await a.apply(post, c);
    await R("record_rec_consent", A(U.admin, { p_candidate_id: c, p_purpose: "processing", p_granted: false, p_notice_version: "v1", p_evidence: "candidate email" }));
    expect((await q<{ stage: string }>(`select stage from public.rec_applications where id = $1`, [app]))[0]!.stage).toBe("withdrawn");
    expect(await fc(R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c, p_answers: "{}", p_idempotency_key: "another-attempt-1" })))).toBe("P0422");
  });
});

describe("applications and screening", () => {
  it("submission is idempotent per key, validates answers against the form and respects the posting window", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const c = await a.candidate();
    const first = await R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c, p_answers: JSON.stringify({ cover: "Hello, I am keen." }), p_idempotency_key: "idem-key-0001" }));
    const again = await R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c, p_answers: JSON.stringify({ cover: "Hello, I am keen." }), p_idempotency_key: "idem-key-0001" }));
    expect(again.replayed).toBe(true); expect(again.application_id).toBe(first.application_id);
    expect(await fc(R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c, p_answers: JSON.stringify({ cover: "Second try please" }), p_idempotency_key: "idem-key-0002" })))).toBe("P0409");        // one application per posting
    const c2 = await a.candidate();
    expect(await fc(R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c2, p_answers: "{}", p_idempotency_key: "idem-key-0003" })))).toBe("22023");        // cover is required
    expect(await fc(R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c2, p_answers: JSON.stringify({ cover: "ok cover", subject: "history" }), p_idempotency_key: "idem-key-0004" })))).toBe("22023");
    expect(await fc(R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c2, p_answers: JSON.stringify({ cover: "<img src=x onerror=alert(1)>" }), p_idempotency_key: "idem-key-0005" })))).toBe("22023");
    expect(await fc(R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c2, p_answers: JSON.stringify({ cover: "ok", unknown_field: 1 }), p_idempotency_key: "idem-key-0006" })))).toBe("22023");
    await R("close_rec_posting", A(U.admin, { p_posting_id: post }));
    expect(await fc(R("submit_rec_application", A(U.admin, { p_posting_id: post, p_candidate_id: c2, p_answers: JSON.stringify({ cover: "late one" }), p_idempotency_key: "idem-key-0007" })))).toBe("P0422");
    const ev = await q<{ event_kind: string }>(`select event_kind from public.rec_application_events where application_id = $1`, [first.application_id]);
    expect(ev.map((e) => e.event_kind)).toEqual(["applied"]);
  });

  it("moves along allowed transitions only, with reasons for rejection, and is optimistic-lock safe", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const c = await a.candidate(); const app = await a.apply(post, c);
    expect(await fc(a.move(app, "shortlisted"))).toBe("P0409");
    expect(await fc(a.move(app, "offer"))).toBe("P0409");
    await a.move(app, "screening");
    expect((await a.move(app, "screening")).replayed).toBe(true);
    expect(await fc(a.move(app, "rejected", { p_reason: "ok", p_reason_code: "weak_profile" }))).toBe("22023");
    expect(await fc(a.move(app, "rejected", { p_reason: "Does not meet the minimum qualification", p_reason_code: null }))).toBe("22023");
    const v = (await q<{ version: number }>(`select version from public.rec_applications where id = $1`, [app]))[0]!.version;
    expect(await fc(a.move(app, "shortlisted", { p_expected_version: v + 5 }))).toBe("P0409");
    await a.move(app, "shortlisted", { p_expected_version: v });
    await a.move(app, "rejected", { p_reason: "Does not meet the minimum qualification", p_reason_code: "not_qualified" });
    expect(await fc(a.move(app, "screening"))).toBe("P0409");                               // terminal
    const ev = await q<{ event_kind: string; to_stage: string }>(`select event_kind, to_stage from public.rec_application_events where application_id = $1 order by seq`, [app]);
    expect(ev.map((e) => e.to_stage)).toEqual(["applied", "screening", "shortlisted", "rejected"]);
    expect((await q(`select 1 from public.rec_outbox where application_id = $1 and template_key = 'application_rejected'`, [app]))).toHaveLength(1);
  });

  it("screens by experience, qualification and answers, and records scores only when asked", async () => {
    const req = await a.requisition(); const post = await a.posting(req);
    const strong = await a.candidate({ experience: 8, qualification: "PhD Physics" }); const weak = await a.candidate({ experience: 1, qualification: "B.Sc" });
    const s = await a.apply(post, strong); await a.apply(post, weak);
    const dry = await R("screen_rec_applications", A(U.admin, { p_posting_id: post, p_min_experience: 5, p_qualification_contains: "physics", p_answer_equals: JSON.stringify({ subject: "science" }), p_apply: false }));
    expect(dry.matches).toBe(1); expect(dry.applications[0].application_id).toBe(s); expect(dry.applications[0].score).toBe(100);
    expect((await q<{ screening_score: string | null }>(`select screening_score from public.rec_applications where id = $1`, [s]))[0]!.screening_score).toBeNull();
    await R("screen_rec_applications", A(U.admin, { p_posting_id: post, p_min_experience: 5, p_qualification_contains: null, p_answer_equals: null, p_apply: true }));
    expect(Number((await q<{ screening_score: string }>(`select screening_score from public.rec_applications where id = $1`, [s]))[0]!.screening_score)).toBe(40);
    const listed = await R<{ candidate_name: string }[]>("list_rec_applications", { p_tenant_id: TA, p_posting_id: post, p_stage: null, p_limit: 50 });
    expect(listed).toHaveLength(2);
  });
});

describe("assessments", () => {
  it("scores each criterion within range once, computes pass/fail from the template and allows an independent waiver", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const c = await a.candidate(); const app = await a.apply(post, c);
    await a.move(app, "screening"); await a.move(app, "shortlisted");
    const t = await R("save_rec_assessment_template", A(U.admin, { p_code: `AT${nextN()}`, p_kind: "subject_test", p_criteria: JSON.stringify([{ key: "theory", title: "Theory", max: 60 }, { key: "practical", title: "Practical", max: 40 }]), p_max_score: 100, p_pass_score: 50 }));
    expect(await fc(R("save_rec_assessment_template", A(U.admin, { p_code: "ATX", p_kind: "subject_test", p_criteria: JSON.stringify([{ key: "theory", title: "Theory", max: 60 }]), p_max_score: 100, p_pass_score: 50 })))).toBe("22023");   // maxima must total max_score
    expect(await fc(R("assign_rec_assessment", A(U.admin, { p_application_id: app, p_template_id: t.template_id, p_due_at: null })))).toBe("P0422");                          // unapproved
    await R("approve_rec_assessment_template", A(U.principal, { p_template_id: t.template_id }));
    const as1 = await R("assign_rec_assessment", A(U.admin, { p_application_id: app, p_template_id: t.template_id, p_due_at: null }));
    expect((await R("assign_rec_assessment", A(U.admin, { p_application_id: app, p_template_id: t.template_id, p_due_at: null }))).replayed).toBe(true);
    expect((await q<{ stage: string }>(`select stage from public.rec_applications where id = $1`, [app]))[0]!.stage).toBe("assessment");
    expect(await fc(R("score_rec_assessment", A(U.admin, { p_assessment_id: as1.assessment_id, p_scores: JSON.stringify({ theory: 61, practical: 10 }) })))).toBe("22003");
    expect(await fc(R("score_rec_assessment", A(U.admin, { p_assessment_id: as1.assessment_id, p_scores: JSON.stringify({ theory: 30 }) })))).toBe("22023");
    const sc = await R("score_rec_assessment", A(U.admin, { p_assessment_id: as1.assessment_id, p_scores: JSON.stringify({ theory: 45, practical: 20 }) }));
    expect(sc.total).toBe(65); expect(sc.passed).toBe(true);
    expect(await fc(R("score_rec_assessment", A(U.admin, { p_assessment_id: as1.assessment_id, p_scores: JSON.stringify({ theory: 50, practical: 40 }) })))).toBe("P0414");
    await a.move(app, "interview");
  });

  it("a failed assessment blocks the interview unless waived by a different person; configuration can require it", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const c = await a.candidate(); const app = await a.apply(post, c);
    await a.move(app, "screening"); await a.move(app, "shortlisted");
    const t = await R("save_rec_assessment_template", A(U.admin, { p_code: `AT${nextN()}`, p_kind: "written_test", p_criteria: JSON.stringify([{ key: "paper", title: "Paper", max: 100 }]), p_max_score: 100, p_pass_score: 60 }));
    await R("approve_rec_assessment_template", A(U.principal, { p_template_id: t.template_id }));
    const as1 = await R("assign_rec_assessment", A(U.admin, { p_application_id: app, p_template_id: t.template_id, p_due_at: null }));
    await R("score_rec_assessment", A(U.admin, { p_assessment_id: as1.assessment_id, p_scores: JSON.stringify({ paper: 30 }) }));
    expect(await fc(a.move(app, "interview"))).toBe("P0422");
    const req2 = await a.requisition(); const post2 = await a.posting(req2); const c2 = await a.candidate(); const app2 = await a.apply(post2, c2);
    await a.move(app2, "screening"); await a.move(app2, "shortlisted");
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ require_assessment: true }) }));
    expect(await fc(a.move(app2, "interview"))).toBe("P0422");
    const tpl = await a.scorecardTemplate();
    expect(await fc(a.schedule(app2, tpl))).toBe("P0422");
    const as2 = await R("assign_rec_assessment", A(U.admin, { p_application_id: app2, p_template_id: t.template_id, p_due_at: null }));
    expect(await fc(R("waive_rec_assessment", A(U.admin, { p_assessment_id: as2.assessment_id, p_reason: "Senior hire, test not applicable" })))).toBe("42501");
    await R("waive_rec_assessment", A(U.admin2, { p_assessment_id: as2.assessment_id, p_reason: "Senior hire, test not applicable" }));
    await a.move(app2, "interview");
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ require_assessment: false }) }));
  });
});

describe("interviews, panels and scorecards", () => {
  it("schedules a panel, blocks clashes and the referrer, honours the configured panel size and keeps one live round", async () => {
    const req = await a.requisition(); const post = await a.posting(req);
    const c = await a.candidate({ referrer: U.referrer }); const app = await a.apply(post, c);
    await a.move(app, "screening"); await a.move(app, "shortlisted");
    const tpl = await a.scorecardTemplate();
    expect(await fc(a.schedule(app, tpl, [U.referrer, U.t1]))).toBe("42501");
    expect(await fc(a.schedule(app, tpl, [U.parent]))).toBe("22023");
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ min_panel_size: 2 }) }));
    expect(await fc(a.schedule(app, tpl, [U.t1]))).toBe("22023");
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ min_panel_size: 1 }) }));
    const i1 = await a.schedule(app, tpl, [U.t1, U.t2], 48);
    expect(i1.round).toBe(1);
    expect(await fc(a.schedule(app, tpl, [U.t3], 72))).toBe("P0409");                       // one scheduled interview at a time
    const c2 = await a.candidate(); const app2 = await a.apply(post, c2);
    await a.move(app2, "screening"); await a.move(app2, "shortlisted");
    expect(await fc(a.schedule(app2, tpl, [U.t1], 48))).toBe("P0409");                      // t1 is already booked at that time
    const i2 = await a.schedule(app2, tpl, [U.t1], 72);
    expect(i2.status).toBe("scheduled");
    const re = await q<{ version: number }>(`select version from public.rec_interviews where id = $1`, [i1.interview_id]);
    expect(await fc(R("reschedule_rec_interview", A(U.admin, { p_interview_id: i1.interview_id, p_starts_at: iso(3), p_ends_at: iso(3.04), p_reason: "Panel member unavailable", p_expected_version: re[0]!.version + 9 })))).toBe("P0409");
    expect(await fc(R("reschedule_rec_interview", A(U.admin, { p_interview_id: i1.interview_id, p_starts_at: new Date(Date.now() + 72 * 3_600_000).toISOString(), p_ends_at: new Date(Date.now() + 73 * 3_600_000).toISOString(), p_reason: "Move onto a clash", p_expected_version: re[0]!.version })))).toBe("P0409");
    const ok = await R("reschedule_rec_interview", A(U.admin, { p_interview_id: i1.interview_id, p_starts_at: iso(4), p_ends_at: new Date(Date.now() + 4 * 86_400_000 + 3_600_000).toISOString(), p_reason: "Panel member unavailable", p_expected_version: re[0]!.version }));
    expect(ok.version).toBe(re[0]!.version + 1);
    expect((await R("cancel_rec_interview", A(U.admin, { p_interview_id: i2.interview_id, p_kind: "cancelled", p_reason: "Candidate asked to postpone" }))).status).toBe("cancelled");
    expect((await R("cancel_rec_interview", A(U.admin, { p_interview_id: i2.interview_id, p_kind: "cancelled", p_reason: "Candidate asked to postpone" }))).replayed).toBe(true);
    expect((await q(`select 1 from public.rec_outbox where application_id = $1 and template_key = 'interview_invited'`, [app]))).toHaveLength(1);
  });

  it("scorecards: only panelists score, scores are range-checked, immutable and blind until the panelist has submitted", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const c = await a.candidate(); const app = await a.apply(post, c);
    await a.move(app, "screening"); await a.move(app, "shortlisted");
    const s = await a.schedule(app, await a.scorecardTemplate());
    expect(await fc(a.score(s.interview_id, U.t1))).toBe("P0422");                          // not started
    await a.startNow(s.interview_id);
    expect(await fc(a.score(s.interview_id, U.t3))).toBe("42501");                          // not on the panel
    expect(await fc(a.score(s.interview_id, U.t1, 11, 5))).toBe("22003");
    expect(await fc(R("submit_rec_scorecard", A(U.t1, { p_interview_id: s.interview_id, p_scores: JSON.stringify({ subject_knowledge: 5 }), p_recommendation: "yes", p_comments: null })))).toBe("22023");
    await a.score(s.interview_id, U.t1, 9, 9, "strong_yes");
    expect((await a.score(s.interview_id, U.t1, 1, 1, "strong_no")).replayed).toBe(true);
    await expect(db.query(`update public.rec_scorecards set total = 0`)).rejects.toMatchObject({ code: "P0414" });
    // t2 has not submitted: colleague scores stay hidden; after submitting they appear
    const before = await R("panel_view_rec_application", A(U.t2, { p_interview_id: s.interview_id }));
    expect(before.scorecards).toEqual([]); expect(before.own_scorecard_submitted).toBe(false);
    expect(before.email).toBeUndefined(); expect(before.full_name).toBeUndefined();
    expect(await fc(R("complete_rec_interview", A(U.admin, { p_interview_id: s.interview_id })))).toBe("P0422");   // t2 still owes a scorecard
    await a.score(s.interview_id, U.t2, 7, 7, "yes");
    const after = await R("panel_view_rec_application", A(U.t2, { p_interview_id: s.interview_id }));
    expect(after.scorecards).toHaveLength(2);
    expect(await fc(R("panel_view_rec_application", A(U.t3, { p_interview_id: s.interview_id })))).toBe("P0404");
    const done = await R("complete_rec_interview", A(U.admin, { p_interview_id: s.interview_id }));
    expect(Number(done.average)).toBe(16); expect(done.yes).toBe(2);
    expect((await q(`select 1 from public.rec_candidate_access_log where access_kind = 'panel_view' and actor_user_id = $1`, [U.t2])).length).toBeGreaterThan(0);
  });

  it("a panelist who declares a conflict is excused from scoring", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const c = await a.candidate(); const app = await a.apply(post, c);
    await a.move(app, "screening"); await a.move(app, "shortlisted");
    const s = await a.schedule(app, await a.scorecardTemplate());
    expect((await R("respond_rec_panel", A(U.t2, { p_interview_id: s.interview_id, p_response: "accepted", p_conflict: true }))).status).toBe("declined");
    await a.startNow(s.interview_id);
    expect(await fc(a.score(s.interview_id, U.t2))).toBe("42501");
    await a.score(s.interview_id, U.t1);
    expect((await R("complete_rec_interview", A(U.admin, { p_interview_id: s.interview_id }))).status).toBe("completed");
  });

  it("unused helper keeps dateIn exercised", () => { expect(dateIn(1)).toMatch(/^\d{4}-\d{2}-\d{2}$/); });
});
