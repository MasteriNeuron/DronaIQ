import "server-only";
import { notFound } from "next/navigation";
import { ApiError } from "@/lib/api/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decideHq, type HqUser } from "./decide";

export async function isPlatformAdminUser(userId: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("is_platform_admin", { p_user_id: userId });
  return !error && data === true;
}

/**
 * The super admin: a platform admin who may also grant separately billed services such as Aira. The database enforces
 * the same rule (hq_set_plugin), so this only decides what HQ shows.
 */
export async function isSuperAdminUser(userId: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("is_super_admin", { p_user_id: userId });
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
