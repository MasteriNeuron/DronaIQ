import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRole } from "@/lib/admin/roles";
import { istToday } from "@/lib/admin/format";

export interface SessionOption {
  id: string;
  name: string;
  is_current: boolean;
}

export interface ClassOption {
  id: string;
  name: string;
}

export interface StudentOption {
  id: string;
  full_name: string;
  admission_number: string | null;
  class_id: string | null;
}

export interface InvoiceRow {
  id: string;
  student_id: string;
  invoice_no: string;
  period_label: string;
  due_date: string;
  total_paise: number;
  paid_paise: number;
  balance_paise: number;
  status: string;
}

export interface PaymentRow {
  id: string;
  student_id: string;
  amount_paise: number;
  method: string;
  status: string;
  provider: string | null;
  provider_txn_id: string | null;
  reference_no: string | null;
  received_at: string;
}

export interface WaiverRow {
  id: string;
  student_id: string;
  invoice_id: string;
  waiver_type: string;
  amount_paise: number;
  reason: string;
  status: string;
  created_at: string;
}

export interface AdjustmentRow {
  id: string;
  student_id: string;
  invoice_id: string;
  adjustment_type: string;
  amount_paise: number;
  reason: string;
  status: string;
  created_at: string;
}

export interface FeesDirectory {
  tenantName: string;
  role: AdminRole;
  canApprove: boolean;
  canCollect: boolean;
  asOfDate: string;
  sessions: SessionOption[];
  defaultSessionId: string;
  classes: ClassOption[];
  students: StudentOption[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  waivers: WaiverRow[];
  adjustments: AdjustmentRow[];
}

export async function loadFeesDirectory(
  tenantId: string,
  tenantName: string,
  role: AdminRole,
): Promise<FeesDirectory> {
  const db = createAdminClient();
  const [
    sessionsRes,
    classesRes,
    studentsRes,
    invoicesRes,
    paymentsRes,
    waiversRes,
    adjustmentsRes,
  ] = await Promise.all([
    db
      .from("academic_sessions")
      .select("id, name, is_current")
      .eq("tenant_id", tenantId)
      .order("is_current", { ascending: false })
      .order("name", { ascending: false }),
    db
      .from("classes")
      .select("id, name, display_order")
      .eq("tenant_id", tenantId)
      .order("display_order"),
    db
      .from("students")
      .select("id, full_name, admission_number, class_id")
      .eq("tenant_id", tenantId)
      .order("full_name")
      .limit(500),
    db
      .from("student_invoices")
      .select("id, student_id, invoice_no, period_label, due_date, total_paise, paid_paise, balance_paise, status")
      .eq("tenant_id", tenantId)
      .order("due_date", { ascending: false })
      .limit(300),
    db
      .from("fee_payments")
      .select("id, student_id, amount_paise, method, status, provider, provider_txn_id, reference_no, received_at")
      .eq("tenant_id", tenantId)
      .order("received_at", { ascending: false })
      .limit(200),
    db
      .from("fee_waiver_requests")
      .select("id, student_id, invoice_id, waiver_type, amount_paise, reason, status, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(100),
    db
      .from("fee_adjustments")
      .select("id, student_id, invoice_id, adjustment_type, amount_paise, reason, status, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const sessions: SessionOption[] = (sessionsRes.data ?? []).map((s) => ({
    id: String(s.id),
    name: String(s.name),
    is_current: Boolean(s.is_current),
  }));

  const classes: ClassOption[] = (classesRes.data ?? []).map((c) => ({
    id: String(c.id),
    name: String(c.name),
  }));

  const students: StudentOption[] = (studentsRes.data ?? []).map((s) => ({
    id: String(s.id),
    full_name: String(s.full_name ?? "Student"),
    admission_number: s.admission_number ? String(s.admission_number) : null,
    class_id: s.class_id ? String(s.class_id) : null,
  }));

  const invoices: InvoiceRow[] = (invoicesRes.data ?? []).map((i) => ({
    id: String(i.id),
    student_id: String(i.student_id),
    invoice_no: String(i.invoice_no ?? ""),
    period_label: String(i.period_label ?? ""),
    due_date: String(i.due_date ?? ""),
    total_paise: Number(i.total_paise ?? 0),
    paid_paise: Number(i.paid_paise ?? 0),
    balance_paise: Number(i.balance_paise ?? 0),
    status: String(i.status ?? "open"),
  }));

  const payments: PaymentRow[] = (paymentsRes.data ?? []).map((p) => ({
    id: String(p.id),
    student_id: String(p.student_id),
    amount_paise: Number(p.amount_paise ?? 0),
    method: String(p.method ?? "other"),
    status: String(p.status ?? "captured"),
    provider: p.provider ? String(p.provider) : null,
    provider_txn_id: p.provider_txn_id ? String(p.provider_txn_id) : null,
    reference_no: p.reference_no ? String(p.reference_no) : null,
    received_at: String(p.received_at ?? ""),
  }));

  const waivers: WaiverRow[] = (waiversRes.data ?? []).map((w) => ({
    id: String(w.id),
    student_id: String(w.student_id),
    invoice_id: String(w.invoice_id),
    waiver_type: String(w.waiver_type ?? "discount"),
    amount_paise: Number(w.amount_paise ?? 0),
    reason: String(w.reason ?? ""),
    status: String(w.status ?? "pending"),
    created_at: String(w.created_at ?? ""),
  }));

  const adjustments: AdjustmentRow[] = (adjustmentsRes.data ?? []).map((a) => ({
    id: String(a.id),
    student_id: String(a.student_id),
    invoice_id: String(a.invoice_id),
    adjustment_type: String(a.adjustment_type ?? "credit"),
    amount_paise: Number(a.amount_paise ?? 0),
    reason: String(a.reason ?? ""),
    status: String(a.status ?? "pending"),
    created_at: String(a.created_at ?? ""),
  }));

  const canApprove = role === "principal" || role === "trustee";
  const canCollect =
    role === "principal" || role === "accountant" || role === "admin_staff" || role === "trustee";
  const defaultSessionId = sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? "";

  return {
    tenantName,
    role,
    canApprove,
    canCollect,
    asOfDate: istToday(),
    sessions,
    defaultSessionId,
    classes,
    students,
    invoices,
    payments,
    waivers,
    adjustments,
  };
}
