import { createScope } from "@/lib/modules/scope";
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import type { ServerPortalSession } from "@/lib/portal/serverSession";
import {
  mapFeeReceipt, mapPayslip, mapReportCard, mapTransferCertificate, mayPrint, type PrintRelation, type PrintType, type TenantPrintInfo,
} from "./documents";
import type { FeeReceiptData, ReportCardData, StaffPayslipData, TransferCertificateData } from "@/components/print/types";

export type PrintDocument =
  | { type: "fee-receipt"; data: FeeReceiptData } | { type: "report-card"; data: ReportCardData }
  | { type: "transfer-certificate"; data: TransferCertificateData } | { type: "payslip"; data: StaffPayslipData };

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Loads one printable document for the signed-in person, or null. Every query is pinned to the session's school, so another school's id
 * is simply not found; ownership (guardian, the student, the staff member, the section's teacher) is read from the database.
 * Null means 404 for "missing", "not yours" and "not ready" alike.
 */
export async function loadPrintDocument(type: PrintType, id: string, s: ServerPortalSession): Promise<PrintDocument | null> {
  if (!UUID.test(id)) return null;
  const db = createAdminClient();
  const tenant = await supabaseTenantStore.findTenantById(s.tenantId);
  if (!tenant) return null;
  const t: TenantPrintInfo = { name: tenant.name, brandConfig: tenant.brandConfig };
  const T = s.tenantId;

  const relationFor = async (studentId: string | null, sectionId: string | null = null, staffId: string | null = null): Promise<PrintRelation> => {
    const rel: PrintRelation = { guardianOfStudent: false, isTheStudent: false, isTheStaffMember: false, teachesSection: false };
    if (studentId) {
      const [wards, st] = await Promise.all([
        // Module 4 decides, by what the document shows; a suspended or restricted link prints nothing
        s.role === "parent" ? createScope(db).studentIdsFor({ tenantId: T, userId: s.userId, role: s.role }, type === "fee-receipt" ? "fees" : type === "report-card" ? "report_cards" : "basic") : Promise.resolve([] as string[]),
        db.from("students").select("id").eq("tenant_id", T).eq("id", studentId).eq("user_id", s.userId).maybeSingle(),
      ]);
      rel.guardianOfStudent = wards.includes(studentId);
      rel.isTheStudent = Boolean(st.data);
    }
    if (sectionId && s.role === "teacher") {
      const me = (await db.from("staff_profiles").select("id").eq("tenant_id", T).eq("user_id", s.userId).maybeSingle()).data as Row | null;
      if (me) rel.teachesSection = ((await db.from("teacher_assignments").select("id").eq("tenant_id", T).eq("staff_id", me.id).eq("section_id", sectionId)).data ?? []).length > 0;
    }
    if (staffId) rel.isTheStaffMember = Boolean((await db.from("staff_profiles").select("id").eq("tenant_id", T).eq("id", staffId).eq("user_id", s.userId).maybeSingle()).data);
    return rel;
  };

  /** S13: staff print a student's document only for students at their own campuses (all campuses when school-wide). A parent or student is limited by relationFor instead. */
  const staffScopeOk = async (studentId: string | null): Promise<boolean> => {
    if (!studentId || s.role === "parent" || s.role === "student") return true;
    const { data, error } = await db.rpc("sis_student_in_scope_v1", { p_tenant_id: T, p_actor_id: s.userId, p_student_id: studentId });
    return !error && data === true;
  };

  if (type === "fee-receipt") {
    const p = (await db.from("fee_payments").select("id, student_id, amount_paise, method, status, provider_txn_id, received_at, created_at").eq("tenant_id", T).eq("id", id).maybeSingle()).data as Row | null;
    if (!p) return null;
    if (!(await staffScopeOk(p.student_id)) || !mayPrint(type, s.role, await relationFor(p.student_id), { status: p.status })) return null;
    const [stu, allocs] = await Promise.all([
      db.from("students").select("full_name, admission_no, class_label").eq("tenant_id", T).eq("id", p.student_id).maybeSingle(),
      db.from("fee_payment_allocations").select("invoice_id, amount_paise").eq("tenant_id", T).eq("payment_id", id),
    ]);
    if (!stu.data) return null;
    const invIds = (allocs.data ?? []).map((a: Row) => a.invoice_id as string);
    const invs = invIds.length ? ((await db.from("student_invoices").select("id, invoice_no, period_label, balance_paise").eq("tenant_id", T).in("id", invIds)).data ?? []) as Row[] : [];
    const by = new Map(invs.map((i) => [i.id as string, i]));
    const balance = invs.length ? invs.reduce((n, i) => n + Number(i.balance_paise ?? 0), 0) : null;
    return { type, data: mapFeeReceipt(t, { payment: p as never, student: stu.data as never, balanceDuePaise: balance, academicSession: null,
      invoices: (allocs.data ?? []).map((a: Row) => ({ invoice_no: by.get(a.invoice_id)?.invoice_no ?? "", period_label: by.get(a.invoice_id)?.period_label ?? "", amount_paise: Number(a.amount_paise) })) }) };
  }

  if (type === "report-card") {
    // Prefer canonical Module 10 immutable report_card_versions first; fall back read-only to legacy 026 report_cards.
    const cv = (await db.from("report_card_versions")
      .select("id, student_id, section_id, exam_term_id, academic_session_id, status, verification_code, published_at, academic_snapshot_json, report_card_json")
      .eq("tenant_id", T).eq("id", id).maybeSingle()).data as Row | null;
    if (cv) {
      if (!mayPrint(type, s.role, await relationFor(cv.student_id, cv.section_id), { status: cv.status })) return null;
      const rcJson = (cv.report_card_json ?? {}) as Row;
      const acad = (cv.academic_snapshot_json ?? {}) as Row;
      const subjectIds = ((rcJson.subjects ?? []) as Row[]).map((x) => x.subject_id as string);
      const [stu, subs] = await Promise.all([
        db.from("students").select("full_name, admission_no").eq("tenant_id", T).eq("id", cv.student_id).maybeSingle(),
        subjectIds.length ? db.from("subjects").select("id, name").eq("tenant_id", T).in("id", subjectIds) : Promise.resolve({ data: [] }),
      ]);
      if (!stu.data) return null;
      return {
        type,
        data: mapReportCard(t, {
          card: {
            id: String(cv.id),
            status: String(cv.status),
            verification_code: (cv.verification_code as string | null) ?? null,
            published_at: (cv.published_at as string | null) ?? null,
            overall_pct: rcJson.overall_pct === null || rcJson.overall_pct === undefined ? null : Number(rcJson.overall_pct),
            overall_grade: (rcJson.overall_grade as string | null) ?? null,
            result_status: (rcJson.result_status as string | null) ?? null,
            snapshot_json: rcJson,
          },
          student: stu.data as never,
          className: (acad.class_name as string | null) ?? null,
          sectionName: (acad.section_name as string | null) ?? null,
          termName: (acad.term_name as string) || "Examination",
          academicSession: (acad.academic_session as string | null) ?? null,
          subjectNames: Object.fromEntries(((subs.data ?? []) as Row[]).map((x) => [x.id as string, x.name as string])),
        }),
      };
    }

    const c = (await db.from("report_cards").select("id, student_id, section_id, exam_term_id, academic_session_id, status, verification_code, published_at, overall_pct, overall_grade, result_status, snapshot_json").eq("tenant_id", T).eq("id", id).maybeSingle()).data as Row | null;
    if (!c) return null;
    if (!(await staffScopeOk(c.student_id)) || !mayPrint(type, s.role, await relationFor(c.student_id, c.section_id), { status: c.status })) return null;
    const subjectIds = ((c.snapshot_json?.subjects ?? []) as Row[]).map((x) => x.subject_id as string);
    const [stu, term, sess, sec, subs] = await Promise.all([
      db.from("students").select("full_name, admission_no").eq("tenant_id", T).eq("id", c.student_id).maybeSingle(),
      db.from("exam_terms").select("name").eq("tenant_id", T).eq("id", c.exam_term_id).maybeSingle(),
      db.from("academic_sessions").select("name").eq("tenant_id", T).eq("id", c.academic_session_id).maybeSingle(),
      db.from("sections").select("name, class_id").eq("tenant_id", T).eq("id", c.section_id).maybeSingle(),
      subjectIds.length ? db.from("subjects").select("id, name").eq("tenant_id", T).in("id", subjectIds) : Promise.resolve({ data: [] }),
    ]);
    if (!stu.data) return null;
    const cls = sec.data ? (await db.from("classes").select("name").eq("tenant_id", T).eq("id", (sec.data as Row).class_id).maybeSingle()).data as Row | null : null;
    return { type, data: mapReportCard(t, { card: c as never, student: stu.data as never, className: (cls?.name as string) ?? null, sectionName: ((sec.data as Row | null)?.name as string) ?? null,
      termName: ((term.data as Row | null)?.name as string) ?? "Examination", academicSession: ((sess.data as Row | null)?.name as string) ?? null,
      subjectNames: Object.fromEntries(((subs.data ?? []) as Row[]).map((x) => [x.id as string, x.name as string])) }) };
  }

  if (type === "transfer-certificate") {
    const c = (await db.from("issued_certificates").select("id, certificate_type, status, serial_no, verification_code, issued_at, student_ref_id, recipient_snapshot_json").eq("tenant_id", T).eq("id", id).eq("certificate_type", "tc").maybeSingle()).data as Row | null;
    if (!c) return null;
    if (!(await staffScopeOk(c.student_ref_id)) || !mayPrint(type, s.role, await relationFor(c.student_ref_id), { status: c.status })) return null;
    return { type, data: mapTransferCertificate(t, { cert: c as never }) };
  }

  const slip = (await db.from("payroll_slips").select("id, payroll_run_id, staff_id, working_days, paid_days, lop_days, earnings_json, deductions_json, gross_paise, total_deductions_paise, net_pay_paise").eq("tenant_id", T).eq("id", id).maybeSingle()).data as Row | null;
  if (!slip) return null;
  const run = (await db.from("payroll_runs").select("pay_year, pay_month, status").eq("tenant_id", T).eq("id", slip.payroll_run_id).maybeSingle()).data as Row | null;
  if (!run || !mayPrint("payslip", s.role, await relationFor(null, null, slip.staff_id), { status: run.status })) return null;
  const staff = (await db.from("staff_profiles").select("full_name, employee_code, designation, department, joining_date").eq("tenant_id", T).eq("id", slip.staff_id).maybeSingle()).data as Row | null;
  if (!staff) return null;
  return { type: "payslip", data: mapPayslip(t, { slip: slip as never, run: run as never, staff: staff as never }) };
}
