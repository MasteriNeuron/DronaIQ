import type { FeePaymentMethod, FeePaymentStatus, FeeReceiptData, InstitutionMeta, PayslipComponentRow, ReportCardData, ReportCardResultStatus, StaffPayslipData, TransferCertificateData } from "@/components/print/types";

export const PRINT_TYPES = ["fee-receipt", "report-card", "transfer-certificate", "payslip"] as const;
export type PrintType = (typeof PRINT_TYPES)[number];
export const isPrintType = (v: string): v is PrintType => (PRINT_TYPES as readonly string[]).includes(v);

export const printHref = (type: PrintType, id: string) => `/portal/print/${type}/${encodeURIComponent(id)}`;

/** How the signed-in person relates to the document's subject, as established by the database (never by the URL). */
export interface PrintRelation { guardianOfStudent: boolean; isTheStudent: boolean; isTheStaffMember: boolean; teachesSection: boolean }
export interface PrintSubject { status: string }

const OFFICE = new Set(["super_admin", "principal", "admin_staff"]);
const MONEY = new Set(["super_admin", "principal", "admin_staff", "accountant"]);
const PAYROLL = new Set(["super_admin", "principal", "accountant"]);

/**
 * May this person print this document? Drafts are never printable by families; a certificate must be issued; a payslip must be approved
 * for the person it belongs to. The caller turns a "no" into the same 404 as a missing document, so ids cannot be probed.
 */
export function mayPrint(type: PrintType, role: string, rel: PrintRelation, doc: PrintSubject): boolean {
  switch (type) {
    case "fee-receipt":
      return MONEY.has(role) || (role === "parent" && rel.guardianOfStudent) || (role === "student" && rel.isTheStudent);
    case "report-card":
      if (doc.status !== "published") return false;
      return OFFICE.has(role) || (role === "teacher" && rel.teachesSection) || (role === "parent" && rel.guardianOfStudent) || (role === "student" && rel.isTheStudent);
    case "transfer-certificate":
      if (doc.status !== "issued") return false;
      return OFFICE.has(role) || (role === "parent" && rel.guardianOfStudent);
    case "payslip":
      return PAYROLL.has(role) || (rel.isTheStaffMember && ["approved", "locked"].includes(doc.status));
  }
}

const METHODS: Record<string, FeePaymentMethod> = { upi_qr: "upi_qr", upi_autopay: "upi_autopay", cash: "cash", cheque: "cheque", bank_transfer: "bank_transfer", other: "other" };
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

export interface TenantPrintInfo { name: string; brandConfig: Record<string, unknown> }
export function institutionFor(t: TenantPrintInfo): InstitutionMeta {
  const contact = ((t.brandConfig as { contact?: Record<string, unknown> }).contact ?? {}) as Record<string, string | undefined>;
  const site = ((t.brandConfig as { public_site?: Record<string, string | undefined> }).public_site ?? {});
  return { schoolName: t.name, address: contact.address ?? null, phone: contact.phone ?? null, email: contact.email ?? null, affiliationNo: site.affiliationNo ?? null, schoolCode: site.schoolCode ?? null };
}

export interface FeeReceiptSource {
  payment: { id: string; amount_paise: number; method: string; status: string; provider_txn_id: string | null; received_at: string | null; created_at: string };
  student: { full_name: string; admission_no: string; class_label: string | null };
  invoices: Array<{ invoice_no: string; period_label: string; amount_paise: number }>;
  balanceDuePaise: number | null; academicSession: string | null;
}
export function mapFeeReceipt(t: TenantPrintInfo, s: FeeReceiptSource): FeeReceiptData {
  const status: FeePaymentStatus = s.payment.status === "reversed" ? "reversed" : "succeeded";
  return {
    institution: institutionFor(t), receiptNo: `RCT-${s.payment.id.slice(0, 8).toUpperCase()}`, receiptDateIso: s.payment.received_at ?? s.payment.created_at, academicSession: s.academicSession, status,
    student: { studentName: s.student.full_name, admissionNo: s.student.admission_no, className: s.student.class_label },
    items: s.invoices.length ? s.invoices.map((i) => ({ description: `Fee invoice ${i.invoice_no}`, periodLabel: i.period_label, amountPaise: num(i.amount_paise) })) : [{ description: "Fee payment", amountPaise: num(s.payment.amount_paise) }],
    paymentMethod: METHODS[s.payment.method] ?? "other", transactionRef: s.payment.provider_txn_id, totalPaidPaise: num(s.payment.amount_paise), balanceDuePaise: s.balanceDuePaise,
    authorisedSignatoryLabel: "Authorised Signatory", dualCopy: true,
  };
}

