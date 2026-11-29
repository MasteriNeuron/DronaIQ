export interface InstitutionMeta {
  schoolName?: string | null;
  affiliationNo?: string | null;
  schoolCode?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  logoUrl?: string | null;
}

export interface DocumentSignature {
  roleLabel: string;
  signerName?: string | null;
  note?: string | null;
}

export interface VerificationMeta {
  verificationCode?: string | null;
  verificationUrl?: string | null;
  caption?: string | null;
}

export interface MetaFieldItem {
  label: string;
  value?: string | number | null;
  mono?: boolean;
  tone?: "default" | "blue" | "mint" | "yellow" | "coral";
}

// ---------------------------------------------------------------------------
// Template 1 — Fee Payment Receipt (exact integer paise)
// Aligns with fee_payments / payment_method / payment_gateway_orders
// ---------------------------------------------------------------------------

export type FeePaymentMethod =
  | "upi"
  | "upi_qr"
  | "upi_autopay"
  | "neft"
  | "bank_transfer"
  | "cash"
  | "cheque"
  | "gateway"
  | "razorpay"
  | "cashfree"
  | "upi_direct"
  | "other";

export type FeePaymentStatus =
  | "succeeded"
  | "captured"
  | "pending"
  | "reversed"
  | "refunded";

export interface FeeLineItem {
  id?: string;
  description: string;
  amountPaise: number;
  periodLabel?: string | null;
}

export interface FeeReceiptStudentInfo {
  studentName: string;
  admissionNo: string;
  className?: string | null;
  section?: string | null;
  rollNo?: string | null;
}

export interface FeeReceiptData {
  institution: InstitutionMeta;
  receiptNo: string;
  receiptDateIso: string;
  academicSession?: string | null;
  status?: FeePaymentStatus | null;
  student: FeeReceiptStudentInfo;
  guardianName?: string | null;
  guardianPhone?: string | null;
  items: readonly FeeLineItem[];
  paymentMethod: FeePaymentMethod;
  transactionRef?: string | null;
  totalPaidPaise: number;
  concessionPaise?: number | null;
  finePaise?: number | null;
  balanceDuePaise?: number | null;
  cashierName?: string | null;
  authorisedSignatoryLabel?: string | null;
  remarks?: string | null;
  dualCopy?: boolean;
}

// ---------------------------------------------------------------------------
// Template 2 — Transfer Certificate
// Aligns with issued_certificates / recipient_snapshot_json
// ---------------------------------------------------------------------------

export interface TransferCertificateFieldItem {
  number?: string;
  label: string;
  value?: string | number | null;
  secondaryValue?: string | null;
}

export interface TransferCertificateData {
  institution: InstitutionMeta;
  documentTitle?: string | null;
  boardLabel?: string | null;
  subtitle?: string | null;
  bookNo?: string | null;
  serialNo?: string | null;
  admissionNo?: string | null;
  udisePen?: string | null;
  pupilName: string;
  motherName?: string | null;
  fatherOrGuardianName?: string | null;
  nationality?: string | null;
  category?: string | null;
  dobIso?: string | null;
  dobInWordsOverride?: string | null;
  lastClassStudied?: string | null;
  lastExamTakenAndResult?: string | null;
  subjectsStudied?: readonly string[] | string | null;
  promotionEligibility?: string | null;
  feesPaidUpTo?: string | null;
  workingDays?: number | null;
  daysPresent?: number | null;
  generalConduct?: string | null;
  dateOfApplicationIso?: string | null;
  dateOfIssueIso?: string | null;
  reasonForLeaving?: string | null;
  remarks?: string | null;
  /** Optional custom numbered rows when institution/state board format differs. */
  customFields?: readonly TransferCertificateFieldItem[] | null;
  verification?: VerificationMeta | null;
  signatures?: {
    classTeacherLabel?: string;
    checkedByLabel?: string;
    principalLabel?: string;
  };
}

// ---------------------------------------------------------------------------
// Template 3 — Report Card
// Aligns with report_cards / snapshot_json / StudentTermResult
// ---------------------------------------------------------------------------

export type ReportCardResultStatus =
  | "pass"
  | "compartment"
  | "needs_improvement"
  | "promoted"
  | "withheld";

export interface ReportCardSubjectRow {
  id?: string;
  subjectName: string;
  maxMarks?: number | null;
  marksObtained?: number | null;
  grade?: string | null;
  remarks?: string | null;
  attendanceFlag?: "present" | "absent" | "medical_exempt" | string | null;
}

export interface ReportCardCoScholasticItem {
  id?: string;
  area: string;
  ratingOrGrade?: string | null;
  observation?: string | null;
}

export interface ReportCardData {
  institution: InstitutionMeta;
  documentTitle?: string | null;
  boardLabel?: string | null;
  academicSession?: string | null;
  examTermName: string;
  publishedAtIso?: string | null;
  student: {
    studentName: string;
    admissionNo: string;
    className?: string | null;
    section?: string | null;
    rollNo?: string | null;
  };
  attendance?: {
    workingDays?: number | null;
    daysPresent?: number | null;
    attendancePct?: number | null;
  } | null;
  overall: {
    totalObtained?: number | null;
    totalMax?: number | null;
    percentage?: number | null;
    overallGrade?: string | null;
    resultStatus?: ReportCardResultStatus | null;
  };
  subjects: readonly ReportCardSubjectRow[];
  coScholastic?: readonly ReportCardCoScholasticItem[];
  teacherRemarks?: string | null;
  verification?: VerificationMeta | null;
  signatures?: {
    classTeacherLabel?: string;
    parentLabel?: string;
    principalLabel?: string;
  };
}

// ---------------------------------------------------------------------------
// Template 4 — Staff Payslip (exact integer paise; display-safe masked PII)
// Aligns with payroll_slips / earnings_json / deductions_json
// ---------------------------------------------------------------------------

export interface PayslipComponentRow {
  label: string;
  amountPaise: number;
}

export interface StaffPayslipData {
  institution: InstitutionMeta;
  salaryMonthLabel: string;
  financialYear?: string | null;
  slipStatus?: "draft" | "pending_approval" | "approved" | "locked" | string | null;
  employee: {
    staffName: string;
    employeeCode: string;
    designation?: string | null;
    department?: string | null;
    dateOfJoiningIso?: string | null;
    /** Always supply pre-masked values; template enforces masking defensively too. */
    bankAccountMasked?: string | null;
    panMasked?: string | null;
    uanNumber?: string | null;
    esiNumber?: string | null;
    paidDays?: number | null;
    lopDays?: number | null;
  };
  earnings: {
    basicPaise?: number | null;
    daPaise?: number | null;
    hraPaise?: number | null;
    specialAllowancePaise?: number | null;
    otherAllowancesPaise?: number | null;
    customItems?: readonly PayslipComponentRow[];
  };
  deductions: {
    epfPaise?: number | null;
    esiPaise?: number | null;
    professionalTaxPaise?: number | null;
    tdsPaise?: number | null;
    otherDeductionsPaise?: number | null;
    customItems?: readonly PayslipComponentRow[];
  };
  grossEarningsPaise: number;
  totalDeductionsPaise: number;
  netPayPaise: number;
  employerSignatoryName?: string | null;
  employerSignatoryRole?: string | null;
  confidentialNotice?: string | null;
}
