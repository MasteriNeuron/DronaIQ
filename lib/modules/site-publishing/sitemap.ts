import { canonicalOrigin } from "@/lib/seo/site";

export interface SitemapRow { kind: string; path: string; lastmod: string | null }
export interface SiteDomain { slug: string; custom_domain: string | null; verified: boolean }
/** Routes this deployment can actually render. A path whose route does not exist is never listed. */
export interface SiteRouteCapabilities { circulars: boolean; disclosures: boolean }
/** Today the school site renders pages and the disclosure page; circular pages have no route yet (frontend phase). */
export const CURRENT_ROUTES: SiteRouteCapabilities = { circulars: false, disclosures: true };

export const MAX_SITEMAP_URLS = 5000;
const SEGMENT = /^[a-z0-9]+(?:[a-z0-9_-]*[a-z0-9])?$/;

/** Accepts only clean absolute paths (lowercase segments, no dot segments, no empty segments, no query or fragment); returns the encoded path or null. */
export function safeSitePath(path: string): string | null {
  if (path === "/") return "/";
  if (!path.startsWith("/") || path.length > 300 || path.endsWith("/")) return null;
  const segs = path.slice(1).split("/");
  if (!segs.every((s) => SEGMENT.test(s))) return null;
  return "/" + segs.map(encodeURIComponent).join("/");
}

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const day = (iso: string | null): string | null => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null; };

/** Turns database rows into the entries to publish: filters by what can be rendered, validates and de-duplicates paths, bounds the count. */
export function selectSitemapEntries(rows: SitemapRow[], routes: SiteRouteCapabilities = CURRENT_ROUTES, extraPaths: string[] = []): { path: string; lastmod: string | null }[] {
  const seen = new Map<string, string | null>();
  const all: SitemapRow[] = [...rows, ...extraPaths.map((p) => ({ kind: "extra", path: p, lastmod: null }))];
  for (const r of all) {
    if (r.kind === "circular" && !routes.circulars) continue;
    if (r.kind === "disclosures" && !routes.disclosures) continue;
    const p = safeSitePath(r.path);
    if (!p) continue;
    const lm = day(r.lastmod);
    if (!seen.has(p)) { if (seen.size >= MAX_SITEMAP_URLS) break; seen.set(p, lm); } else if (seen.get(p) === null) seen.set(p, lm);
  }
  return [...seen].map(([path, lastmod]) => ({ path, lastmod }));
}

export function renderSitemapXml(origin: string, entries: { path: string; lastmod: string | null }[]): string {
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9/_-]*)?$/.test(origin)) throw new Error("invalid origin");
  const urls = entries.map((e) => `<url><loc>${xml(origin + e.path)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ""}</url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}

/** The one canonical origin of a school: its verified custom domain, otherwise the platform address. An unverified domain is never used. */
export function schoolOrigin(d: SiteDomain, platformRoot = process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in"): string {
  return canonicalOrigin({ slug: d.slug, customDomain: d.custom_domain }, platformRoot, d.verified);
}
