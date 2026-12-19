import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { assertCanPublish, ConsentRequiredError, filterPublicGallery, isPubliclyRenderable, type MediaRecord } from "@/lib/gallery/guard";
import { selectGalleryItems } from "@/lib/gallery/items";
import { BLOCK_TYPES, selectRenderableBlocks, tr } from "@/lib/site/blocks";
import { decideHostRoute, tenantRewritePath } from "@/lib/tenant/routing";
import { buildJsonLd, buildRobotsTxt, buildSitemapXml, canonicalOrigin, jsonLdString, pagePath } from "@/lib/seo/site";
import { createMediaProvider, MediaPolicyError } from "@/lib/storage/mediaProvider";
import { buildProvisionPayload, ProvisionValidationError, THEME_IDS } from "@/lib/provisioning/provision";
import { demoCbseInput } from "@/lib/provisioning/demo";
import { DisclosureTable } from "@/components/site/blocks/DisclosureBlock";
import { safeHref, whatsappLink } from "@/lib/security/safeHref";
import type { PluginKey } from "@/lib/plugins/keys";
import type { TenantContext, TenantRecord } from "@/lib/tenant/types";

vi.mock("@/lib/tenant", () => {
  const mk = (slug: string, status = "active") => ({ tenant: { slug, status }, themeId: "royal-oxford", entitlements: {} });
  const m: Record<string, unknown> = { "alpha.dronaiq.in": mk("alpha"), "gone.dronaiq.in": mk("gone", "suspended"), "alpha.edu.in": mk("alpha") };
  return { tenantResolver: { resolve: async (h: string) => m[h] ?? null } };
});

const TA = "11111111-1111-4111-8111-111111111111";
const TB = "22222222-2222-4222-8222-222222222222";

const media = (o: Partial<MediaRecord> = {}): MediaRecord => ({
  id: "m", storageKey: `tenants/${TA}/public/a.webp`, kind: "image", album: null, caption: null, altText: "",
  containsStudents: true, parentalConsentVerified: false, isPublic: true, sortOrder: 0, ...o,
});

describe("DPDP gallery guard", () => {
  it.each([
    [{ isPublic: true, containsStudents: true, parentalConsentVerified: false }, false],
    [{ isPublic: true, containsStudents: true, parentalConsentVerified: true }, true],
    [{ isPublic: true, containsStudents: false, parentalConsentVerified: false }, true],
    [{ isPublic: false, containsStudents: false, parentalConsentVerified: true }, false],
  ])("%j -> renderable=%s", (m, ok) => expect(isPubliclyRenderable(m)).toBe(ok));

  it("only literal true counts as consent (truthy junk does not)", () => {
    expect(isPubliclyRenderable({ isPublic: true, containsStudents: true, parentalConsentVerified: "yes" as never })).toBe(false);
  });
  it("blocks unconsented student media from public rendering even if is_public slipped through", () => {
    const items = [media({ id: "ok", parentalConsentVerified: true }), media({ id: "bad" }), media({ id: "scenery", containsStudents: false })];
    expect(filterPublicGallery(items).map((m) => m.id)).toEqual(["ok", "scenery"]);
    expect(selectGalleryItems(items, TA, "https://cdn.example").map((x) => x.m.id)).toEqual(["ok", "scenery"]);
  });
  it("gallery never serves another tenant's objects", () => {
    const foreign = media({ id: "x", storageKey: `tenants/${TB}/public/a.webp`, containsStudents: false });
    expect(selectGalleryItems([foreign], TA, "https://cdn.example")).toHaveLength(0);
    expect(selectGalleryItems([media({ id: "p", storageKey: `tenants/${TA}/private/a.webp`, containsStudents: false })], TA, "https://cdn.example")).toHaveLength(0);
  });
  it("assertCanPublish throws ConsentRequiredError without consent", () => {
    expect(() => assertCanPublish({ containsStudents: true, parentalConsentVerified: false })).toThrow(ConsentRequiredError);
    expect(() => assertCanPublish({ containsStudents: true, parentalConsentVerified: true })).not.toThrow();
    expect(() => assertCanPublish({ containsStudents: false, parentalConsentVerified: false })).not.toThrow();
  });
});

