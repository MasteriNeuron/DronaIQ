import { describe, expect, it } from "vitest";
import { ALL_PALETTE_SEEDS } from "@/lib/site/design";
import { HERO_DESIGNS } from "@/lib/site/heroes/catalog";
import { PREMIUM_PALETTES, SHOWCASE_HEROES, SHOWCASE_PALETTES, allowedLooks, hasPremiumLooks } from "@/lib/site/premium";

describe("premium website looks", () => {
  it("names real palettes and designs", () => {
    const ids = new Set(ALL_PALETTE_SEEDS.map((s) => s[0]));
    expect(PREMIUM_PALETTES.size).toBe(27);
    for (const p of PREMIUM_PALETTES) expect(ids.has(p), p).toBe(true);
    for (const p of SHOWCASE_PALETTES) expect(PREMIUM_PALETTES.has(p), p).toBe(true);
    for (const h of SHOWCASE_HEROES) expect(HERO_DESIGNS.some((d) => d.id === h), h).toBe(true);
    expect(SHOWCASE_HEROES).toHaveLength(3);
    expect(SHOWCASE_PALETTES).toHaveLength(3);
  });
  it("gives every look to paid ERP plans and trials, not to the website plan", () => {
    for (const plan of ["foundation", "growth", "scholar_pro", "enterprise"]) expect(hasPremiumLooks(plan, "active")).toBe(true);
    expect(hasPremiumLooks("website", "trial")).toBe(true);
    expect(hasPremiumLooks("website", "active")).toBe(false);
    expect(hasPremiumLooks(null, "active")).toBe(false);
  });
  it("keeps showcase looks and drops other premium looks on the website plan", () => {
    expect(allowedLooks({ layout: "aurora", palette: "cobalt-flame", hero: "curved-wave" }, false)).toEqual({ layout: "aurora", palette: "cobalt-flame", hero: "curved-wave" });
    expect(allowedLooks({ layout: "aurora", palette: "navy-sky", hero: "hexagon-grid" }, false)).toEqual({ layout: "aurora" });
    expect(allowedLooks({ layout: "aurora", palette: "sapphire-sun" }, false)).toEqual({ layout: "aurora", palette: "sapphire-sun" });
    expect(allowedLooks({ layout: "aurora", palette: "navy-sky", hero: "hexagon-grid" }, true)).toEqual({ layout: "aurora", palette: "navy-sky", hero: "hexagon-grid" });
    expect(allowedLooks(undefined, false)).toBeUndefined();
  });
});
