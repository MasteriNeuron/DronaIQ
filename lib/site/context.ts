import "server-only";
import { memo, forgetSite } from "./memo";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { tenantResolver } from "@/lib/tenant";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import type { TenantContext } from "@/lib/tenant/types";
import type { PluginKey } from "@/lib/plugins/keys";
import type { Lang } from "./blocks";

export interface SiteContext extends TenantContext {
  isActive: (key: PluginKey) => boolean;
}

/**
 * The URL param (/sites/[tenantSlug]) is NOT trusted. The tenant comes from the Host header and the
 * param must agree with it, so a request that somehow skips the proxy still cannot read another school.
 */
/** The mount prefix ("/s/<slug>") when the proxy served this request from the platform host, else "". Set only by the proxy. */
export async function siteMount(tenantSlug: string): Promise<string> {
  const m = (await headers()).get("x-dq-site-mount");
  return m === `/s/${tenantSlug}` ? m : "";
}

export async function requireSiteContext(tenantSlug: string): Promise<SiteContext> {
  const h = await headers();
  const now = new Date();
  const ctx = await tenantResolver.resolve(h.get("host"));
  if (ctx) {
    if (ctx.tenant.slug !== tenantSlug || ctx.tenant.status === "suspended") notFound();
    return { ...ctx, isActive: (k) => isEntitlementActive(ctx.entitlements[k], now) };
  }
  // Platform host: only through the /s/<slug> mount, which the proxy marks (clients cannot set this header).
  if (h.get("x-dq-site-mount") !== `/s/${tenantSlug}`) notFound();
  const tenant = await memo(`tenant:${tenantSlug}`, () => supabaseTenantStore.findTenantBySlug(tenantSlug));
  // A school that is not found yet (or was just created) is looked up again on the next visit.
  if (!tenant) forgetSite(`tenant:${tenantSlug}`);
  if (!tenant || tenant.status === "suspended") notFound();
  const rows = await memo(`entitlements:${tenant.id}`, () => supabaseTenantStore.listEntitlements(tenant.id));
  const entitlements = Object.fromEntries(rows.map((e) => [e.pluginKey, e]));
  return { tenant, themeId: tenant.themeId, entitlements, isActive: (k) => isEntitlementActive(entitlements[k], now) };
}

export const parseLang = (v: string | string[] | undefined): Lang => (v === "hi" ? "hi" : "en");

export const THEMES = ["evergreen-heritage", "royal-oxford", "gurukul-terracotta", "linear-slate", "scholar-burgundy"] as const;

/** Only sandbox tenants (brand_config.allowThemePreview) may be re-themed from the URL. */
export function resolveTheme(ctx: TenantContext, preview: string | string[] | undefined) {
  const allowed = (ctx.tenant.brandConfig as { allowThemePreview?: boolean }).allowThemePreview === true;
  return allowed && typeof preview === "string" && (THEMES as readonly string[]).includes(preview) ? preview : ctx.themeId;
}
