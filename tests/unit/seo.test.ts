import { describe, expect, it, vi, afterEach } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import {
  CANONICAL_PRODUCTION_ORIGIN,
  canonicalUrl,
  normalizePlatformPath,
  resolveCanonicalSiteUrl,
  resolveDemoSiteUrl,
  SITE_URL,
} from "@/lib/seo/platform";
import {
  EXCLUDED_ROUTES,
  getSitemapEntries,
  INDEXABLE_PATHS,
  INDEXABLE_ROUTES,
  isIndexablePlatformUrl,
} from "@/lib/seo/registry";
import {
  INDEXNOW_MAX_URLS_PER_BATCH,
  IndexNowConfigurationError,
  IndexNowValidationError,
  buildIndexNowPayload,
  indexNowKeyPath,
  indexNowKeyUrl,
  isMatchingIndexNowKeyFile,
  parseIndexNowKey,
  submitIndexNow,
  validateIndexNowUrls,
} from "@/lib/seo/indexnow";
import {
  ORGANIZATION_ID,
  WEBSITE_ID,
  buildBreadcrumbListSchema,
  buildFaqPageSchema,
  buildOrganizationSchema,
  buildSoftwareApplicationSchema,
  buildWebsiteSchema,
} from "@/lib/seo/schema";
import { jsonLdString } from "@/lib/seo/site";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { COMPANY, INTEGRATIONS, MODULES, PHILOSOPHY, RESOURCES, SOLUTIONS, WEBSITES } from "@/lib/marketing/catalog";

import { metadata as homeMetadata } from "@/app/(marketing)/page";
import { metadata as platformMetadata } from "@/app/(marketing)/platform/page";
import { generateMetadata as platformSlugMetadata } from "@/app/(marketing)/platform/[slug]/page";
import { generateMetadata as solutionSlugMetadata } from "@/app/(marketing)/solutions/[slug]/page";
import { metadata as integrationsMetadata } from "@/app/(marketing)/integrations/page";
import { generateMetadata as integrationSlugMetadata } from "@/app/(marketing)/integrations/[slug]/page";
import { generateMetadata as websiteSlugMetadata } from "@/app/(marketing)/websites/[slug]/page";
import { generateMetadata as philosophySlugMetadata } from "@/app/(marketing)/philosophy/[slug]/page";
import { metadata as productTourMetadata } from "@/app/(marketing)/resources/product-tour/page";
import { generateMetadata as resourceSlugMetadata } from "@/app/(marketing)/resources/[slug]/page";
import { generateMetadata as companySlugMetadata } from "@/app/(marketing)/company/[slug]/page";
import { metadata as dpdpMetadata } from "@/app/(marketing)/dpdp-readiness-check/page";
import { metadata as faqMetadata } from "@/app/(marketing)/faq/page";
import { metadata as siteMapMetadata } from "@/app/(marketing)/site-map/page";
import { metadata as supportMetadata } from "@/app/(marketing)/support/page";
import { metadata as privacyMetadata } from "@/app/(marketing)/legal/privacy-policy/page";
import { metadata as termsMetadata } from "@/app/(marketing)/legal/terms/page";
import { metadata as refundMetadata } from "@/app/(marketing)/legal/refund-policy/page";
import { metadata as deliveryMetadata } from "@/app/(marketing)/legal/service-delivery/page";
import { metadata as grievanceMetadata } from "@/app/(marketing)/legal/grievance-redressal/page";
import { metadata as cookieMetadata } from "@/app/(marketing)/legal/cookie-policy/page";
import { metadata as collegesMetadata } from "@/app/(marketing)/colleges/page";
import { metadata as demoLayoutMetadata } from "@/app/demo/layout";
import { metadata as demoMetadata } from "@/app/demo/page";
import { metadata as demoDisclosureMetadata } from "@/app/demo/mandatory-public-disclosure/page";
import { metadata as loginMetadata } from "@/app/(auth)/login/page";
import { metadata as signupMetadata } from "@/app/(auth)/signup/page";
import { metadata as forgotMetadata } from "@/app/(auth)/forgot-password/page";
import { metadata as resetMetadata } from "@/app/(auth)/reset-password/page";
import { metadata as onboardingMetadata } from "@/app/onboarding/page";
import { metadata as invoiceMetadata } from "@/app/portal/principal/billing/invoices/[id]/page";

const ROOT = process.cwd();

