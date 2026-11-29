import type { TenantRecord } from "@/lib/tenant/types";

export function canonicalOrigin(t: Pick<TenantRecord, "slug" | "customDomain">, platformRoot = "dronaiq.in", customDomainVerified = true): string {
  return t.customDomain && customDomainVerified ? `https://${t.customDomain}` : `https://${t.slug}.${platformRoot}`;
}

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
