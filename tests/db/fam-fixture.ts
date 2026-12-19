/**
 * Synthetic Module 4 fixture. It talks to the database through an executor so the same flows run on PGlite (single connection) and on a real
 * PostgreSQL server (separate connections, for the concurrency tests). Synthetic data only: no real person, school, child or contact detail.
 */
export interface Exec {
  q<T = Record<string, unknown>>(sql: string, p?: unknown[]): Promise<T[]>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  R<T = Record<string, any>>(fn: string, args: Record<string, unknown>): Promise<T>;
}

export const TA = "00000000-0000-4000-8000-0000000004a1";
export const TB = "00000000-0000-4000-8000-0000000004b1";
export const U = {
  principal: "10000000-0000-4000-8000-0000000004a1", principal2: "10000000-0000-4000-8000-0000000004a2",
  admin: "10000000-0000-4000-8000-0000000004a3", admin2: "10000000-0000-4000-8000-0000000004a4",
  teacher: "10000000-0000-4000-8000-0000000004d1",
  p1: "10000000-0000-4000-8000-0000000004c1", p2: "10000000-0000-4000-8000-0000000004c2", p3: "10000000-0000-4000-8000-0000000004c3", p4: "10000000-0000-4000-8000-0000000004c4",
  p5: "10000000-0000-4000-8000-0000000004c5", p6: "10000000-0000-4000-8000-0000000004c6", p7: "10000000-0000-4000-8000-0000000004c7", p8: "10000000-0000-4000-8000-0000000004c8", p9: "10000000-0000-4000-8000-0000000004ca", p10: "10000000-0000-4000-8000-0000000004cb",
  stranger: "10000000-0000-4000-8000-0000000004c9", principalB: "10000000-0000-4000-8000-0000000004b1", adminB: "10000000-0000-4000-8000-0000000004b2", parentB: "10000000-0000-4000-8000-0000000004b3",
};
export const STUDENTS = ["20000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000002", "20000000-0000-4000-8000-000000000003", "20000000-0000-4000-8000-000000000004"];
export const STUDENT_B = "20000000-0000-4000-8000-0000000000b1";

export async function seedFam(x: Exec) {
  await x.q(`insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")} on conflict do nothing`);
  await x.q(`insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B')`);
  await x.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ('${TA}', '${U.principal}', 'principal', 'active'), ('${TA}', '${U.principal2}', 'principal', 'active'), ('${TA}', '${U.admin}', 'admin_staff', 'active'), ('${TA}', '${U.admin2}', 'admin_staff', 'active'),
    ('${TA}', '${U.teacher}', 'teacher', 'active'),
    ('${TA}', '${U.p1}', 'parent', 'active'), ('${TA}', '${U.p2}', 'parent', 'active'), ('${TA}', '${U.p3}', 'parent', 'active'), ('${TA}', '${U.p4}', 'parent', 'active'), ('${TA}', '${U.stranger}', 'parent', 'active'), ('${TA}', '${U.p5}', 'parent', 'active'), ('${TA}', '${U.p6}', 'parent', 'active'), ('${TA}', '${U.p7}', 'parent', 'active'), ('${TA}', '${U.p8}', 'parent', 'active'), ('${TA}', '${U.p9}', 'parent', 'active'), ('${TA}', '${U.p10}', 'parent', 'active'),
    ('${TB}', '${U.principalB}', 'principal', 'active'), ('${TB}', '${U.adminB}', 'admin_staff', 'active'), ('${TB}', '${U.parentB}', 'parent', 'active')`);
  await x.q(`insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) values
    ('${STUDENTS[0]}', '${TA}', 'A-001', 'Synthetic Child One', '5', 'active'), ('${STUDENTS[1]}', '${TA}', 'A-002', 'Synthetic Child Two', '7', 'active'),
    ('${STUDENTS[2]}', '${TA}', 'A-003', 'Synthetic Child Three', '3', 'active'), ('${STUDENTS[3]}', '${TA}', 'A-004', 'Synthetic Child Four', '9', 'active'),
    ('${STUDENT_B}', '${TB}', 'B-001', 'Synthetic Child B', '5', 'active')`);
}

export const hex = (n: number) => n.toString(16).padStart(64, "0");
const dayIn = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
export { dayIn };
let seq = 0;
export const nextN = () => ++seq;

export function api(x: Exec) {
  const R = x.R;
  const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
  const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await x.q<T>(sql, p))[0]!;
  const f = {
    A, one,
    /** A guardian with a unique synthetic phone; optionally bound to a parent account. */
    async guardian(name: string, o: { user?: string; email?: string } = {}) {
      const n = nextN();
      const g = await R("create_fam_guardian", A(U.admin, { p_full_name: name, p_phone: `+9198${String(10_000_000 + n).padStart(8, "0")}`, p_email: o.email ?? null, p_occupation: null }));
      if (o.user) await R("bind_guardian_user", A(U.principal, { p_guardian_id: g.guardian_id, p_user_id: o.user, p_proof_note: "Checked school ID card in person" }));
      return g.guardian_id as string;
    },
    /** Requested by admin, verified by a different person: the full relationship workflow. */
    async link(student: string, guardian: string, rel = "father", o: { primary?: boolean } = {}) {
      const l = await R("request_guardian_link", A(U.admin, { p_student_id: student, p_guardian_id: guardian, p_relationship: rel }));
      await R("decide_guardian_link", A(U.principal, { p_link_id: l.link_id, p_decision: "approve", p_note: "Checked the admission record" }));
      if (o.primary) await R("set_guardian_designation", A(U.principal, { p_link_id: l.link_id, p_designation: "primary", p_replace: true }));
      return l.link_id as string;
    },
    authorize: (user: string, student: string, category: string) => R("authorize_guardian_access", A(user, { p_student_id: student, p_category: category, p_purpose: "view in the parent portal" })),
    async custody(student: string, guardian: string, kind: string, o: { categories?: string[]; blocksEmergency?: boolean; from?: number; to?: number | null; activate?: boolean } = {}) {
      const c = await R("create_fam_custody_order", A(U.principal, { p_student_id: student, p_order_kind: "court_order", p_order_ref: `CASE-${nextN()}`, p_issued_by: "Synthetic Family Court", p_effective_from: dayIn(o.from ?? -1),
        p_effective_to: o.to === null ? null : dayIn(o.to ?? 365), p_document_ref: null, p_summary: "Synthetic order for tests", p_supersedes_id: null }));
      await R("add_fam_restriction", A(U.principal, { p_order_id: c.order_id, p_guardian_id: guardian, p_kind: kind, p_categories: o.categories ?? [], p_blocks_emergency: o.blocksEmergency ?? false, p_note: null }));
      if (o.activate !== false) await R("activate_fam_custody_order", A(U.principal2, { p_order_id: c.order_id }));
      return c.order_id as string;
    },
    async notice(purpose: string, o: { scope?: "standing" | "event"; days?: number | null } = {}) {
      const n = await R("create_fam_consent_notice", A(U.admin, { p_purpose: purpose, p_title: `Consent for ${purpose}`, p_summary: "Synthetic consent wording for tests.", p_text_sha256: hex(nextN()), p_scope_kind: o.scope ?? "standing", p_validity_days: o.days ?? null }));
      await R("publish_fam_consent_notice", A(U.principal, { p_notice_id: n.notice_id }));
      return n.notice_id as string;
    },
  };
  return f;
}
