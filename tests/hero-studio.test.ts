import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_PALETTE_SEEDS, buildPalette } from "@/lib/site/design";
import { HX_DESIGNS, HX_LAYOUTS, contrast, hxCss, hxVars, parseHx, sessionOf } from "@/lib/site/heroes/studio";

const read = (p: string) => readFileSync(p, "utf8");
/** Selector list split at commas outside brackets. */
function topLevel(sel: string): string[] {
  const out: string[] = []; let depth = 0, cur = "";
  for (const ch of sel) { if (ch === "(" || ch === "[") depth++; if (ch === ")" || ch === "]") depth--; if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch; }
  return [...out, cur];
}

describe("hero studio: the owner's 120 hero designs", () => {
  it("lists 20 layouts × 6 finishes in the file's order", () => {
    expect(HX_DESIGNS).toHaveLength(120);
    expect(new Set(HX_DESIGNS.map((d) => d.id)).size).toBe(120);
    expect(HX_DESIGNS[18]).toMatchObject({ id: "hx-4-0", n: 19 });
    expect(HX_DESIGNS[119]!.id).toBe("hx-20-5");
  });

  it("reads ids strictly and fills in each layout's defaults", () => {
    expect(parseHx("hx-4-0")).toMatchObject({ finish: 0, overlay: 0, button: 0, highlight: 0, layout: { n: 4, mode: "surf" } });
    expect(parseHx("hx-14-1-o4-b2-h3")).toMatchObject({ finish: 1, overlay: 3, button: 1, highlight: 2 });
    expect(parseHx("hx-1-0")?.overlay).toBe(1); // full photo: deep brand overlay by default
    for (const bad of ["hx-0-0", "hx-21-0", "hx-4-6", "hx-4-0-o7", "hx-4-0-b0", "hx-4", "x-4-0", "hx-4-0;", undefined, 4]) expect(parseHx(bad), String(bad)).toBeUndefined();
  });

  it("keeps every text and button readable on every palette, layout and overlay", () => {
    let checks = 0;
    const fails: string[] = [];
    for (const seed of ALL_PALETTE_SEEDS) {
      const p = buildPalette(seed);
      for (const L of HX_LAYOUTS) for (let o = 1; o <= (L.mode === "photo" ? 6 : 1); o++) {
        const v = hxVars(p, parseHx(`hx-${L.n}-0-o${o}`)!);
        const back = L.mode === "card" ? v["--hcard"]! : v["--hgap"]!;
        const solid = (x: string) => (x.startsWith("#") ? x : "#ffffff");
        const pairs: [string, string, string, number][] = [
          ["headline", solid(v["--htx"]!), back, 4.5], ["highlight", solid(v["--hem"]!), back, 3], ["kicker", solid(v["--hk"]!), back, 4.5],
          ["button", v["--hbfg"]!, v["--hbbg"]!, 4.5],
        ];
        if (v["--hmut"]!.startsWith("#")) pairs.push(["muted", v["--hmut"]!, back, 4.5]);
        for (const [name, fg, bg, min] of pairs) { checks++; if (contrast(fg, bg) < min) fails.push(`${p.id} layout ${L.n} overlay ${o} ${name}`); }
      }
    }
    expect(checks).toBeGreaterThan(25_000);
    expect(fails).toEqual([]);
  });

  it("keeps the highlighted words a different colour from the headline on light designs", () => {
    const same: string[] = [];
    for (const seed of ALL_PALETTE_SEEDS) {
      const p = buildPalette(seed);
      for (const L of HX_LAYOUTS) if (L.mode !== "photo") { const v = hxVars(p, parseHx(`hx-${L.n}-0`)!); if (contrast(v["--hem"]!, v["--htx"]!) < 1.6) same.push(`${p.id} ${L.n}`); }
    }
    expect(same).toEqual([]);
  });

  it("writes colours only from the palette, as one page rule", () => {
    const css = hxCss(buildPalette(ALL_PALETTE_SEEDS[0]!), parseHx("hx-1-0")!);
    expect(css.startsWith(".site-root .hx{")).toBe(true);
    expect(css).not.toMatch(/[<>"'`]|url\(|expression|;}/);
  });

  it("finds the session year for the outlined label, and nothing else", () => {
    expect(sessionOf("Admissions open for 2027–28")).toBe("2027–28");
    expect(sessionOf("सत्र 2027-2028 के लिए प्रवेश")).toBe("2027-2028");
    expect(sessionOf("Admissions open")).toBeUndefined();
  });

  it("keeps the stylesheet generated, scoped and free of the file's own page parts", () => {
    const before = read("public/site-heroes/hx.css");
    execFileSync("python3", ["scripts/site/hero-studio-css.py"]);
    expect(read("public/site-heroes/hx.css")).toBe(before);
    for (const rule of before.split("\n").filter((l) => l.includes("{") && !l.startsWith("@") && !l.startsWith("/*") && !l.startsWith("}"))) {
      if (/^@keyframes|^\s*(from|to)\{/.test(rule)) continue;
      expect(topLevel(rule.slice(0, rule.indexOf("{"))).every((s) => s.trim().startsWith(".site-root .hx")), rule.slice(0, 80)).toBe(true);
    }
    expect(before).not.toMatch(/var\(--photo\)|Vidya|\.bar\b|\.fab\b|25\+ clubs/);
  });

  it("is wired into the site: loader, hero block, page frame and the demo picker", () => {
    expect(read("lib/site/load.ts")).toMatch(/parseHx\(heroPick\)/);
    expect(read("components/site/blocks/HeroBlock.tsx")).toMatch(/<HeroStudio /);
    expect(read("components/site/SiteFrame.tsx")).toMatch(/hxCss\(palette, studio\)/);
    expect(read("components/site/SitePreview.tsx")).toMatch(/aria-label="Hero design"/);
    expect(read("components/site/hero/HeroStudio.tsx")).not.toMatch(/style=\{\{/);
  });
});