describe("BlockRenderer selection is entitlement-aware", () => {
  const rows = [
    { id: "h", blockType: "hero", variant: "split", position: 2, enabled: true, content: { headline: "Hi" } },
    { id: "c", blockType: "cbse_disclosure", variant: null, position: 1, enabled: true, content: {} },
    { id: "off", blockType: "faculty", variant: null, position: 3, enabled: false, content: { members: [] } },
    { id: "bad", blockType: "academics", variant: null, position: 4, enabled: true, content: { stages: "nope" } },
    { id: "unk", blockType: "bitcoin_miner", variant: null, position: 5, enabled: true, content: {} },
  ];
  const active = (...keys: PluginKey[]) => (k: PluginKey) => keys.includes(k);

  it("renders in position order and drops disabled, malformed and unknown blocks", () => {
    expect(selectRenderableBlocks(rows, active("website_core", "cbse_disclosure")).map((b) => b.id)).toEqual(["c", "h"]);
  });
  it("drops the CBSE block when its plugin is not entitled", () => {
    expect(selectRenderableBlocks(rows, active("website_core")).map((b) => b.id)).toEqual(["h"]);
  });
  it("renders nothing without website_core", () => {
    expect(selectRenderableBlocks(rows, active("cbse_disclosure"))).toEqual([]);
  });
  it("knows exactly the 10 modules and localizes with English fallback", () => {
    expect(BLOCK_TYPES).toHaveLength(10);
    expect(tr({ en: "Hello", hi: "नमस्ते" }, "hi")).toBe("नमस्ते");
    expect(tr({ en: "Hello" }, "hi")).toBe("Hello");
    expect(tr("plain", "hi")).toBe("plain");
  });
});

describe("hostname routing & tenant isolation", () => {
  const tenant = (slug: string, status: TenantRecord["status"] = "active", domain: string | null = null): TenantContext => ({
    tenant: { id: `id-${slug}`, slug, customDomain: domain, institutionType: "k12_school", board: "CBSE", name: slug, city: null, state: null, studentBand: null, status, themeId: "royal-oxford", brandConfig: {} },
    themeId: "royal-oxford", entitlements: {},
  });
  const known: Record<string, TenantContext> = {
    "alpha.dronaiq.in": tenant("alpha"), "beta.dronaiq.in": tenant("beta"), "gone.dronaiq.in": tenant("gone", "suspended"),
    "alpha.edu.in": tenant("alpha", "active", "alpha.edu.in"), "trial.dronaiq.in": tenant("trial", "trial"),
  };
  const opts = { resolve: async (h: string) => known[h] ?? null, platformRoot: "dronaiq.in" };

  it("routes the platform hosts to platform routes", async () => {
    for (const h of ["dronaiq.in", "www.dronaiq.in", "DronaIQ.in:443", "app.dronaiq.in"]) expect((await decideHostRoute(h, opts)).kind, h).toBe("platform");
  });
  it("routes subdomains and verified custom domains of active/trial tenants to their own slug", async () => {
    const a = await decideHostRoute("alpha.dronaiq.in", opts), b = await decideHostRoute("beta.dronaiq.in", opts);
    expect(a).toMatchObject({ kind: "tenant", slug: "alpha" });
    expect(b).toMatchObject({ kind: "tenant", slug: "beta" });
    expect(await decideHostRoute("alpha.edu.in", opts)).toMatchObject({ kind: "tenant", slug: "alpha" });
    expect(await decideHostRoute("trial.dronaiq.in", opts)).toMatchObject({ kind: "tenant", slug: "trial" });
  });
  it("returns an identical, information-free not_found for unknown hosts and suspended tenants", async () => {
    const unknown = await decideHostRoute("nobody.dronaiq.in", opts);
    const suspended = await decideHostRoute("gone.dronaiq.in", opts);
    const unverifiedCustom = await decideHostRoute("unverified.example.org", opts);
    expect(unknown).toEqual({ kind: "not_found" });
    expect(suspended).toEqual({ kind: "not_found" });
    expect(unverifiedCustom).toEqual({ kind: "not_found" });
    expect(JSON.stringify(suspended)).not.toContain("id-gone");
  });
  it("rejects malformed and injection-style hosts", async () => {
    for (const h of ["", null, "alpha.dronaiq.in/../beta", "a b.dronaiq.in", "alpha.dronaiq.in@evil.com", "beta.alpha.dronaiq.in"]) {
      expect((await decideHostRoute(h as string, opts)).kind, String(h)).not.toBe("tenant");
    }
  });
  it("rewrite path is derived from the resolved slug only", () => {
    expect(tenantRewritePath("alpha", "/")).toBe("/sites/alpha");
    expect(tenantRewritePath("alpha", "/about")).toBe("/sites/alpha/about");
  });
});

