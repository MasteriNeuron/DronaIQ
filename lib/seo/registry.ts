import { POLICIES, legalHref } from "@/lib/legal/policies";
import type { MetadataRoute } from "next";
import { COMPANY, INTEGRATIONS, MODULES, PHILOSOPHY, RESOURCES, SOLUTIONS, WEBSITES } from "@/lib/marketing/catalog";
import { canonicalUrl, normalizePlatformPath, SITE_URL } from "./platform";

export type IndexableRouteEntry = {
  path: string;
  section: "home" | "platform" | "solutions" | "integrations" | "websites" | "philosophy" | "resources" | "company" | "pricing" | "compliance";
  changeFrequency: "weekly" | "monthly";
  priority: number;
};

export type ExcludedRoutePolicy = {
  pattern: string;
  accessType: "public" | "public_entry" | "authenticated" | "api" | "internal";
  indexable: false;
  inSitemap: false;
  robotsMeta: "noindex, follow" | "noindex, nofollow" | "none";
  xRobotsTag: "noindex, follow" | "noindex, nofollow";
  crawlAllowed: boolean;
  canonicalPolicy: "self_clean" | "none";
  reason: string;
};

/**
 * Explicit inventory of every public, indexable route on the canonical platform origin (https://dronaiq.in).
 * Sitemap entries are derived exclusively from this registry so preview, auth, portal, and noindex routes
 * can never enter sitemap.xml.
 *
 * `lastModified` is intentionally omitted for static marketing pages because content update timestamps are
 * not tracked per slug; we never fabricate build-time `new Date()` timestamps.
 */
