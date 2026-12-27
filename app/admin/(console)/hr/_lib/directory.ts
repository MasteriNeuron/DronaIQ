import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRole } from "@/lib/admin/roles";
import { istToday } from "@/lib/admin/format";

export interface AcademicSessionOption {
  id: string;
  name: string;
  is_current: boolean;
}

export interface HrDirectory {
  tenantName: string;
  role: AdminRole;
  canManageHr: boolean;
  canRunPayroll: boolean;
  canApprove: boolean;
  todayYmd: string;
  currentYear: number;
  currentMonth: number;
  sessions: AcademicSessionOption[];
  defaultSessionId: string;
}

export async function loadHrDirectory(
  tenantId: string,
  tenantName: string,
  role: AdminRole,
): Promise<HrDirectory> {
  const db = createAdminClient();
  const { data: sessionRows } = await db
    .from("academic_sessions")
    .select("id, name, is_current")
    .eq("tenant_id", tenantId)
    .order("is_current", { ascending: false })
    .order("name", { ascending: false })
    .limit(20);

  const sessions: AcademicSessionOption[] = (sessionRows ?? []).map((s) => ({
    id: String(s.id),
    name: String(s.name ?? ""),
    is_current: Boolean(s.is_current),
  }));

  const now = new Date();
  const canApprove = role === "principal" || role === "trustee";
  const canManageHr = role === "principal" || role === "admin_staff" || role === "trustee";
  const canRunPayroll =
    role === "principal" || role === "accountant" || role === "admin_staff" || role === "trustee";

  return {
    tenantName,
    role,
    canManageHr,
    canRunPayroll,
    canApprove,
    todayYmd: istToday(now.getTime()),
    currentYear: now.getFullYear(),
    currentMonth: now.getMonth() + 1,
    sessions,
    defaultSessionId: sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? "",
  };
}
