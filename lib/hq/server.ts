import "server-only";
import { notFound } from "next/navigation";
import { ApiError } from "@/lib/api/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decideHq, type HqUser } from "./decide";
import { hqCan, isHqRole, type HqPermission, type HqRole } from "@/lib/authz/org";

export async function isPlatformAdminUser(userId: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("is_platform_admin", { p_user_id: userId });
  return !error && data === true;
}

/** Gate for every /hq page and action. Anyone else, including school principals and signed-out visitors, gets a bare 404. */
export async function requirePlatformAdmin(): Promise<HqUser> {
  const supabase = await createSupabaseServerClient();
  const u = await decideHq({
    async getUser() { const { data, error } = await supabase.auth.getUser(); return error || !data.user ? null : { id: data.user.id, email: data.user.email }; },
    isAdmin: isPlatformAdminUser,
  });
  if (!u) notFound();
  return u;
}

/** The same gate for HQ API routes: anyone who is not a platform admin gets a bare 404 JSON, never a hint that the route exists. */
export async function requirePlatformAdminApi(): Promise<HqUser> {
  const supabase = await createSupabaseServerClient();
  const u = await decideHq({
    async getUser() { const { data, error } = await supabase.auth.getUser(); return error || !data.user ? null : { id: data.user.id, email: data.user.email }; },
    isAdmin: isPlatformAdminUser,
  });
  if (!u) throw new ApiError(404, "not_found");
  return u;
}

/**
 * The HQ person's role (migration 061: platform_admins.role). Before that column exists the existing super admin counts
 * as the owner and everyone else as a platform admin, which is exactly what they could do until now.
 */
export async function hqRoleOf(userId: string): Promise<HqRole | "unrecognised"> {
  const { data } = await createAdminClient().from("platform_admins").select("*").eq("user_id", userId).maybeSingle();
  const row = (data ?? {}) as { role?: unknown; is_super?: unknown };
  if (isHqRole(row.role)) return row.role;
  // A role value we do not know is refused outright, even for a super admin: only a missing role takes the legacy default.
  if (row.role !== null && row.role !== undefined) return "unrecognised";
  return row.is_super === true ? "owner" : "platform_admin";
}

/** Gate for an HQ page or action that needs one HQ permission (lib/authz/org.ts). Anyone else gets the same 404. */
export async function requireHqPermission(permission: HqPermission): Promise<HqUser & { role: HqRole }> {
  const u = await requirePlatformAdmin();
  const role = await hqRoleOf(u.id);
  if (!isHqRole(role) || !hqCan(role, permission)) notFound();
  return { ...u, role };
}

/** Same as requireHqPermission for HQ API routes: a platform admin without the permission gets the same bare 404 JSON. */
export async function requireHqPermissionApi(permission: HqPermission): Promise<HqUser & { role: HqRole }> {
  const u = await requirePlatformAdminApi();
  const role = await hqRoleOf(u.id);
  if (!isHqRole(role) || !hqCan(role, permission)) throw new ApiError(404, "not_found");
  return { ...u, role };
}