describe("6.1 canonical site configuration", () => {
  it("resolves canonical production origin without trailing slash", () => {
    expect(SITE_URL).toBe("https://dronaiq.in");
    expect(resolveCanonicalSiteUrl(undefined, { allowDevOrigins: false })).toBe(CANONICAL_PRODUCTION_ORIGIN);
    expect(resolveCanonicalSiteUrl("https://dronaiq.in/", { allowDevOrigins: false })).toBe("https://dronaiq.in");
    expect(resolveCanonicalSiteUrl("https://DRONAIQ.in", { allowDevOrigins: false })).toBe("https://dronaiq.in");
  });

  it("rejects malformed, http, www, localhost, path, and unexpected production origins", () => {
    for (const bad of [
      "not-a-url",
      "http://dronaiq.in",
      "https://www.dronaiq.in",
      "http://localhost:3000",
      "https://localhost:3000",
      "https://127.0.0.1",
      "https://192.168.1.10",
      "https://dronaiq.local",
      "https://staging.dronaiq.in",
      "https://evil.example.com",
      "https://dronaiq.in/subpath",
      "https://dronaiq.in/?utm=1",
      "https://user:pass@dronaiq.in",
      "https://dronaiq.in:8443",
    ]) {
      expect(() => resolveCanonicalSiteUrl(bad, { allowDevOrigins: false }), bad).toThrow();
    }
    expect(() => resolveDemoSiteUrl("http://localhost:3000", { allowDevOrigins: false })).toThrow();
    expect(() => resolveDemoSiteUrl("https://evil.com", { allowDevOrigins: false })).toThrow();
  });

  it("normalizes paths and builds self-consistent canonical URLs", () => {
    expect(normalizePlatformPath("")).toBe("/");
    expect(normalizePlatformPath("/")).toBe("/");
    expect(normalizePlatformPath("/pricing/")).toBe("/pricing");
    expect(normalizePlatformPath("//platform//fee-management/")).toBe("/platform/fee-management");
    expect(canonicalUrl("/")).toBe("https://dronaiq.in");
    expect(canonicalUrl("/pricing/")).toBe("https://dronaiq.in/pricing");
  });
});

