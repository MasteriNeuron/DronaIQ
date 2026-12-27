import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRole } from "@/lib/admin/roles";
import { istToday } from "@/lib/admin/format";

export interface FinancialYearOption {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  status: string;
}

export interface AccountingPeriodRow {
  id: string;
  financial_year_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  status: string;
}

export interface PeriodReopenRow {
  id: string;
  period_id: string;
  reason: string;
  status: string;
  created_at: string;
}

export interface FinanceDirectory {
  tenantName: string;
  role: AdminRole;
  canApprove: boolean;
  canPost: boolean;
  asOfDate: string;
  financialYears: FinancialYearOption[];
  defaultYearId: string;
  periods: AccountingPeriodRow[];
  reopenRequests: PeriodReopenRow[];
}

export async function loadFinanceDirectory(
  tenantId: string,
  tenantName: string,
  role: AdminRole,
): Promise<FinanceDirectory> {
  const db = createAdminClient();
  const [yearsRes, periodsRes, reopenRes] = await Promise.all([
    db
      .from("financial_years")
      .select("id, name, starts_on, ends_on, status")
      .eq("tenant_id", tenantId)
      .order("starts_on", { ascending: false })
      .limit(20),
    db
      .from("accounting_periods")
      .select("id, financial_year_id, name, starts_on, ends_on, status")
      .eq("tenant_id", tenantId)
      .order("starts_on", { ascending: false })
      .limit(60),
    db
      .from("period_reopen_requests")
      .select("id, period_id, reason, status, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const financialYears: FinancialYearOption[] = (yearsRes.data ?? []).map((y) => ({
    id: String(y.id),
    name: String(y.name ?? ""),
    starts_on: String(y.starts_on ?? ""),
    ends_on: String(y.ends_on ?? ""),
    status: String(y.status ?? "open"),
  }));

  const periods: AccountingPeriodRow[] = (periodsRes.data ?? []).map((p) => ({
    id: String(p.id),
    financial_year_id: String(p.financial_year_id ?? ""),
    name: String(p.name ?? ""),
    starts_on: String(p.starts_on ?? ""),
    ends_on: String(p.ends_on ?? ""),
    status: String(p.status ?? "open"),
  }));

  const reopenRequests: PeriodReopenRow[] = (reopenRes.data ?? []).map((r) => ({
    id: String(r.id),
    period_id: String(r.period_id ?? ""),
    reason: String(r.reason ?? ""),
    status: String(r.status ?? "pending"),
    created_at: String(r.created_at ?? ""),
  }));

  const canApprove = role === "principal" || role === "trustee";
  const canPost =
    role === "principal" || role === "accountant" || role === "admin_staff" || role === "trustee";

  return {
    tenantName,
    role,
    canApprove,
    canPost,
    asOfDate: istToday(),
    financialYears,
    defaultYearId: financialYears.find((y) => y.status === "open")?.id ?? financialYears[0]?.id ?? "",
    periods,
    reopenRequests,
  };
}
