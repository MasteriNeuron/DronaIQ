import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { isPluginKey, type PluginKey } from "@/lib/plugins/keys";
import { requirePlugin } from "@/lib/entitlements";
import { resolveAdminAccess, type AdminContext } from "./access";
import { can, type Capability } from "./roles";
import { createActionRunner } from "./runner";

export const TENANT_COOKIE = "dq_admin_tenant";

const decide = cache(async (path: string) => {
  const supabase = await createSupabaseServerClient();
  const preferred = (await cookies()).get(TENANT_COOKIE)?.value ?? null;
  return resolveAdminAccess({
    // getUser() validates the JWT with the Auth server. getSession() is never used for a decision.
    async getUser() { const { data, error } = await supabase.auth.getUser(); return error || !data.user ? null : { id: data.user.id, email: data.user.email }; },
    async listMemberships(userId) {
      const { data } = await createAdminClient().from("tenant_memberships").select("tenant_id, role, status").eq("user_id", userId);
      return (data ?? []).map((m) => ({ tenantId: m.tenant_id as string, role: m.role as string, status: m.status as string }));
    },
    async getTenant(id) { const t = await supabaseTenantStore.findTenantById(id); return t ? { id: t.id, name: t.name, slug: t.slug, status: t.status } : null; },
    async activePlugins(tenantId) {
      const now = new Date();
      return (await supabaseTenantStore.listEntitlements(tenantId)).filter((e) => isEntitlementActive(e, now)).map((e) => e.pluginKey).filter(isPluginKey) as PluginKey[];
    },
    preferredTenantId: preferred,
  }, path);
});

/** For pages: redirects to /admin/login (keeping a safe `next`) or to the Command Centre when the role lacks the capability. */
export async function requireAdmin(path: string, cap: Capability = "attendance.view"): Promise<AdminContext> {
  const d = await decide(path);
  if (d.kind === "redirect") redirect(d.to);
  if (!can(d.ctx.role, cap)) redirect("/admin?denied=1");
  return d.ctx;
}

/** For the shell: never redirects (each page does), so a page-level redirect keeps its own `next`. */
export async function peekAdmin(): Promise<AdminContext | null> {
  const d = await decide("/admin");
  return d.kind === "ok" ? d.ctx : null;
}

/** Server actions: fresh decision per call, no redirect (the client gets a message instead). */
export const runAdminAction = createActionRunner({
  async getContext() { const d = await decide(`/admin#action-${Math.random()}`); return d.kind === "ok" ? d.ctx : null; },
  requirePlugin,
});