describe("6.2 & 6.4 route indexability registry and sitemap integrity", () => {
  it("contains only valid, unique, canonical HTTPS URLs with no excluded routes", () => {
    const entries = sitemap();
    const registryEntries = getSitemapEntries();
    expect(entries).toEqual(registryEntries);
    expect(entries.length).toBe(INDEXABLE_ROUTES.length);
    expect(entries.length).toBe(78);

    const seen = new Set<string>();
    for (const item of entries) {
      expect(item.url.startsWith("https://dronaiq.in")).toBe(true);
      expect(item.url).not.toMatch(/localhost|www\.|http:\/\/|\?|#/);
      if (item.url !== "https://dronaiq.in") {
        expect(item.url.endsWith("/")).toBe(false);
      }
      expect(item.lastModified).toBeUndefined();
      expect(isIndexablePlatformUrl(item.url)).toBe(true);
      expect(seen.has(item.url), item.url).toBe(false);
      seen.add(item.url);

      const p = new URL(item.url).pathname;
      for (const blocked of ["/colleges", "/demo", "/login", "/signup", "/forgot-password", "/reset-password", "/onboarding", "/portal", "/dashboard", "/admin", "/hq", "/api", "/sites"]) {
        expect(p === blocked || p.startsWith(`${blocked}/`), `${item.url} matches excluded prefix ${blocked}`).toBe(false);
      }
    }
  });

  it("explicitly classifies excluded routes", () => {
    const patterns = EXCLUDED_ROUTES.map((r) => r.pattern);
    for (const expected of ["/demo", "/demo/school", "/demo/mandatory-public-disclosure", "/login", "/signup", "/portal/*", "/hq/*", "/api/*"]) {
      expect(patterns).toContain(expected);
    }
    expect(INDEXABLE_PATHS.has("/colleges")).toBe(false);
    expect(INDEXABLE_PATHS.has("/demo")).toBe(false);
    expect(INDEXABLE_PATHS.has("/login")).toBe(false);
    expect(INDEXABLE_PATHS.has("/signup")).toBe(false);
  });

  it("generates valid sitemap XML semantics without fabricated timestamps", () => {
    const urls = sitemap().map((x) => x.url);
    expect(urls).toContain("https://dronaiq.in");
    expect(urls).toContain("https://dronaiq.in/resources/product-tour");
    expect(urls.filter((u) => u === "https://dronaiq.in/resources/product-tour")).toHaveLength(1);
  });
});

describe("6.3 robots.txt vs indexing directives", () => {
  it("declares canonical sitemap and keeps noindex routes crawlable", () => {
    const r = robots();
    expect(r.sitemap).toBe("https://dronaiq.in/sitemap.xml");
    const rules = Array.isArray(r.rules) ? r.rules : [r.rules];
    expect(rules[0]?.allow).toBe("/");
    const disallow = Array.isArray(rules[0]?.disallow) ? rules[0].disallow : [rules[0]?.disallow];
    expect(disallow).toContain("/api/");
    expect(disallow).toContain("/auth/");
    // Crawlers must be able to fetch noindex pages so Google/Bing can see the directive
    expect(disallow).not.toContain("/colleges");
    expect(disallow).not.toContain("/demo");
    expect(disallow).not.toContain("/login");
    expect(disallow).not.toContain("/signup");
    expect(disallow).not.toContain("/");
    expect(JSON.stringify(r)).not.toContain("INDEXNOW");
    expect(JSON.stringify(r)).not.toContain(".txt");
  });
});

describe("8.1 & 8.2 page-specific metadata, canonicals, and social images", () => {
  it("ensures every indexable marketing route has unique title, unique description, canonical matching sitemap, and valid 1200x630 OG image", async () => {
    const collected: Array<{ path: string; meta: Awaited<ReturnType<typeof platformSlugMetadata>> }> = [];

    collected.push({ path: "/", meta: homeMetadata });
    collected.push({ path: "/platform", meta: platformMetadata });
    for (const m of MODULES) {
      collected.push({ path: `/platform/${m.slug}`, meta: await platformSlugMetadata({ params: Promise.resolve({ slug: m.slug }) }) });
    }
    for (const s of SOLUTIONS) {
      collected.push({ path: `/solutions/${s.slug}`, meta: await solutionSlugMetadata({ params: Promise.resolve({ slug: s.slug }) }) });
    }
    collected.push({ path: "/integrations", meta: integrationsMetadata });
    for (const i of INTEGRATIONS) {
      collected.push({ path: `/integrations/${i.slug}`, meta: await integrationSlugMetadata({ params: Promise.resolve({ slug: i.slug }) }) });
    }
    for (const w of WEBSITES) {
      collected.push({ path: `/websites/${w.slug}`, meta: await websiteSlugMetadata({ params: Promise.resolve({ slug: w.slug }) }) });
    }
    for (const p of PHILOSOPHY) {
      collected.push({ path: `/philosophy/${p.slug}`, meta: await philosophySlugMetadata({ params: Promise.resolve({ slug: p.slug }) }) });
    }
    collected.push({ path: "/resources/product-tour", meta: productTourMetadata });
    // the old /resources/faqs page redirects to /faq and is not in the sitemap
    for (const r of RESOURCES.filter((x) => x.slug !== "product-tour" && x.slug !== "faqs")) {
      collected.push({ path: `/resources/${r.slug}`, meta: await resourceSlugMetadata({ params: Promise.resolve({ slug: r.slug }) }) });
    }
    for (const c of COMPANY) {
      collected.push({ path: `/company/${c.slug}`, meta: await companySlugMetadata({ params: Promise.resolve({ slug: c.slug }) }) });
    }
    collected.push({ path: "/dpdp-readiness-check", meta: dpdpMetadata });
    collected.push({ path: "/faq", meta: faqMetadata });
    collected.push({ path: "/site-map", meta: siteMapMetadata });
    collected.push({ path: "/support", meta: supportMetadata });
    for (const [path, meta] of [["/legal/privacy-policy", privacyMetadata], ["/legal/terms", termsMetadata], ["/legal/refund-policy", refundMetadata], ["/legal/service-delivery", deliveryMetadata], ["/legal/grievance-redressal", grievanceMetadata], ["/legal/cookie-policy", cookieMetadata]] as const) collected.push({ path, meta });

    // Import pricing page metadata statically from file source/module (avoid Next dynamic bailout if DB unconfigured)
    const pricingSrc = readFileSync(join(ROOT, "app/(marketing)/pricing/page.tsx"), "utf8");
    expect(pricingSrc).toContain('path: "/pricing"');

    const titles = new Set<string>();
    const descriptions = new Set<string>();

    for (const { path, meta } of collected) {
      const rawTitle = typeof meta.title === "string" ? meta.title : (meta.title as { absolute?: string } | null)?.absolute ?? "";
      expect(rawTitle.length, `missing title on ${path}`).toBeGreaterThan(3);
      expect(titles.has(rawTitle), `duplicate title "${rawTitle}" at ${path}`).toBe(false);
      titles.add(rawTitle);

      const desc = meta.description ?? "";
      expect(desc.length, `short description on ${path}`).toBeGreaterThanOrEqual(40);
      expect(descriptions.has(desc), `duplicate description on ${path}`).toBe(false);
      descriptions.add(desc);

      expect(meta.alternates?.canonical, `canonical on ${path}`).toBe(canonicalUrl(path));
      expect(meta.robots, `robots on ${path}`).toEqual({ index: true, follow: true });

      const ogImages = Array.isArray(meta.openGraph?.images) ? meta.openGraph.images : meta.openGraph?.images ? [meta.openGraph.images] : [];
      expect(ogImages.length, `og:image missing on ${path}`).toBeGreaterThan(0);
      const firstImg = ogImages[0] as { url: string; width?: number; height?: number; alt?: string };
      expect(firstImg.url.startsWith("https://dronaiq.in/brand/")).toBe(true);
      expect(firstImg.width).toBe(1200);
      expect(firstImg.height).toBe(630);
      expect((firstImg.alt ?? "").length).toBeGreaterThan(10);

      const localFile = join(ROOT, "public", new URL(firstImg.url).pathname);
      expect(existsSync(localFile), `missing asset ${localFile}`).toBe(true);
      expect(statSync(localFile).size).toBeGreaterThan(5000);
    }

    // Include pricing page so all 77 sitemap routes are accounted for
    expect(collected.length + 1).toBe(sitemap().length);
  });

  it("enforces noindex metadata across non-indexable public, auth, demo, and invoice routes", () => {
    for (const [name, meta, expectedCanonical] of [
      ["/colleges", collegesMetadata, "https://dronaiq.in/colleges"],
      ["demo layout", demoLayoutMetadata, "https://dronaiq.in/demo"],
      ["/demo", demoMetadata, "https://dronaiq.in/demo"],
      ["/demo/mandatory-public-disclosure", demoDisclosureMetadata, "https://dronaiq.in/demo/mandatory-public-disclosure"],
      ["/login", loginMetadata, "https://dronaiq.in/login"],
      ["/signup", signupMetadata, "https://dronaiq.in/signup"],
      ["/forgot-password", forgotMetadata, "https://dronaiq.in/forgot-password"],
      ["/reset-password", resetMetadata, "https://dronaiq.in/reset-password"],
    ] as const) {
      expect((meta.robots as { index?: boolean })?.index, name).toBe(false);
      expect(meta.alternates?.canonical, name).toBe(expectedCanonical);
    }
    expect((onboardingMetadata.robots as { index?: boolean })?.index).toBe(false);
    expect((invoiceMetadata.robots as { index?: boolean })?.index).toBe(false);
  });
});

describe("6.3, 6.5 & 7.1 proxy canonical redirects, X-Robots-Tag, and IndexNow key delivery", () => {
  const prevKey = process.env.INDEXNOW_KEY;
  afterEach(() => {
    if (prevKey === undefined) delete process.env.INDEXNOW_KEY;
    else process.env.INDEXNOW_KEY = prevKey;
  });

  const callProxy = async (url: string, headers: Record<string, string> = {}) => {
    const { proxy } = await import("@/proxy");
    return proxy(new NextRequest(url, { headers }));
  };

  it("redirects www and plain http requests on the platform host cleanly with 308", async () => {
    const www = await callProxy("https://www.dronaiq.in/pricing?utm_source=test", { host: "www.dronaiq.in" });
    expect(www.status).toBe(308);
    expect(www.headers.get("location")).toBe("https://dronaiq.in/pricing?utm_source=test");

    const httpReq = await callProxy("http://dronaiq.in/platform", { host: "dronaiq.in", "x-forwarded-proto": "http" });
    expect(httpReq.status).toBe(308);
    expect(httpReq.headers.get("location")).toBe("https://dronaiq.in/platform");

    const upper = await callProxy("https://dronaiq.in/Pricing?utm_source=ad", { host: "dronaiq.in" });
    expect(upper.status).toBe(308);
    expect(upper.headers.get("location")).toBe("https://dronaiq.in/pricing?utm_source=ad");
  });

  it("sets X-Robots-Tag on authenticated, API, auth, demo, and excluded public pages", async () => {
    for (const p of ["/portal/principal", "/hq/billing", "/dashboard", "/onboarding", "/login", "/signup", "/colleges", "/api/health"]) {
      const r = await callProxy(`https://dronaiq.in${p}`, { host: "dronaiq.in" });
      expect(r.headers.get("x-robots-tag"), p).toBe("noindex, nofollow");
    }
    const demo = await callProxy("https://dronaiq.in/demo?theme=royal-oxford", { host: "dronaiq.in" });
    expect(demo.headers.get("x-robots-tag")).toBe("noindex, follow");

    const home = await callProxy("https://dronaiq.in/", { host: "dronaiq.in" });
    expect(home.headers.get("x-robots-tag")).toBeNull();
  });

  it("serves IndexNow key file strictly at /<INDEXNOW_KEY>.txt on the canonical platform host", async () => {
    process.env.INDEXNOW_KEY = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
    const ok = await callProxy(`https://dronaiq.in/${process.env.INDEXNOW_KEY}.txt`, { host: "dronaiq.in" });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/plain");
    expect(await ok.text()).toBe(process.env.INDEXNOW_KEY);

    const wrongKey = await callProxy("https://dronaiq.in/wrongkey1234.txt", { host: "dronaiq.in" });
    expect(wrongKey.status).toBe(200);
    expect(wrongKey.headers.get("content-type")).toBeNull();

    expect(isMatchingIndexNowKeyFile(`/${process.env.INDEXNOW_KEY}.txt`, process.env.INDEXNOW_KEY)).toBe(process.env.INDEXNOW_KEY);
    expect(isMatchingIndexNowKeyFile("/host", process.env.INDEXNOW_KEY)).toBeNull();
    expect(isMatchingIndexNowKeyFile(`/${process.env.INDEXNOW_KEY}.txt/`, process.env.INDEXNOW_KEY)).toBeNull();
  });
});

describe("9 structured data schema accuracy and XSS safety", () => {
  it("builds valid Organization, WebSite, SoftwareApplication, BreadcrumbList, and FAQPage schemas with no fabrications", () => {
    const org = buildOrganizationSchema();
    const site = buildWebsiteSchema();
    const sw = buildSoftwareApplicationSchema({ name: "DronaIQ", description: "School OS", path: "/" });
    const crumbs = buildBreadcrumbListSchema([{ name: "Home", path: "/" }, { name: "Platform", path: "/platform" }]);
    const faq = buildFaqPageSchema("/platform/admission-management", [{ q: "Question?</script>", a: "Answer." }]);

    expect(org["@type"]).toBe("Organization");
    expect(org["@id"]).toBe(ORGANIZATION_ID);
    expect(JSON.stringify(org)).not.toMatch(/EducationalOrganization|"School"|aggregateRating|review|streetAddress|foundingDate|award/i);

    expect(site["@id"]).toBe(WEBSITE_ID);
    expect(site.publisher["@id"]).toBe(ORGANIZATION_ID);
    expect(sw.provider["@id"]).toBe(ORGANIZATION_ID);
    expect(JSON.stringify(sw)).not.toMatch(/aggregateRating|priceCurrency|offers/i);

    expect(crumbs.itemListElement).toHaveLength(2);
    expect(crumbs.itemListElement[0]?.item).toBe("https://dronaiq.in");
    expect(crumbs.itemListElement[1]?.item).toBe("https://dronaiq.in/platform");

    const serializedFaq = jsonLdString(faq);
    expect(serializedFaq).not.toContain("</script>");
    expect(serializedFaq).toContain("\\u003c/script\\u003e");
  });

  it("does not emit SoftwareApplication for planned or in_development module pages", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: ModulePage } = await import("@/app/(marketing)/platform/[slug]/page");

    const availableHtml = renderToStaticMarkup(await ModulePage({ params: Promise.resolve({ slug: "admission-management" }) }));
    expect(availableHtml).toContain('"@type":"SoftwareApplication"');
    expect(availableHtml).toContain('"@type":"FAQPage"');
    expect(availableHtml).toContain('"@type":"BreadcrumbList"');

    const plannedHtml = renderToStaticMarkup(await ModulePage({ params: Promise.resolve({ slug: "multi-campus" }) }));
    expect(plannedHtml).not.toContain('"@type":"SoftwareApplication"');
    expect(plannedHtml).toContain('"@type":"FAQPage"');
    expect(plannedHtml).toContain('"@type":"BreadcrumbList"');
  });
});

