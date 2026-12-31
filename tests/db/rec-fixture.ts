/**
 * Synthetic Module 14 fixture. It talks to the database through an executor so the same flows run on PGlite (single connection)
 * and on a real PostgreSQL server (separate connections, for the concurrency tests). Synthetic data only; no real person, school or contact detail.
 */
export interface Exec {
  q<T = Record<string, unknown>>(sql: string, p?: unknown[]): Promise<T[]>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  R<T = Record<string, any>>(fn: string, args: Record<string, unknown>): Promise<T>;
}

export const TA = "00000000-0000-4000-8000-0000000014a1";
export const TB = "00000000-0000-4000-8000-0000000014b1";
export const U = {
  principal: "10000000-0000-4000-8000-0000000014a1", principal2: "10000000-0000-4000-8000-0000000014a2",
  admin: "10000000-0000-4000-8000-0000000014a3", admin2: "10000000-0000-4000-8000-0000000014a4",
  t1: "10000000-0000-4000-8000-0000000014d1", t2: "10000000-0000-4000-8000-0000000014d2", t3: "10000000-0000-4000-8000-0000000014d3",
  parent: "10000000-0000-4000-8000-0000000014c1", principalB: "10000000-0000-4000-8000-0000000014b1", adminB: "10000000-0000-4000-8000-0000000014b2",
  referrer: "10000000-0000-4000-8000-0000000014f1",
};

