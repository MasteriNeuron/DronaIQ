import type { TenantRecord } from "@/lib/tenant/types";

/**
 * Where a school's website lives. MilesWeb shared hosting cannot take a wildcard subdomain, so by default a school is
 * served from the platform host at /s/<slug> (dronaiq.in/s/dps-agra). Set SCHOOL_SUBDOMAINS=1 on hosting that can, to
 * go back to <slug>.dronaiq.in. A school's own verified domain always wins.
 */
export const SCHOOL_MOUNT = "/s";
export const schoolSubdomains = () => process.env.SCHOOL_SUBDOMAINS === "1";
export const schoolMountPath = (slug: string) => `${SCHOOL_MOUNT}/${slug}`;

/** The one public origin of a school. A custom domain counts only when its record says it was verified; otherwise the platform address is used. */
export function canonicalOrigin(t: Pick<TenantRecord, "slug" | "customDomain" | "customDomainVerified">, platformRoot = "dronaiq.in", customDomainVerified: boolean = t.customDomainVerified === true): string {
  if (t.customDomain && customDomainVerified) return `https://${t.customDomain}`;
  return schoolSubdomains() ? `https://${t.slug}.${platformRoot}` : `https://${platformRoot}${schoolMountPath(t.slug)}`;
}

/** The address to show people for a school's website, without the scheme (dronaiq.in/s/dps-agra). */
export const schoolSiteLabel = (t: Pick<TenantRecord, "slug" | "customDomain">, platformRoot = process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in") =>
  canonicalOrigin(t, platformRoot).replace(/^https:\/\//, "");

const xmlEscape = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

export function pagePath(slug: string): string {
  return slug === "" ? "/" : `/${slug}`;
}

export function buildSitemapXml(origin: string, entries: { path: string; lastmod?: string }[]): string {
  const urls = entries
    .map((e) => `<url><loc>${xmlEscape(origin + e.path)}</loc>${e.lastmod ? `<lastmod>${xmlEscape(e.lastmod.slice(0, 10))}</lastmod>` : ""}</url>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}

export function buildRobotsTxt(origin: string): string {
  return ["User-agent: *", "Allow: /", "Disallow: /api/", `Sitemap: ${origin}/sitemap.xml`, ""].join("\n");
}

/** JSON in <script> must not be able to close the tag or open a comment. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028|\u2029/g, "");
}

export function buildJsonLd(t: TenantRecord, origin: string, crumbs: { name: string; path: string }[]) {
  const sameAs = Array.isArray((t.brandConfig as { social?: unknown }).social)
    ? ((t.brandConfig as { social: { href?: string }[] }).social.map((s) => s.href).filter((h): h is string => typeof h === "string" && h.startsWith("https://")))
    : [];
  const contact = (t.brandConfig as { contact?: { phone?: string; email?: string; address?: string } }).contact ?? {};
  return [
    {
      "@context": "https://schema.org",
      "@type": t.institutionType === "college" ? "CollegeOrUniversity" : ["School", "EducationalOrganization"],
      name: t.name, url: origin,
      ...(contact.phone ? { telephone: contact.phone } : {}),
      ...(contact.email ? { email: contact.email } : {}),
      address: { "@type": "PostalAddress", addressLocality: t.city ?? undefined, addressRegion: t.state ?? undefined, addressCountry: "IN", ...(contact.address ? { streetAddress: contact.address } : {}) },
      ...(sameAs.length ? { sameAs } : {}),
    },
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: origin + c.path })),
    },
  ];
}
