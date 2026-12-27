import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRole } from "@/lib/admin/roles";
import { istToday } from "@/lib/admin/format";

export interface PanelUserOption {
  user_id: string;
  label: string;
  role: string;
}

export interface RecruitmentDirectory {
  tenantName: string;
  role: AdminRole;
  canManage: boolean;
  canApprove: boolean;
  canScoreInterviews: boolean;
  todayYmd: string;
  defaultAcademicYear: string;
  panelUsers: PanelUserOption[];
}

export async function loadRecruitmentDirectory(
  tenantId: string,
  tenantName: string,
  role: AdminRole,
): Promise<RecruitmentDirectory> {
  const db = createAdminClient();
  const { data: members } = await db
    .from("tenant_memberships")
    .select("user_id, role")
    .eq("tenant_id", tenantId)
    .in("role", ["principal", "super_admin", "admin_staff", "teacher"])
    .limit(100);

  const panelUsers: PanelUserOption[] = (members ?? []).map((m) => {
    const uid = String(m.user_id ?? "");
    const r = String(m.role ?? "member");
    return {
      user_id: uid,
      role: r,
      label: `${r.replace("_", " ")} (${uid.slice(0, 8)})`,
    };
  });

  const now = new Date();
  const y = now.getFullYear();
  const nextY = String((y + 1) % 100).padStart(2, "0");

  return {
    tenantName,
    role,
    canApprove: role === "principal",
    canManage: role === "principal" || role === "admin_staff",
    canScoreInterviews: role === "principal" || role === "admin_staff" || role === "teacher",
    todayYmd: istToday(now.getTime()),
    defaultAcademicYear: `${y}-${nextY}`,
    panelUsers,
  };
}
