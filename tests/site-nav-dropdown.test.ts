import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blockSchemas } from "@/lib/site/blocks";
import { HeaderBlock } from "@/components/site/blocks/HeaderBlock";
import { demoCbseInput } from "@/lib/provisioning/demo";

const env = (lang: "en" | "hi") => ({ tenantId: "t", tenantSlug: "s", tenantName: "S", lang, query: {}, basePath: "", canEnquire: false, disclosures: [], media: [], navPages: [], sitePrefix: "/s/s" }) as never;

describe("header drop-down menus", () => {
  it("still reads menus saved before sub-links existed", () => {
    const c = blockSchemas.header.parse({ nav: [{ label: "Admissions", href: "/#admissions" }] });
    expect(c.nav[0]!.children).toEqual([]);
  });

  it("allows at most 8 sub-links and refuses unsafe ones only where links are made safe (safeHref)", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ label: `x${i}`, href: "/#a" }));
    expect(blockSchemas.header.safeParse({ nav: [{ label: "A", href: "/", children: many }] }).success).toBe(false);
    const html = renderToStaticMarkup(createElement(HeaderBlock, { c: blockSchemas.header.parse({ nav: [{ label: "A", href: "/", children: [{ label: "Bad", href: "javascript:alert(1)" }] }] }), env: env("en") }));
    expect(html).not.toContain("javascript:");
  });

  it("renders the demo's drop-downs on laptops and as indented lists in the phone menu, in both languages", () => {
    const g = demoCbseInput(Date.UTC(2026, 11, 1)).overrides!.globalBlocks!.find((b) => b.block_type === "header")!;
    const c = blockSchemas.header.parse(g.content);
    const en = renderToStaticMarkup(createElement(HeaderBlock, { c, env: env("en") }));
    expect((en.match(/class="site-dd"/g) ?? []).length).toBe(2);
    expect((en.match(/class="site-dd-link"/g) ?? []).length).toBe(7);
    expect(en).toContain('<ul class="site-mnav-sub">');
    expect(en).toContain('href="/s/s#mission"');
    expect(en).toMatch(/lucide-user-plus site-nav-icon[^>]*><\/svg>|lucide-user-plus/); // Admissions keeps its own icon ("admissions" contains "mission")
    const hi = renderToStaticMarkup(createElement(HeaderBlock, { c, env: env("hi") }));
    expect(hi).toContain("प्रधानाचार्य का संदेश");
  });

  it("keeps the nav bar designs from restyling drop-down links, and opens without client script", () => {
    const css = readFileSync("public/site-layouts/base.css", "utf8");
    expect(css).toContain(".site-root header ul.site-nav-links .site-dd-panel a.site-dd-link:not(#dq)");
    expect(css).toMatch(/\.site-dd:is\(:hover, :focus-within\) > \.site-dd-panel \{ opacity: 1; visibility: visible;/);
  });
});
