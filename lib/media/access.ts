import "server-only";
import { headers } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { tenantResolver } from "@/lib/tenant";
import { requirePlugin } from "@/lib/entitlements";
import { EntitlementError } from "@/lib/entitlements/guard";

export type MediaAuth = { ok: true; tenantId: string } | { ok: false; status: 401 | 403 | 404 };

/** Signed-in active staff of THIS host's tenant (principal, admin_staff, super_admin) with website_core. */
export async function authorizeMediaStaff(): Promise<MediaAuth> {
  const ctx = await tenantResolver.resolve((await headers()).get("host"));
  if (!ctx || ctx.tenant.status === "suspended") return { ok: false, status: 404 };
  const user = await getAuthenticatedUser();
  if (!user) return { ok: false, status: 401 };
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("tenant_memberships").select("role")
    .eq("tenant_id", ctx.tenant.id).eq("user_id", user.id).eq("status", "active").maybeSingle();
  if (!data || !["super_admin", "principal", "admin_staff"].includes(data.role)) return { ok: false, status: 403 };
  try { await requirePlugin(ctx.tenant.id, "website_core"); }
  catch (e) { if (e instanceof EntitlementError) return { ok: false, status: 403 }; throw e; }
  return { ok: true, tenantId: ctx.tenant.id };
}
