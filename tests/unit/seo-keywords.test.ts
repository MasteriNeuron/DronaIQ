import { describe, expect, it } from "vitest";
import { INDEXABLE_ROUTES, getSitemapEntries } from "@/lib/seo/registry";
import { PAGE_SEO, seoFor } from "@/lib/seo/keywords";
import { buildMarketingMetadata } from "@/lib/seo/metadata";

describe("search intent for every indexable page", () => {
  it("every page in the sitemap has a keyword entry, and every keyword entry is a real indexable page", () => {
    const paths = INDEXABLE_ROUTES.map((r) => r.path);
    for (const p of paths) expect(PAGE_SEO[p], p).toBeDefined();
    for (const p of Object.keys(PAGE_SEO)) expect(paths, p).toContain(p);
  });
  it("titles are unique and fit search results; descriptions are 110–165 characters", () => {
    const titles = Object.entries(PAGE_SEO).filter(([, s]) => s.title).map(([, s]) => s.title!);
    expect(new Set(titles).size).toBe(titles.length);
    for (const t of titles) expect(t.length, t).toBeLessThanOrEqual(60);
    for (const [p, s] of Object.entries(PAGE_SEO)) {
      if (!s.description) continue;
      expect(s.description.length, p).toBeGreaterThanOrEqual(110);
      expect(s.description.length, p).toBeLessThanOrEqual(165);
    }
  });
  it("adds keywords (with the brand) to metadata, and the keyword title replaces a plain one", () => {
    const m = buildMarketingMetadata({ path: "/platform/fee-management", title: "Fee Collection", description: "x" });
    expect(m.title).toBe("School Fee Management Software with UPI Payments");
    expect(m.keywords).toContain("fee management software");
    expect(m.keywords).toContain("DronaIQ");
    expect(seoFor("/pricing").title).toContain("₹6,999"); // read from lib/plans/catalog, never typed
  });
  it("the sitemap lists every indexable page once, with its preview image", () => {
    const e = getSitemapEntries();
    expect(e.length).toBe(INDEXABLE_ROUTES.length);
    expect(new Set(e.map((x) => x.url)).size).toBe(e.length);
    for (const x of e) expect(x.images?.[0]).toMatch(/^https:\/\/dronaiq\.in\/brand\/dronaiq-og(-platform|-governance)?\.png$/);
    expect(e.some((x) => x.url === "https://dronaiq.in/faq")).toBe(true);
  });
});
