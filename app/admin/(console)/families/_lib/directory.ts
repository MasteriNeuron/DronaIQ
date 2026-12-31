import { createAdminClient } from "@/lib/supabase/admin";
import type { DirectoryGuardian, DirectoryStudent } from "./api";

export interface FamilyDirectory {
  students: DirectoryStudent[];
  guardians: DirectoryGuardian[];
  studentLabels: Record<string, string>;
  guardianLabels: Record<string, string>;
}

/**
 * Read-only tenant-scoped lookup for student and guardian display names so
 * Module 4 admin screens show human-readable labels instead of raw UUIDs.
 */
export async function loadFamilyDirectory(tenantId: string): Promise<FamilyDirectory> {
  const db = createAdminClient();
  const [{ data: studentsData }, { data: guardiansData }] = await Promise.all([
    db
      .from("students")
      .select("id, full_name, admission_no, status")
      .eq("tenant_id", tenantId)
      .order("full_name")
      .limit(500),
    db
      .from("guardians")
      .select("id, full_name, phone, email, occupation, user_id, status, updated_at")
      .eq("tenant_id", tenantId)
      .order("full_name")
      .limit(500),
  ]);

  const students: DirectoryStudent[] = (studentsData ?? []).map((s) => ({
    id: String(s.id),
    full_name: String(s.full_name ?? "Unnamed student"),
    admission_no: s.admission_no ? String(s.admission_no) : null,
    status: String(s.status ?? "active"),
  }));

  const guardians: DirectoryGuardian[] = (guardiansData ?? []).map((g) => ({
    id: String(g.id),
    full_name: String(g.full_name ?? "Unnamed guardian"),
    phone: g.phone ? String(g.phone) : null,
    email: g.email ? String(g.email) : null,
    occupation: g.occupation ? String(g.occupation) : null,
    user_id: g.user_id ? String(g.user_id) : null,
    status: String(g.status ?? "active"),
    updated_at: g.updated_at ? String(g.updated_at) : null,
  }));

  const studentLabels: Record<string, string> = {};
  for (const s of students) {
    studentLabels[s.id] = s.admission_no ? `${s.full_name} (${s.admission_no})` : s.full_name;
  }

  const guardianLabels: Record<string, string> = {};
  for (const g of guardians) {
    guardianLabels[g.id] = g.phone ? `${g.full_name} · ${g.phone}` : g.full_name;
  }

  return { students, guardians, studentLabels, guardianLabels };
}