export async function seedRec(x: Exec) {
  await x.q(`insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")} on conflict do nothing`);
  await x.q(`insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B')`);
  await x.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ('${TA}', '${U.principal}', 'principal', 'active'), ('${TA}', '${U.principal2}', 'principal', 'active'), ('${TA}', '${U.admin}', 'admin_staff', 'active'), ('${TA}', '${U.admin2}', 'admin_staff', 'active'),
    ('${TA}', '${U.t1}', 'teacher', 'active'), ('${TA}', '${U.t2}', 'teacher', 'active'), ('${TA}', '${U.t3}', 'teacher', 'active'), ('${TA}', '${U.referrer}', 'teacher', 'active'),
    ('${TA}', '${U.parent}', 'parent', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'), ('${TB}', '${U.adminB}', 'admin_staff', 'active')`);
}

const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const dateIn = (days: number) => iso(days).slice(0, 10);
export { iso, dateIn };
let seq = 0;
let slot = 0;
export const nextN = () => ++seq;
export const hex = (n: number) => n.toString(16).padStart(64, "0");

export const FORM_FIELDS = [
  { key: "cover", label: "Cover note", type: "text", required: true },
  { key: "subject", label: "Subject", type: "choice", options: ["math", "science"] },
];
export const CRITERIA = [{ key: "subject_knowledge", title: "Subject knowledge", max: 10 }, { key: "communication", title: "Communication", max: 10 }];
export const COMPONENTS = [{ code: "basic", annual_paise: 40_000_000 }, { code: "allowance", annual_paise: 10_000_000 }];

export function api(x: Exec) {
  const R = x.R;
  const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
  const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await x.q<T>(sql, p))[0]!;
  const api = {
    A, one,
    async requisition(o: { headcount?: number; plan?: string | null; dept?: string; desig?: string; min?: number; max?: number } = {}) {
      const c = await R("create_rec_requisition", A(U.admin, { p_plan_id: o.plan ?? null, p_department: o.dept ?? "Science", p_designation: o.desig ?? "PGT Physics", p_staff_category: "teaching", p_employment_type: "full_time", p_campus_ref: null,
        p_headcount: o.headcount ?? 1, p_salary_min_paise: o.min ?? null, p_salary_max_paise: o.max ?? null, p_justification: "Replacement for a retiring teacher", p_target_join_date: dateIn(90) }));
      await R("submit_rec_requisition", A(U.admin, { p_requisition_id: c.requisition_id }));
      await R("decide_rec_requisition", A(U.principal, { p_requisition_id: c.requisition_id, p_decision: "approve", p_note: "Approved for hiring" }));
      return c.requisition_id as string;
    },
    async approvedJd() {
      const code = `JD${nextN()}`;
      const j = await R("save_rec_job_description", A(U.admin, { p_code: code, p_title: "Physics teacher", p_summary: "Teach senior physics.", p_responsibilities: JSON.stringify(["Plan lessons"]), p_qualifications: JSON.stringify(["M.Sc Physics"]) }));
      await R("approve_rec_job_description", A(U.principal, { p_jd_id: j.jd_id }));
      return j.jd_id as string;
    },
    async approvedForm() {
      const f = await R("save_rec_application_form", A(U.admin, { p_code: `FORM${nextN()}`, p_fields: JSON.stringify(FORM_FIELDS) }));
      await R("approve_rec_application_form", A(U.principal, { p_form_id: f.form_id }));
      return f.form_id as string;
    },
    async posting(req: string, o: { vacancies?: number; opens?: string; closes?: string; publish?: boolean } = {}) {
      const p = await R("create_rec_posting", A(U.admin, { p_requisition_id: req, p_jd_id: await api.approvedJd(), p_form_id: await api.approvedForm(), p_channel: "internal", p_public_slug: null,
        p_vacancies: o.vacancies ?? 1, p_opens_at: o.opens ?? iso(-1), p_closes_at: o.closes ?? iso(30) }));
      if (o.publish !== false) await R("publish_rec_posting", A(U.admin, { p_posting_id: p.posting_id }));
      return p.posting_id as string;
    },
    async candidate(o: { email?: string; talentPool?: boolean; experience?: number; qualification?: string; referrer?: string } = {}) {
      const n = nextN();
      const c = await R("register_rec_candidate", A(U.admin, { p_full_name: `Test Candidate ${n}`, p_email: o.email ?? `candidate${n}@example.test`, p_phone: `+9190000${String(10000 + n)}`, p_qualification: o.qualification ?? "M.Sc Physics",
        p_experience_years: o.experience ?? 4, p_source: "direct", p_referrer_user_id: o.referrer ?? null, p_notice_version: "v1", p_consent_processing: true, p_consent_talent_pool: o.talentPool ?? false, p_consent_evidence: "synthetic test consent" }));
      return c.candidate_id as string;
    },
    async apply(posting: string, cand: string, key?: string, answers: Record<string, unknown> = { cover: "I would like to teach.", subject: "science" }) {
      const a = await R("submit_rec_application", A(U.admin, { p_posting_id: posting, p_candidate_id: cand, p_answers: JSON.stringify(answers), p_idempotency_key: key ?? `apply-key-${nextN()}-${cand.slice(0, 8)}` }));
      return a.application_id as string;
    },
    async move(app: string, to: string, extra: Record<string, unknown> = {}) { return R("move_rec_application", A(U.admin, { p_application_id: app, p_to_stage: to, p_reason: null, p_reason_code: null, p_expected_version: null, ...extra })); },
    async scorecardTemplate() {
      const t = await R("save_rec_scorecard_template", A(U.admin, { p_code: `SC${nextN()}`, p_criteria: JSON.stringify(CRITERIA) }));
      await R("approve_rec_scorecard_template", A(U.principal, { p_template_id: t.template_id }));
      return t.template_id as string;
    },
    async schedule(app: string, tpl: string, panel: string[] = [U.t1, U.t2], startsInHours = 25 + 2 * ++slot) {
      const s = new Date(Date.now() + startsInHours * 3_600_000);
      return R("schedule_rec_interview", A(U.admin, { p_application_id: app, p_template_id: tpl, p_mode: "in_person", p_starts_at: s.toISOString(), p_ends_at: new Date(s.getTime() + 3_600_000).toISOString(), p_location_ref: null, p_panel: JSON.stringify(panel.map((u) => ({ user_id: u, role: "member" }))) }));
    },
    async startNow(interview: string) { await x.q(`update public.rec_interviews set starts_at = now() - interval '3 hours', ends_at = now() - interval '2 hours' where id = $1`, [interview]); },
    async score(interview: string, user: string, a = 8, b = 7, rec = "yes") { return R("submit_rec_scorecard", A(user, { p_interview_id: interview, p_scores: JSON.stringify({ subject_knowledge: a, communication: b }), p_recommendation: rec, p_comments: "Synthetic feedback" })); },
    /** shortlisted -> interview done with two scorecards. Returns the interview id. */
    async interviewed(app: string, tpl?: string) {
      await api.move(app, "screening"); await api.move(app, "shortlisted");
      const s = await api.schedule(app, tpl ?? (await api.scorecardTemplate()));
      await api.startNow(s.interview_id);
      await api.score(s.interview_id, U.t1); await api.score(s.interview_id, U.t2, 6, 9, "strong_yes");
      await R("complete_rec_interview", A(U.admin, { p_interview_id: s.interview_id }));
      return s.interview_id as string;
    },
    async offer(app: string, o: { joining?: string; components?: unknown[] } = {}) { return R("create_rec_offer", A(U.admin, { p_application_id: app, p_components: JSON.stringify(o.components ?? COMPONENTS), p_designation: "PGT Physics", p_joining_date: o.joining ?? dateIn(45) })); },
    async approveOffer(offer: string) { return R("decide_rec_offer", A(U.principal, { p_offer_id: offer, p_decision: "approve", p_note: "Within approved budget" })); },
    async release(offer: string, n = nextN() + 100000) { const h = hex(n); await R("release_rec_offer", A(U.admin, { p_offer_id: offer, p_token_sha256: h, p_letter_ref: null })); return h; },
    async grant(cand: string, purpose: string) { await R("record_rec_consent", A(U.admin, { p_candidate_id: cand, p_purpose: purpose, p_granted: true, p_notice_version: "v1", p_evidence: "synthetic" })); },
    /** applied -> offer accepted (stage verification), via the staff-recorded path. */
    async accepted(app: string, cand: string, o: { joining?: string } = {}) {
      await api.interviewed(app);
      const of = await api.offer(app, o); await api.approveOffer(of.offer_id); await api.release(of.offer_id);
      await R("record_rec_offer_response", A(U.admin2, { p_offer_id: of.offer_id, p_decision: "accept", p_evidence: "Signed copy received at the office" }));
      void cand; return of.offer_id as string;
    },
    async verified(app: string, cand: string) {
      await api.grant(cand, "background_check");
      const checks = await x.q<{ id: string }>(`select id from public.rec_verification_checks where application_id = $1`, [app]);
      for (const c of checks) await R("record_rec_verification", A(U.admin, { p_check_id: c.id, p_result: "clear", p_summary: "Verified against the original", p_vendor_ref: null }));
      return R("complete_rec_verification", A(U.admin, { p_application_id: app }));
    },
    async joiningReady(app: string, cand: string) {
      const items = await x.q<{ item_code: string }>(`select item_code from public.rec_joining_items where application_id = $1`, [app]);
      for (const [i, it] of items.entries()) {
        const d = await R("add_rec_candidate_document", A(U.admin, { p_candidate_id: cand, p_application_id: app, p_doc_type: "id_proof", p_storage_key: `recruitment/${TA}/${cand}/doc-${nextN()}-${i}`, p_sha256: hex(nextN() + 5000), p_mime_type: "application/pdf", p_size_bytes: 1024, p_uploaded_via: "staff" }));
        await R("review_rec_candidate_document", A(U.admin, { p_document_id: d.document_id, p_decision: "accepted" }));
        await R("update_rec_joining_item", A(U.admin, { p_application_id: app, p_item_code: it.item_code, p_status: "verified", p_document_id: d.document_id, p_note: null }));
      }
      return R("mark_rec_joining_ready", A(U.admin, { p_application_id: app }));
    },
    async handoffApproved(app: string) {
      const h = await R("request_rec_onboarding_handoff", A(U.admin, { p_application_id: app }));
      await R("decide_rec_handoff", A(U.principal, { p_handoff_id: h.handoff_id, p_decision: "approve", p_note: "Documents complete" }));
      return h as { handoff_id: string; code: string; idempotency_key: string };
    },
    /** Straight through to an approved handoff for one new candidate. */
    async fullHire(opts: { req?: string; posting?: string } = {}) {
      const req = opts.req ?? (await api.requisition());
      const posting = opts.posting ?? (await api.posting(req));
      const cand = await api.candidate();
      const app = await api.apply(posting, cand);
      const offer = await api.accepted(app, cand);
      await api.verified(app, cand);
      await api.joiningReady(app, cand);
      const h = await api.handoffApproved(app);
      return { req, posting, cand, app, offer, handoff: h.handoff_id, key: h.idempotency_key };
    },
  };
  return api;
}