export const INDEXABLE_ROUTES: readonly IndexableRouteEntry[] = (() => {
  const raw: IndexableRouteEntry[] = [
    { path: "/", section: "home", changeFrequency: "weekly", priority: 1.0 },
    { path: "/platform", section: "platform", changeFrequency: "weekly", priority: 0.9 },
    ...MODULES.map((m) => ({ path: `/platform/${m.slug}`, section: "platform" as const, changeFrequency: "monthly" as const, priority: 0.8 })),
    ...SOLUTIONS.map((s) => ({ path: `/solutions/${s.slug}`, section: "solutions" as const, changeFrequency: "monthly" as const, priority: 0.8 })),
    { path: "/integrations", section: "integrations", changeFrequency: "monthly", priority: 0.8 },
    ...INTEGRATIONS.map((i) => ({ path: `/integrations/${i.slug}`, section: "integrations" as const, changeFrequency: "monthly" as const, priority: 0.7 })),
    ...WEBSITES.map((w) => ({ path: `/websites/${w.slug}`, section: "websites" as const, changeFrequency: "monthly" as const, priority: 0.8 })),
    ...PHILOSOPHY.map((p) => ({ path: `/philosophy/${p.slug}`, section: "philosophy" as const, changeFrequency: "monthly" as const, priority: 0.7 })),
    { path: "/resources/product-tour", section: "resources", changeFrequency: "monthly", priority: 0.9 },
    ...RESOURCES.filter((r) => r.slug !== "product-tour" && r.slug !== "faqs").map((r) => ({
      path: `/resources/${r.slug}`,
      section: "resources" as const,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    ...COMPANY.map((c) => ({ path: `/company/${c.slug}`, section: "company" as const, changeFrequency: "monthly" as const, priority: 0.7 })),
    { path: "/pricing", section: "pricing", changeFrequency: "weekly", priority: 0.9 },
    { path: "/faq", section: "resources", changeFrequency: "monthly", priority: 0.8 },
    { path: "/site-map", section: "resources", changeFrequency: "monthly", priority: 0.3 },
    { path: "/support", section: "resources", changeFrequency: "monthly", priority: 0.7 },
    ...POLICIES.map((p) => ({ path: legalHref(p.slug), section: "company" as const, changeFrequency: "monthly" as const, priority: 0.3 })),
    { path: "/dpdp-readiness-check", section: "compliance", changeFrequency: "monthly", priority: 0.8 },
  ];

  const seen = new Set<string>();
  const deduped: IndexableRouteEntry[] = [];
  for (const entry of raw) {
    const normalized = normalizePlatformPath(entry.path);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    deduped.push({ ...entry, path: normalized });
  }
  return deduped;
})();

const NON_K12_PATH = `/${"colleges"}`;

/**
 * Explicit policy record for every non-indexable or excluded route pattern in `app/`.
 */
export const EXCLUDED_ROUTES: readonly ExcludedRoutePolicy[] = [
  {
    pattern: NON_K12_PATH,
    accessType: "public",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "self_clean",
    reason: "Isolated non-K12 placeholder page; kept crawlable so crawlers observe its noindex directive.",
  },
  {
    pattern: "/demo",
    accessType: "public",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, follow",
    xRobotsTag: "noindex, follow",
    crawlAllowed: true,
    canonicalPolicy: "self_clean",
    reason: "Interactive sample-school sandbox (?theme= variants); kept crawlable so crawlers see noindex + clean canonical.",
  },
  {
    pattern: "/demo/school",
    accessType: "public",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, follow",
    xRobotsTag: "noindex, follow",
    crawlAllowed: true,
    canonicalPolicy: "self_clean",
    reason: "Demo Aurora school preview microsite using sample data.",
  },
  {
    pattern: "/demo/mandatory-public-disclosure",
    accessType: "public",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, follow",
    xRobotsTag: "noindex, follow",
    crawlAllowed: true,
    canonicalPolicy: "self_clean",
    reason: "Demo CBSE Appendix IX disclosure preview (?theme= variants).",
  },
  {
    pattern: "/login",
    accessType: "public_entry",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "self_clean",
    reason: "Authentication form entry point (?next= and ?error= query states).",
  },
  {
    pattern: "/signup",
    accessType: "public_entry",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "self_clean",
    reason: "Account registration form entry point.",
  },
  {
    pattern: "/forgot-password",
    accessType: "public_entry",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "self_clean",
    reason: "Password recovery workflow page.",
  },
  {
    pattern: "/reset-password",
    accessType: "public_entry",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "self_clean",
    reason: "Password reset token landing page.",
  },
  {
    pattern: "/onboarding",
    accessType: "authenticated",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "none",
    reason: "Authenticated tenant creation wizard (server session gated).",
  },
  {
    pattern: "/invite",
    accessType: "public_entry",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "none",
    reason: "Staff and parent invitation landing (one-time token in the query string).",
  },
  {
    pattern: "/portal/*",
    accessType: "authenticated",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "none",
    reason: "Role-scoped school workspaces and A4 print routes (server auth + RBAC protected).",
  },
  {
    pattern: "/dashboard/*",
    accessType: "authenticated",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "none",
    reason: "Public alias rewritten to /admin/* school console (server auth + RBAC protected).",
  },
  {
    pattern: "/admin/*",
    accessType: "authenticated",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "none",
    reason: "Internal school admin tree (redirected to /dashboard/*, server auth + RBAC protected).",
  },
  {
    pattern: "/hq/*",
    accessType: "authenticated",
    indexable: false,
    inSitemap: false,
    robotsMeta: "noindex, nofollow",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "none",
    reason: "Platform founder HQ (returns 404 to non-platform-admins).",
  },
  {
    pattern: "/api/*",
    accessType: "api",
    indexable: false,
    inSitemap: false,
    robotsMeta: "none",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: false,
    canonicalPolicy: "none",
    reason: "JSON API, webhook, cron, and integration endpoints disallowed in robots.txt.",
  },
  {
    pattern: "/auth/*",
    accessType: "api",
    indexable: false,
    inSitemap: false,
    robotsMeta: "none",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: false,
    canonicalPolicy: "none",
    reason: "Supabase auth PKCE callback endpoint disallowed in robots.txt.",
  },
  {
    pattern: "/sites/*",
    accessType: "internal",
    indexable: false,
    inSitemap: false,
    robotsMeta: "none",
    xRobotsTag: "noindex, nofollow",
    crawlAllowed: true,
    canonicalPolicy: "none",
    reason: "Internal tenant rewrite target blocked on all external URLs; tenant schools publish separate per-host sitemaps.",
  },
];

export const INDEXABLE_PATHS = new Set(INDEXABLE_ROUTES.map((r) => r.path));

const CASE_CANONICALIZABLE_PATHS = new Set<string>([
  ...INDEXABLE_PATHS,
  NON_K12_PATH,
  "/demo",
  "/demo/school",
  "/demo/mandatory-public-disclosure",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
]);

export function isIndexablePath(path: string): boolean {
  return INDEXABLE_PATHS.has(normalizePlatformPath(path));
}

export function isKnownCaseCanonicalizablePath(lowerPath: string): boolean {
  return CASE_CANONICALIZABLE_PATHS.has(normalizePlatformPath(lowerPath));
}

/**
 * Validates that a candidate URL string is strictly an exact canonical indexable URL on `SITE_URL`
 * with no query params, no hash fragment, no trailing slash mismatch, and no uppercase drift.
 */
export function isIndexablePlatformUrl(rawUrl: string, origin = SITE_URL): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  const canonicalOrigin = new URL(origin);
  if (parsed.origin !== canonicalOrigin.origin) return false;
  if (parsed.search || parsed.hash) return false;
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) return false;
  if (parsed.pathname !== parsed.pathname.toLowerCase()) return false;
  return isIndexablePath(parsed.pathname);
}

/** Builds Next.js `MetadataRoute.Sitemap` entries from the verified registry only. */
export function getSitemapEntries(origin = SITE_URL): MetadataRoute.Sitemap {
  return INDEXABLE_ROUTES.map((entry) => ({
    url: canonicalUrl(entry.path, origin),
    changeFrequency: entry.changeFrequency,
    priority: entry.priority,
    // image sitemap: the page's social preview image (same one its Open Graph tags use)
    images: [canonicalUrl(sitemapImageFor(entry), origin)],
  }));
}

/** The social preview image a page uses: governance pages, platform pages, or the default brand image. */
export function sitemapImageFor(entry: Pick<IndexableRouteEntry, "path" | "section">): string {
  if (entry.section === "compliance" || /cbse|dpdp/.test(entry.path)) return "/brand/dronaiq-og-governance.png";
  if (entry.section === "platform" || entry.section === "solutions" || entry.section === "integrations") return "/brand/dronaiq-og-platform.png";
  return "/brand/dronaiq-og.png";
}