export interface ReportCardSource {
  card: { id: string; status: string; verification_code: string | null; published_at: string | null; overall_pct: number | null; overall_grade: string | null; result_status: string | null; snapshot_json: Record<string, unknown> };
  student: { full_name: string; admission_no: string }; className: string | null; sectionName: string | null; termName: string; academicSession: string | null; subjectNames: Record<string, string>;
}
export function mapReportCard(t: TenantPrintInfo, s: ReportCardSource): ReportCardData {
  const subs = (Array.isArray(s.card.snapshot_json.subjects) ? s.card.snapshot_json.subjects : []) as Array<Record<string, unknown>>;
  const status = ["pass", "compartment", "needs_improvement", "promoted", "withheld"].includes(String(s.card.result_status)) ? (s.card.result_status as ReportCardResultStatus) : null;
  return {
    institution: institutionFor(t), boardLabel: "CBSE", academicSession: s.academicSession, examTermName: s.termName, publishedAtIso: s.card.published_at,
    student: { studentName: s.student.full_name, admissionNo: s.student.admission_no, className: s.className, section: s.sectionName },
    overall: { totalObtained: num(s.card.snapshot_json.total_obtained), totalMax: num(s.card.snapshot_json.total_max), percentage: s.card.overall_pct === null ? null : num(s.card.overall_pct), overallGrade: s.card.overall_grade, resultStatus: status },
    subjects: subs.map((x) => ({ subjectName: s.subjectNames[String(x.subject_id)] ?? "Subject", maxMarks: num(x.max_marks), marksObtained: x.total_marks === null || x.total_marks === undefined ? null : num(x.total_marks), grade: (x.grade as string | null) ?? null, attendanceFlag: (x.attendance_flag as string | null) ?? null })),
    verification: s.card.verification_code ? { verificationCode: s.card.verification_code, caption: "Verify this report card with the school using this code." } : null,
  };
}

export interface CertificateSource {
  cert: { id: string; status: string; serial_no: string | null; verification_code: string | null; issued_at: string | null; recipient_snapshot_json: Record<string, unknown> };
}
export function mapTransferCertificate(t: TenantPrintInfo, s: CertificateSource): TransferCertificateData {
  const r = s.cert.recipient_snapshot_json as Record<string, string | undefined>;
  return {
    institution: institutionFor(t), boardLabel: "CBSE", serialNo: s.cert.serial_no, admissionNo: r.admission_no ?? null, pupilName: r.full_name ?? "", motherName: r.mother_name ?? null, fatherOrGuardianName: r.father_name ?? null,
    lastClassStudied: r.class_label ?? null, generalConduct: r.conduct ?? null, reasonForLeaving: r.reason_for_leaving ?? null, dateOfIssueIso: s.cert.issued_at,
    verification: s.cert.verification_code ? { verificationCode: s.cert.verification_code } : null,
  };
}

export interface PayslipSource {
  slip: { id: string; working_days: number; paid_days: number; lop_days: number; earnings_json: Record<string, unknown>; deductions_json: Record<string, unknown>; gross_paise: number; total_deductions_paise: number; net_pay_paise: number };
  run: { pay_year: number; pay_month: number; status: string };
  staff: { full_name: string; employee_code: string; designation: string | null; department: string | null; joining_date: string | null };
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function mapPayslip(t: TenantPrintInfo, s: PayslipSource): StaffPayslipData {
  const e = s.slip.earnings_json, d = s.slip.deductions_json;
  const custom = (label: string, v: unknown): PayslipComponentRow[] => (num(v) > 0 ? [{ label, amountPaise: num(v) }] : []);
  return {
    institution: institutionFor(t), salaryMonthLabel: `${MONTHS[s.run.pay_month - 1] ?? ""} ${s.run.pay_year}`.trim(), slipStatus: s.run.status,
    // bank account and PAN are deliberately not loaded: a payslip printout shows neither, even masked
    employee: { staffName: s.staff.full_name, employeeCode: s.staff.employee_code, designation: s.staff.designation, department: s.staff.department, dateOfJoiningIso: s.staff.joining_date, paidDays: num(s.slip.paid_days), lopDays: num(s.slip.lop_days) },
    earnings: { basicPaise: num(e.basic_paise), hraPaise: num(e.hra_paise), daPaise: num(e.da_paise), specialAllowancePaise: num(e.special_allowance_paise), customItems: custom("Other earnings", e.manual_earning_paise) },
    deductions: { epfPaise: num(d.employee_pf_paise), esiPaise: num(d.employee_esic_paise), professionalTaxPaise: num(d.professional_tax_paise), tdsPaise: num(d.tds_paise), customItems: custom("Other deductions", d.manual_deduction_paise) },
    grossEarningsPaise: num(s.slip.gross_paise), totalDeductionsPaise: num(s.slip.total_deductions_paise), netPayPaise: num(s.slip.net_pay_paise),
    confidentialNotice: "Confidential: for the named employee only.",
  };
}
