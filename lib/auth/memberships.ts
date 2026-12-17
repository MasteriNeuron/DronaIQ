import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import "./roleCatalog";

export interface MembershipRecord { id?: string; tenantId: string; role: string; status: string; designation: string | null }

/**
 * A user's memberships, read on the server. `select("*")` on purpose: the `designation` column arrives with migration
 * 055 (supabase/pending), and naming it before then would fail the query and lock everyone out. Without the column,
 * designation is null and every membership keeps exactly its base role's rights.
 */
export async function readMemberships(userId: string): Promise<{ rows: MembershipRecord[]; error: boolean }> {
  const { data, error } = await createAdminClient().from("tenant_memberships").select("*").eq("user_id", userId);
  const rows = (data ?? []).map((m: Record<string, unknown>) => ({
    id: typeof m.id === "string" ? m.id : undefined, tenantId: String(m.tenant_id), role: String(m.role), status: String(m.status),
    designation: typeof m.designation === "string" && m.designation ? m.designation : null,
  }));
  return { rows, error: Boolean(error) };
}
