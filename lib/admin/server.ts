import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { tenantById } from "@/lib/tenant/memo";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { isPluginKey, type PluginKey } from "@/lib/plugins/keys";
import { requirePlugin } from "@/lib/entitlements";
import { resolveAdminAccess, type AdminContext } from "./access";
import { can, type Capability } from "./roles";
import { readMemberships } from "@/lib/auth/memberships";
import { createActionRunner } from "./runner";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadPrincipal } from "@/lib/authz/load";
import { allows, type Principal } from "@/lib/authz/engine";
import type { Permission } from "@/lib/auth/rbac";

export const TENANT_COOKIE = "dq_admin_tenant";

/*
 * The shell and the page both ask "who is this?" with different paths. Each lookup below is cached for the request on its
 * own arguments, so the sign-in check, memberships, school and plugins are read once per request, not once per caller.
 */
const currentUser = cache(async () => {
  const supabase = await createSupabaseServerClient();
  // getUser() validates the JWT with the Auth server. getSession() is never used for a decision.
  const { data, error } = await supabase.auth.getUser();
  return error || !data.user ? null : { id: data.user.id, email: data.user.email };
});
const membershipsOf = cache(async (userId: string) => (await readMemberships(userId)).rows);
const schoolOf = cache(async (id: string) => { const t = await tenantById(id); return t ? { id: t.id, name: t.name, slug: t.slug, status: t.status } : null; });
const pluginsOf = cache(async (tenantId: string) => {
  const now = new Date();
  return (await supabaseTenantStore.listEntitlements(tenantId)).filter((e) => isEntitlementActive(e, now)).map((e) => e.pluginKey).filter(isPluginKey) as PluginKey[];
});

const decide = cache(async (path: string) => {
  const preferred = (await cookies()).get(TENANT_COOKIE)?.value ?? null;
  return resolveAdminAccess({ getUser: currentUser, listMemberships: membershipsOf, getTenant: schoolOf, activePlugins: pluginsOf, preferredTenantId: preferred }, path);
});

/** The signed-in person's full principal in the console's school (extra roles, grants, scopes), once per request. */
export const consolePrincipal = cache(async (userId: string, tenantId: string): Promise<Principal | null> => {
  const m = (await membershipsOf(userId)).find((x) => x.tenantId === tenantId && x.status === "active");
  const school = await schoolOf(tenantId);
  if (!m || !school) return null;
  return loadPrincipal(createAdminClient(), userId, m, school.status !== "suspended").catch(() => null);
});
const principalAllowsCap = async (ctx: AdminContext, cap: Capability) => {
  const p = await consolePrincipal(ctx.userId, ctx.tenantId);
  return !!p && allows(p, `console:${cap}` as Permission);
};

/** For pages: redirects to /admin/login (keeping a safe `next`) or to the Command Centre when the role lacks the capability. */
export async function requireAdmin(path: string, cap: Capability = "attendance.view"): Promise<AdminContext> {
  const d = await decide(path);
  if (d.kind === "redirect") redirect(d.to);
  if (!can(d.ctx.role, cap, d.ctx.designation) && !(await principalAllowsCap(d.ctx, cap))) redirect("/admin?denied=1");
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
  principalAllows: principalAllowsCap,
});