describe("7 IndexNow verification, URL validation, and retry behaviour", () => {
  const validKey = "1234567890abcdef1234567890abcdef";

  it("validates IndexNow keys and rejects invalid ones", () => {
    expect(parseIndexNowKey(validKey)).toBe(validKey);
    expect(parseIndexNowKey("abc-DEF_nope")).toBeNull();
    expect(parseIndexNowKey("short")).toBeNull();
    expect(parseIndexNowKey("x".repeat(129))).toBeNull();
    expect(indexNowKeyPath(validKey)).toBe(`/${validKey}.txt`);
    expect(indexNowKeyUrl(validKey)).toBe(`https://dronaiq.in/${validKey}.txt`);
  });

  it("deduplicates canonical URLs and rejects invalid, foreign, non-indexable, or oversized payloads", () => {
    const deduped = validateIndexNowUrls([
      "https://dronaiq.in",
      "https://dronaiq.in/pricing",
      "/pricing",
      "https://dronaiq.in/pricing",
    ]);
    expect(deduped).toEqual(["https://dronaiq.in", "https://dronaiq.in/pricing"]);

    for (const bad of [
      "http://dronaiq.in/pricing",
      "https://www.dronaiq.in/pricing",
      "http://localhost:3000/pricing",
      "https://evil.com/pricing",
      "https://dronaiq.in/colleges",
      "https://dronaiq.in/demo",
      "https://dronaiq.in/login",
      "https://dronaiq.in/signup",
      "https://dronaiq.in/portal/principal",
      "https://dronaiq.in/hq/billing",
      "https://dronaiq.in/api/health",
      "https://dronaiq.in/pricing?utm_source=x",
      "https://dronaiq.in/pricing/",
      "https://dronaiq.in/Pricing",
      "//evil.com/pricing",
    ]) {
      expect(() => validateIndexNowUrls([bad]), bad).toThrow(IndexNowValidationError);
    }

    const huge = Array.from({ length: INDEXNOW_MAX_URLS_PER_BATCH + 1 }, (_, i) => `https://dronaiq.in/p/${i}`);
    expect(() => validateIndexNowUrls(huge)).toThrow();
  });

  it("builds valid payload, handles API statuses & retries 429/5xx without logging the key", async () => {
    const payload = buildIndexNowPayload({ urls: ["/platform", "/pricing"], key: validKey });
    expect(payload).toEqual({
      host: "dronaiq.in",
      key: validKey,
      keyLocation: `https://dronaiq.in/${validKey}.txt`,
      urlList: ["https://dronaiq.in/platform", "https://dronaiq.in/pricing"],
    });

    const infoSpy = vi.fn();
    const fetchRetry = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429, headers: { "retry-after": "1" } }))
      .mockResolvedValueOnce(new Response("", { status: 202 }));

    const okRes = await submitIndexNow(["/pricing"], {
      key: validKey,
      fetchImpl: fetchRetry,
      sleep: async () => {},
      logger: { info: infoSpy, warn: vi.fn(), error: vi.fn() },
    });

    expect(okRes.accepted).toBe(true);
    expect(okRes.status).toBe(202);
    expect(okRes.attempts).toBe(2);
    expect(okRes.message).toContain("does not guarantee indexing");
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain(validKey);

    const warnSpy = vi.fn();
    const badRes = await submitIndexNow(["/pricing"], {
      key: validKey,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response("forbidden", { status: 403 })),
      sleep: async () => {},
      logger: { info: vi.fn(), warn: warnSpy, error: vi.fn() },
    });
    expect(badRes.accepted).toBe(false);
    expect(badRes.status).toBe(403);
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(validKey);

    await expect(submitIndexNow(["/pricing"], { key: "", fetchImpl: fetchRetry })).rejects.toThrow(IndexNowConfigurationError);
  });

  it("gates the HQ IndexNow admin API behind Platform Admin, same-origin check, and rate limit", () => {
    const src = readFileSync(join(ROOT, "app/api/v1/hq/seo/indexnow/route.ts"), "utf8");
    expect(src).toMatch(/await requireHqPermissionApi\("hq:site\.edit"\)/);
    expect(src).toMatch(/isSameOriginWrite/);
    expect(src).toMatch(/createRateLimiter/);
    expect(src).not.toMatch(/INDEXNOW_KEY/);
  });
});
