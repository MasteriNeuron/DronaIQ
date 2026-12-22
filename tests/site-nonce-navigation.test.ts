import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * School pages put their colours (and the preview swatches) in a <style> carrying the request's CSP nonce. A client-side
 * navigation (next/link) to a page with different colours brings a new nonce that the already-loaded page's policy
 * rejects, so the colours and swatches go blank. Links that change the design must be plain links (full page loads).
 */
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("links that change a page's design do full page loads", () => {
  it("components/site/SitePreview.tsx does not use next/link", () => {
    expect(src("components/site/SitePreview.tsx")).not.toMatch(/from ["']next\/link["']/);
    expect(src("components/site/SitePreview.tsx")).not.toMatch(/<Link\b/);
  });

  it("marketing pages never use next/link directly, so links into school pages are full page loads", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
    const files = [...walk(join(process.cwd(), "app/(marketing)")), ...walk(join(process.cwd(), "components/marketing"))].filter((f) => /\.tsx?$/.test(f) && !f.endsWith("MLink.tsx"));
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/from ["']next\/link["']/);
  });

  it("MLink hard-loads /demo and /s/<slug> and nothing else", async () => {
    const { isSchoolPageHref } = await import("@/components/marketing/MLink");
    for (const h of ["/demo", "/demo?layout=nova&palette=cyber-blue", "/demo/preschool", "/s/dss/admissions"]) expect(isSchoolPageHref(h), h).toBe(true);
    for (const h of ["/demos", "/pricing", "/signup", "/school-websites"]) expect(isSchoolPageHref(h), h).toBe(false);
  });

  it("the school header has a menu for phones and tablets (hidden only from 1024px, where the links show)", () => {
    const h = src("components/site/blocks/HeaderBlock.tsx");
    expect(h).toMatch(/<details className="site-menu/);
    expect(src("public/site-layouts/base.css")).toMatch(/\.site-mnav-panel/);
    expect(src("public/site-layouts/base.css")).toMatch(/@media \(min-width: 1024px\) \{[^}]*\}\n  \.site-root > header \.site-menu:not\(#dq\) \{ display: none; \}/);
  });
});
