import "server-only";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { tenantResolver } from "@/lib/tenant";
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
export async function requireSiteContext(tenantSlug: string): Promise<SiteContext> {
  const host = (await headers()).get("host");
  const ctx = await tenantResolver.resolve(host);
  if (!ctx || ctx.tenant.slug !== tenantSlug || ctx.tenant.status === "suspended") notFound();
  const now = new Date();
  return { ...ctx, isActive: (k) => isEntitlementActive(ctx.entitlements[k], now) };
}

export const parseLang = (v: string | string[] | undefined): Lang => (v === "hi" ? "hi" : "en");

export const THEMES = ["evergreen-heritage", "royal-oxford", "gurukul-terracotta", "linear-slate", "scholar-burgundy"] as const;

/** Only sandbox tenants (brand_config.allowThemePreview) may be re-themed from the URL. */
export function resolveTheme(ctx: TenantContext, preview: string | string[] | undefined) {
  const allowed = (ctx.tenant.brandConfig as { allowThemePreview?: boolean }).allowThemePreview === true;
  return allowed && typeof preview === "string" && (THEMES as readonly string[]).includes(preview) ? preview : ctx.themeId;
}