describe("proxy (host router)", () => {
  const run = async (url: string, host: string, headers: Record<string, string> = {}) => {
    const { proxy } = await import("@/proxy");
    return proxy(new NextRequest(url, { headers: { host, ...headers } }));
  };
  const rewritten = (r: Response) => r.headers.get("x-middleware-rewrite");

  it("rewrites tenant hosts internally without changing the browser URL", async () => {
    expect(rewritten(await run("https://alpha.dronaiq.in/about?x=1", "alpha.dronaiq.in"))).toContain("/sites/alpha/about?x=1");
    expect(rewritten(await run("https://alpha.edu.in/", "alpha.edu.in"))).toContain("/sites/alpha");
  });
  it("sends the sitemap and robots of a host to that host's tenant only", async () => {
    expect(rewritten(await run("https://alpha.dronaiq.in/sitemap.xml", "alpha.dronaiq.in"))).toContain("/sites/alpha/sitemap.xml");
    expect(rewritten(await run("https://alpha.dronaiq.in/robots.txt", "alpha.dronaiq.in"))).toContain("/sites/alpha/robots.txt");
  });
  it("lets platform hosts through untouched", async () => {
    expect(rewritten(await run("https://dronaiq.in/", "dronaiq.in"))).toBeNull();
  });
  it("404s unknown hosts and suspended tenants identically", async () => {
    expect(rewritten(await run("https://x.dronaiq.in/", "x.dronaiq.in"))).toContain("/__unknown_host");
    expect(rewritten(await run("https://gone.dronaiq.in/", "gone.dronaiq.in"))).toContain("/__unknown_host");
  });
  it("blocks direct access to the internal /sites tree on every host", async () => {
    expect(rewritten(await run("https://alpha.dronaiq.in/sites/beta", "alpha.dronaiq.in"))).toContain("/__unknown_host");
    expect(rewritten(await run("https://dronaiq.in/sites/alpha", "dronaiq.in"))).toContain("/__unknown_host");
  });
  it("does not rewrite API routes, and strips a spoofed tenant header", async () => {
    const r = await run("https://alpha.dronaiq.in/api/enquiry", "alpha.dronaiq.in", { "x-dq-tenant-slug": "beta" });
    expect(rewritten(r)).toBeNull();
    expect(r.headers.get("x-middleware-request-x-dq-tenant-slug")).toBeNull();
  });
  it("sets a nonce CSP on every response", async () => {
    const r = await run("https://dronaiq.in/", "dronaiq.in");
    expect(r.headers.get("content-security-policy")).toMatch(/script-src[^;]*'nonce-/);
  });
});

describe("per-tenant SEO", () => {
  const t = (slug: string, customDomain: string | null = null): TenantRecord => ({
    id: slug, slug, customDomain, institutionType: "k12_school", board: "CBSE", name: `${slug} school`, city: "Jaipur", state: "Rajasthan",
    studentBand: null, status: "active", themeId: "royal-oxford", brandConfig: { contact: { phone: "+91 1", email: "a@b.in", address: "Road 1" }, social: [{ href: "https://youtube.com/x" }, { href: "javascript:alert(1)" }] },
  });
  it("canonical origin is the verified custom domain, else the platform subdomain", () => {
    // MilesWeb has no wildcard subdomains: schools live at dronaiq.in/s/<slug> unless SCHOOL_SUBDOMAINS=1
    expect(canonicalOrigin(t("alpha"))).toBe("https://dronaiq.in/s/alpha");
    // Changed contract (slice 2A.1): a custom domain is trusted only when the record says it was verified. Before, the helper
    // assumed every custom domain was verified, so an unverified domain could appear in canonical URLs and sitemaps.
    expect(canonicalOrigin({ ...t("alpha", "alpha.edu.in"), customDomainVerified: true })).toBe("https://alpha.edu.in");
    expect(canonicalOrigin(t("alpha", "alpha.edu.in"))).toBe("https://dronaiq.in/s/alpha");
    expect(canonicalOrigin(t("alpha", "alpha.edu.in"), "dronaiq.in", false)).toBe("https://dronaiq.in/s/alpha");
    process.env.SCHOOL_SUBDOMAINS = "1";
    try { expect(canonicalOrigin(t("alpha"))).toBe("https://alpha.dronaiq.in"); } finally { delete process.env.SCHOOL_SUBDOMAINS; }
  });
  it("sitemaps contain only that tenant's origin, with escaped URLs", () => {
    const xml = buildSitemapXml("https://alpha.dronaiq.in", [{ path: pagePath(""), lastmod: "2026-11-01T00:00:00Z" }, { path: "/a&b" }]);
    expect(xml).toContain("<loc>https://alpha.dronaiq.in/</loc>");
    expect(xml).toContain("/a&amp;b");
    expect(xml).not.toContain("beta");
  });
  it("robots points at the tenant's own sitemap and hides /api", () => {
    const r = buildRobotsTxt("https://alpha.dronaiq.in");
    expect(r).toContain("Sitemap: https://alpha.dronaiq.in/sitemap.xml");
    expect(r).toContain("Disallow: /api/");
  });
  it("emits School + BreadcrumbList JSON-LD, dropping non-https sameAs and neutralising </script>", () => {
    const [school, crumbs] = buildJsonLd(t("alpha"), "https://alpha.dronaiq.in", [{ name: "Home", path: "/" }, { name: "Disclosure", path: "/mandatory-public-disclosure" }]) as Record<string, unknown>[];
    expect(school!["@type"]).toEqual(["School", "EducationalOrganization"]);
    expect(school!.sameAs).toEqual(["https://youtube.com/x"]);
    expect((crumbs!["@type"])).toBe("BreadcrumbList");
    expect(jsonLdString({ n: "</script><script>alert(1)" })).not.toContain("</script>");
  });
});

describe("media provider (S3-compatible)", () => {
  const cfg = { endpoint: "https://s3.example-b2.test", region: "us-west-004", bucket: "dronaiq-media", accessKeyId: "AKIATEST", secretAccessKey: "secret", publicBaseUrl: "https://media.dronaiq.in" };
  const p = createMediaProvider(cfg);

  it("presigns uploads under the tenant's own prefix, with signed type/cache headers", async () => {
    const r = await p.presignUpload({ tenantId: TA, visibility: "public", contentType: "image/webp", size: 1000 });
    expect(r.key).toMatch(new RegExp(`^tenants/${TA}/public/[0-9a-f-]{36}\\.webp$`));
    expect(r.url).toContain("s3.example-b2.test");
    expect(r.url).toContain("X-Amz-Signature=");
    expect(r.headers["Cache-Control"]).toContain("immutable");
    const priv = await p.presignUpload({ tenantId: TA, visibility: "private", contentType: "application/pdf", size: 1000 });
    expect(priv.key).toContain(`/private/`);
    expect(priv.headers["Cache-Control"]).toContain("no-store");
  });
  it("rejects disallowed types, oversize files and invalid tenants", async () => {
    await expect(p.presignUpload({ tenantId: TA, visibility: "public", contentType: "text/html", size: 10 })).rejects.toBeInstanceOf(MediaPolicyError);
    await expect(p.presignUpload({ tenantId: TA, visibility: "public", contentType: "image/png", size: 50 * 1024 * 1024 })).rejects.toBeInstanceOf(MediaPolicyError);
    await expect(p.presignUpload({ tenantId: "../x", visibility: "public", contentType: "image/png", size: 10 })).rejects.toBeInstanceOf(MediaPolicyError);
  });
  it("read URLs are tenant-scoped and capped at 15 minutes", async () => {
    await expect(p.presignRead({ tenantId: TA, key: `tenants/${TB}/private/x.pdf` })).rejects.toBeInstanceOf(MediaPolicyError);
    await expect(p.presignRead({ tenantId: TA, key: `tenants/${TA}/private/../../${TB}/x.pdf` })).rejects.toBeInstanceOf(MediaPolicyError);
    const url = await p.presignRead({ tenantId: TA, key: `tenants/${TA}/private/x.pdf`, expiresIn: 86_400 });
    expect(Number(new URL(url).searchParams.get("X-Amz-Expires"))).toBeLessThanOrEqual(900);
  });
  it("public URLs exist only for the tenant's public/ objects", () => {
    expect(p.publicUrl(TA, `tenants/${TA}/public/a.webp`)).toBe(`https://media.dronaiq.in/tenants/${TA}/public/a.webp`);
    expect(() => p.publicUrl(TA, `tenants/${TA}/private/a.pdf`)).toThrow(MediaPolicyError);
    expect(() => p.publicUrl(TA, `tenants/${TB}/public/a.webp`)).toThrow(MediaPolicyError);
  });
});

describe("provisioning payload", () => {
  const base = { slug: "new-school", name: "New School", board: "CBSE" as const, contact: { address: "Somewhere" } };
  it("builds a complete default site from configuration alone", () => {
    const p = buildProvisionPayload({ ...base, plugins: ["cbse_disclosure", "admission_crm"], themeId: "scholar-burgundy" });
    expect(p.tenant.theme_id).toBe("scholar-burgundy");
    expect(p.entitlements.map((e) => e.plugin_key).sort()).toEqual(["admission_crm", "cbse_disclosure", "website_core"]);
    expect(p.global_blocks.map((b) => b.block_type).sort()).toEqual(["footer", "header"]);
    expect(p.pages[0]!.blocks.map((b) => b.block_type)).toContain("cbse_disclosure");
    expect(p.disclosures.length).toBeGreaterThan(20); // Appendix IX skeleton
  });
  it("omits CBSE content and disclosure nav when the plugin is not enabled", () => {
    const p = buildProvisionPayload(base);
    expect(p.pages[0]!.blocks.map((b) => b.block_type)).not.toContain("cbse_disclosure");
    expect(p.disclosures).toHaveLength(0);
    expect(JSON.stringify(p.global_blocks)).not.toContain("mandatory-public-disclosure");
  });
  it("refuses bad slugs, unknown plugins/themes and malformed block content before touching the DB", () => {
    expect(() => buildProvisionPayload({ ...base, slug: "Bad Slug" })).toThrow(ProvisionValidationError);
    expect(() => buildProvisionPayload({ ...base, plugins: ["nope" as never] })).toThrow(ProvisionValidationError);
    expect(() => buildProvisionPayload({ ...base, themeId: "neon" as never })).toThrow(ProvisionValidationError);
    expect(() => buildProvisionPayload({ ...base, overrides: { pages: [{ slug: "", title: "H", blocks: [{ block_type: "academics", content: { stages: [] } }] } as never] } })).toThrow(ProvisionValidationError);
  });
  it("demo-cbse exercises all 10 blocks, all 5 Appendix IX sections and every theme id", () => {
    const p = buildProvisionPayload(demoCbseInput());
    const types = new Set([...p.global_blocks, ...p.pages.flatMap((x) => x.blocks)].map((b) => b.block_type));
    expect([...types].sort()).toEqual([...BLOCK_TYPES].sort());
    expect(new Set(p.disclosures.map((d) => d.section)).size).toBe(5);
    expect(p.tenant.brand_config).toMatchObject({ allowThemePreview: true });
    const keys = p.disclosures.map((d) => d.item_key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(p.media.some((m) => m.is_public && m.contains_students && !m.parental_consent_verified)).toBe(false);
  });
  it("themes.css, THEME_IDS and the DB enum agree on the 5 presets", () => {
    const css = readFileSync(join(process.cwd(), "styles/themes.css"), "utf8");
    const inCss = [...css.matchAll(/\[data-theme="([a-z-]+)"\]/g)].map((m) => m[1]);
    for (const id of THEME_IDS) expect(inCss, id).toContain(id);
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261128000006_site_prereqs.sql"), "utf8");
    for (const id of THEME_IDS) expect(sql, id).toContain(`'${id}'`);
    expect(THEME_IDS).toHaveLength(5);
  });
});

describe("rendering & links", () => {
  it("renders only the given tenant's disclosure rows", () => {
    const html = renderToStaticMarkup(createElement(DisclosureTable, { env: {
      tenantId: TA, tenantName: "A", lang: "en", query: {}, basePath: "/", canEnquire: false, media: [], navPages: [],
      disclosures: [{ id: "1", section: "general_information", itemKey: "k", label: "Affiliation No. A-123", value: "A-123", documentUrl: "javascript:alert(1)", selfAttested: true, issuedOn: null, expiryDate: null, displayOrder: 1 }],
    } }));
    expect(html).toContain("Affiliation No. A-123");
    expect(html).not.toContain("javascript:");
  });
  it("safeHref blocks script URLs and whatsappLink normalises Indian numbers", () => {
    expect(safeHref("javascript:alert(1)")).toBe("#");
    expect(safeHref("//evil.com")).toBe("#");
    expect(safeHref("https://ok.example/x")).toBe("https://ok.example/x");
    expect(safeHref("/mandatory-public-disclosure")).toBe("/mandatory-public-disclosure");
    expect(whatsappLink("98765 43210", "hi")).toBe("https://wa.me/919876543210?text=hi");
    expect(whatsappLink("12")).toBeNull();
  });
});

describe("strict CSP friendliness", () => {
  it("no component uses inline style attributes (the CSP has no 'unsafe-inline' for styles)", () => {
    const walkTsx = (d: string): string[] => readdirSync(d).flatMap((n) => {
      const p = join(d, n);
      return statSync(p).isDirectory() ? walkTsx(p) : n.endsWith(".tsx") ? [p] : [];
    });
    for (const dir of ["components", "app"]) for (const f of walkTsx(join(process.cwd(), dir))) expect(readFileSync(f, "utf8"), f).not.toMatch(/\sstyle=\{/);
  });
});

describe("secrets stay server-side; no heavy 3D", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
    if (["node_modules", ".next", "tests", ".git"].includes(n)) return [];
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
  const files = walk(process.cwd());
  it("S3 secrets are only referenced by the storage provider", () => {
    for (const f of files) if (/S3_SECRET_ACCESS_KEY/.test(readFileSync(f, "utf8"))) expect(f).toMatch(/lib[\\/]storage[\\/]mediaProvider\.ts$/);
  });
  it("client components never import storage, admin or server-only modules", () => {
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      if (/^["']use client["']/m.test(s)) expect(s, f).not.toMatch(/storage\/mediaProvider|supabase\/admin|server-only|@aws-sdk/);
    }
  });
  it("no Three.js/WebGL dependency or usage", () => {
    const pkg = readFileSync(join(process.cwd(), "package.json"), "utf8");
    expect(pkg).not.toMatch(/"(three|@react-three\/[\w-]+|ogl|babylonjs)"/);
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/from ["']three["']|getContext\(["']webgl/);
  });
});
