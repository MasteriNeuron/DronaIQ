import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_PALETTE_SEEDS, buildPalette } from "@/lib/site/design";
import { contrast } from "@/lib/site/heroes/studio";

const read = (p: string) => readFileSync(p, "utf8");
const css = read("public/site-layouts/base.css");
const hex = (c: string) => c.replace("#", "").slice(0, 6);
const mix = (a: string, b: string, t: number) =>
  [0, 2, 4].map((i) => Math.round(parseInt(hex(a).substr(i, 2), 16) * (1 - t) + parseInt(hex(b).substr(i, 2), 16) * t).toString(16).padStart(2, "0")).join("");

describe("school header on phones and tablets (HeaderBlock, base.css)", () => {
  const header = read("components/site/blocks/HeaderBlock.tsx");

  it("keeps logo, name, Apply and Menu on one row below 1024px, and lets nav bar designs decide above", () => {
    expect(css).toMatch(/@media \(max-width: 1023px\) \{ \.site-root > header \.site-hdr:not\(#dq\) \{ flex-wrap: nowrap; \} \}/);
    expect(css).toMatch(/\.site-brand:not\(#dq\) \{ flex: 1 1 auto; min-width: 0;/);
    expect(css).toMatch(/\.site-brand-name:not\(#dq\) \{[^}]*-webkit-line-clamp: 2/);
    expect(css).toMatch(/\.site-hdr-apply:not\(#dq\) \{ display: inline-flex; flex: none;/);
  });

  it("shows the menu wherever the link row is hidden (no width without navigation)", () => {
    expect(header).not.toMatch(/className="site-menu[^"]*md:hidden/);
    expect(css).toMatch(/\.site-nav-links:not\(#dq\) \{ display: none; \}/);
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\n  \.site-root > header \.site-nav-links:not\(#dq\) \{ display: flex;[^}]*\}\n  \.site-root > header \.site-menu:not\(#dq\) \{ display: none; \}/);
  });

  it("moves CBSE disclosure and portal login into the menu on phones, and shortens labels on narrow phones", () => {
    expect(header).toMatch(/className="site-util-md"><a href=\{disclosure\}/);
    expect(header).toMatch(/className="site-mnav-util"/);
    expect(header).toMatch(/site-aff-short/);
    expect(css).toMatch(/@media \(max-width: 479px\) \{\n  \.site-root > header \.site-apply-long, \.site-root > header \.site-aff-long \{ display: none; \}/);
  });
});

describe("phone dock (PhoneDock)", () => {
  it("is the frame's phone bar, five plain links with Apply raised in the middle", () => {
    expect(read("components/site/SiteFrame.tsx")).toMatch(/<PhoneDock site=\{site\} \/>/);
    const dock = read("components/site/PhoneDock.tsx");
    expect(dock).toMatch(/className="site-dock md:hidden"/);
    expect(dock).toMatch(/site-dock-main/);
    expect(dock).not.toMatch(/"use client"|style=\{\{/);
  });

  it("keeps every label at 4.5:1 on the glass on every palette, even with black or the brand colour under it", () => {
    expect(css).toMatch(/\.site-dock:not\(#dq\) \{[^}]*background: color-mix\(in srgb, var\(--surface\) 90%, transparent\)/);
    expect(css).toMatch(/\.site-dock a \{[^}]*color: color-mix\(in srgb, var\(--fg\) 78%, var\(--surface\)\)/);
    const fails: string[] = [];
    for (const seed of ALL_PALETTE_SEEDS) {
      const p = buildPalette(seed);
      for (const under of [p.bg, "#ffffff", p.primary, "#000000"]) {
        const glass = mix(p.surface, under, 0.1);
        if (contrast(mix(p.fg, p.surface, 0.22), glass) < 4.5) fails.push(`${p.id} label over ${under}`);
        if (contrast(mix(p.primary, p.fg, 0.2), glass) < 4.5) fails.push(`${p.id} current over ${under}`);
      }
      if (contrast(p.onCta, p.cta) < 3) fails.push(`${p.id} apply icon`);
    }
    expect(fails).toEqual([]);
  });

  it("leaves room for Aira's button and the demo picker above it", () => {
    expect(read("public/aira/aira.css")).toMatch(/@media \(max-width:767px\)\{\.aira-root\[data-scope="public"\]\{bottom:92px\}\}/);
    expect(read("components/site/SitePreview.tsx")).toMatch(/fixed bottom-\[92px\] left-3/);
  });
});

describe("Aira request form on phones", () => {
  it("lets fields shrink so the form never gets wider than the chat (owner's screenshot, 12 Dec)", () => {
    const a = read("public/aira/aira.css");
    expect(a).toMatch(/\.aira-form-2\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
    expect(a).toMatch(/\.aira-form input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\),\.aira-root \.aira-form textarea\{width:100%;min-width:0/);
    expect(a).toMatch(/\.aira-list\{overflow-x:hidden\}/);
    expect(read("components/aira/AiraMount.tsx")).toMatch(/AIRA_CSS_VERSION = "4"/);
  });
});
