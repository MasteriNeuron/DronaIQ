import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { contrast, hueSat } from "@/lib/site/color";
import { ALL_PALETTE_SEEDS, DESIGN_COMBINATIONS, LAB_PALETTE_SEEDS, LAYOUTS, PALETTE_COUNT, designStyle, palettesFor, paletteProblems, resolveDesign } from "@/lib/site/design";

const css = (name: string) => join(process.cwd(), "public", "site-layouts", `${name}.css`);

describe("school site design system", () => {
  it("offers 12 layouts with at least 12 palettes each", () => {
    expect(LAYOUTS).toHaveLength(12);
    for (const l of LAYOUTS) expect(l.palettes.length).toBeGreaterThanOrEqual(12);
  });

  it("uses unique layout ids and unique palette ids within a layout", () => {
    expect(new Set(LAYOUTS.map((l) => l.id)).size).toBe(12);
    for (const l of LAYOUTS) expect(new Set(l.palettes.map((p) => p[0])).size).toBe(l.palettes.length);
  });

  it("keeps every one of the 147 palettes readable", () => {
    const failing: string[] = [];
    for (const l of LAYOUTS) {
      for (const p of palettesFor(l.id)) {
        const problems = paletteProblems(p);
        if (problems.length) failing.push(`${l.id}/${p.id}: ${problems.join(", ")}`);
        expect(contrast(p.fg, p.bg)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(failing).toEqual([]);
  });

  it("keeps every palette light and warm", () => {
    for (const l of LAYOUTS) for (const p of palettesFor(l.id)) expect(p.dark, `${l.id}/${p.id}`).toBe(false);
  });

  it("gives every palette two lively pop colours, one of them warm", () => {
    for (const l of LAYOUTS) for (const p of palettesFor(l.id)) {
      expect(p.pop1 === p.pop2, `${l.id}/${p.id}`).toBe(false);
      const { h } = hueSat(p.pop1);
      expect(h <= 50 || h >= 345, `${l.id}/${p.id} pop1 hue ${h}`).toBe(true);
    }
  });

  it("gives each layout one of the four full-height photo sliders, and uses all four", () => {
    for (const l of LAYOUTS) expect(["wash", "curve", "cover", "split"].includes(l.photo), l.id).toBe(true);
    expect(new Set(LAYOUTS.map((l) => l.photo)).size).toBe(4);
  });

  it("ships a stylesheet for every layout, with balanced braces", () => {
    for (const name of ["base", ...LAYOUTS.map((l) => l.id)]) {
      expect(existsSync(css(name)), name).toBe(true);
      const text = readFileSync(css(name), "utf8");
      expect(text.split("{").length, name).toBe(text.split("}").length);
      expect(text.split("(").length, name).toBe(text.split(")").length);
    }
  });

  it("maps the five older themes to a new look", () => {
    expect(resolveDesign(null, "royal-oxford").layout.id).toBe("heritage");
    expect(resolveDesign(null, "gurukul-terracotta").palette.id).toBe("kesar");
    expect(resolveDesign(null, "linear-slate").layout.id).toBe("clarity");
    expect(resolveDesign(null, "unknown").layout.id).toBe("aurora");
  });

  it("prefers a saved choice and ignores unknown values", () => {
    expect(resolveDesign({ layout: "nova", palette: "ember" }, "royal-oxford").palette.id).toBe("ember");
    const d = resolveDesign({ layout: "nova", palette: "nope" });
    expect(d.layout.id).toBe("nova");
    expect(d.palette.id).toBe(LAYOUTS.find((l) => l.id === "nova")!.palettes[0]![0]);
    expect(resolveDesign({ layout: "<script>" }).layout.id).toBe("aurora");
  });

  it("pairs any palette with any layout, so the counts on the website are true", () => {
    expect(ALL_PALETTE_SEEDS).toHaveLength(147);
    expect(new Set(ALL_PALETTE_SEEDS.map((s) => s[0])).size).toBe(147);
    // 147 palettes made for the layouts, plus the Look Lab colours that pass the same contrast checks.
    expect(LAB_PALETTE_SEEDS.length).toBeGreaterThan(100);
    expect(new Set([...ALL_PALETTE_SEEDS, ...LAB_PALETTE_SEEDS].map((s) => s[0])).size).toBe(147 + LAB_PALETTE_SEEDS.length);
    expect(PALETTE_COUNT).toBe(147 + LAB_PALETTE_SEEDS.length);
    expect(DESIGN_COMBINATIONS).toBe(12 * PALETTE_COUNT);
    expect(resolveDesign({ layout: "bloom", palette: "oxford-maroon" }).palette.id).toBe("oxford-maroon");
    expect(resolveDesign({ layout: "heritage", palette: "sapphire-sun" }).layout.id).toBe("heritage");
  });

  it("carries the typeface of a palette's source design into the page", () => {
    const d = resolveDesign({ layout: "gurukul", palette: "saffron-ivory" });
    expect(designStyle(d)["--site-display"]).toContain("--font-cormorant");
    expect(designStyle(resolveDesign({ layout: "gurukul", palette: "kesar" }))["--site-display"]).toBe(LAYOUTS.find((l) => l.id === "gurukul")!.display);
  });

  it("drops the old shaped hero frames from every stylesheet", () => {
    for (const name of ["base", ...LAYOUTS.map((l) => l.id)]) {
      expect(readFileSync(css(name), "utf8"), name).not.toMatch(/site-media-frame|site-mosaic|site-tile\b|site-hero-media/);
    }
  });

  it("emits only safe CSS values", () => {
    for (const l of LAYOUTS) {
      for (const [k, v] of Object.entries(designStyle(resolveDesign({ layout: l.id })))) {
        expect(k).toMatch(/^--[a-z0-9-]+$|^color-scheme$/);
        expect(v).not.toMatch(/[;{}<>]/);
      }
    }
  });
});
