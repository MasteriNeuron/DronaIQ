import { isSafeInternalPath } from "@/lib/security/safePath";
import type { PluginKey } from "@/lib/plugins/keys";
import { can, isAdminRole, type AdminRole, type Capability } from "./roles";

export interface AdminContext {
  userId: string; email: string | null;
  tenantId: string; tenantName: string; tenantSlug: string;
  role: AdminRole;
  /** Narrows `role` (lib/auth/roleCatalog.ts); null keeps the base role's rights. */
  designation?: string | null;
  /** Plugin keys that are enabled AND unexpired right now. Used only for navigation; every action re-checks on the server. */
  active: ReadonlySet<PluginKey>;
}

export interface AccessDeps {
  getUser(): Promise<{ id: string; email?: string | null } | null>;
  listMemberships(userId: string): Promise<{ tenantId: string; role: string; status: string; designation?: string | null }[]>;
  getTenant(tenantId: string): Promise<{ id: string; name: string; slug: string; status: string } | null>;
  activePlugins(tenantId: string): Promise<PluginKey[]>;
  preferredTenantId?: string | null;
}

export type AccessDecision =
  | { kind: "redirect"; to: string }
  | { kind: "ok"; ctx: AdminContext };

export const LOGIN_PATH = "/admin/login";
/** Stricter than isSafeInternalPath: /admin only, and no dot-segments or empty segments even when percent-encoded. */
function isSafeReturn(next: string): boolean {
  if (!isSafeInternalPath(next) || !(next === "/admin" || next.startsWith("/admin/") || next.startsWith("/admin?"))) return false;
  let d = next;
  try { for (let i = 0; i < 3; i++) d = decodeURIComponent(d); } catch { return false; }
  const path = d.split(/[?#]/)[0]!;
  return !path.split("/").slice(1).some((seg) => seg === "" || seg === "." || seg === "..") && !d.includes("\\");
}

export const loginUrl = (next?: string, error?: string) => {
  const p = new URLSearchParams();
  if (next && next !== "/admin" && isSafeReturn(next)) p.set("next", next);
  if (error) p.set("error", error);
  const qs = p.toString();
  return qs ? `${LOGIN_PATH}?${qs}` : LOGIN_PATH;
};

/**
 * The one place that decides whether a request may see /admin. Server-validated user (getUser, never getSession),
 * an ACTIVE membership in an admin role, and a tenant that is not suspended. Anything else is a clean redirect to login.
 */
export async function resolveAdminAccess(deps: AccessDeps, path: string): Promise<AccessDecision> {
  const user = await deps.getUser();
  if (!user) return { kind: "redirect", to: loginUrl(path) };
  const active = (await deps.listMemberships(user.id)).filter((m) => m.status === "active");
  const mine = active.filter((m) => isAdminRole(m.role));
  if (mine.length === 0) {
    // A parent, student or super_admin membership opening the staff console is sent to its own portal, not to a dead end.
    if (active.some((m) => m.role === "parent")) return { kind: "redirect", to: "/portal/parent" };
    if (active.some((m) => m.role === "student")) return { kind: "redirect", to: "/portal/student" };
    if (active.some((m) => m.role === "super_admin")) return { kind: "redirect", to: "/portal/principal" };
    return { kind: "redirect", to: loginUrl(undefined, "no_access") };
  }
  const pick = mine.find((m) => m.tenantId === deps.preferredTenantId) ?? mine[0]!;
  // the school and its plugins are independent reads: ask for both at once (one database round trip instead of two)
  const [tenant, pluginKeys] = await Promise.all([deps.getTenant(pick.tenantId), deps.activePlugins(pick.tenantId)]);
  if (!tenant || tenant.status === "suspended") return { kind: "redirect", to: loginUrl(undefined, "no_access") };
  const plugins = new Set(pluginKeys);
  return { kind: "ok", ctx: { userId: user.id, email: user.email ?? null, tenantId: tenant.id, tenantName: tenant.name, tenantSlug: tenant.slug, role: pick.role as AdminRole, designation: pick.designation ?? null, active: plugins } };
}

export type ActionDenial = "forbidden_role" | "plugin_locked";
export type ActionAuth = { ok: true } | { ok: false; reason: ActionDenial };

/** Pure authorisation for one action: role capability first, then the plugin (the server re-checks the plugin again against the database). */
export function authorizeAction(ctx: AdminContext, cap: Capability, plugin?: PluginKey): ActionAuth {
  if (!can(ctx.role, cap, ctx.designation)) return { ok: false, reason: "forbidden_role" };
  if (plugin && !ctx.active.has(plugin)) return { ok: false, reason: "plugin_locked" };
  return { ok: true };
}
