import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCENT_COMBINATIONS, ACCENT_SETS, ALL_PALETTE_SEEDS, LAB_PALETTE_SEEDS, accentId, buildPalette, parseAccent, softTones, isPaletteId, paletteById, paletteProblems, resolveDesign } from "@/lib/site/design";
import { renderLook } from "@/lib/site/look/css";
import { contrast } from "@/lib/site/color";
import { LOOK_ANIMS, LOOK_BGS, LOOK_STYLES } from "@/lib/site/look/data";
import { LOOK_HEAD_FONTS, LOOK_TEXT_FONTS } from "@/lib/site/look/fonts";
import { LOOK_FONT_FILES } from "@/lib/site/look/fontList";
import { LOOK_ANIM_NAMES, LOOK_BG_NAMES, LOOK_STYLE_NAMES } from "@/lib/site/look/names";
import { LOOK_AXES, LOOK_KEYS, parseLook, parseLookValue } from "@/lib/site/look/parse";
import { cleanSectionChoices, parseTopbar, resolveSections, topbarId } from "@/lib/site/sections/catalog";
import { LOOK_PRESET_COUNT, lookPreset } from "@/lib/site/look/presets";
import { isPremiumPalette } from "@/lib/site/premium";

const ROOT = join(__dirname, "..");
const src = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("Look layer (from the owner's Look Lab v2)", () => {
  it("names and recipes line up, and the counts are what the pickers say", () => {
    expect(LOOK_STYLES).toHaveLength(LOOK_STYLE_NAMES.length);
    expect(LOOK_BGS).toHaveLength(LOOK_BG_NAMES.length);
    expect(LOOK_ANIMS).toHaveLength(LOOK_ANIM_NAMES.length);
    expect(LOOK_STYLE_NAMES.length).toBeGreaterThan(150);
    expect(LOOK_BG_NAMES.length).toBeGreaterThan(250);
    expect(LOOK_ANIM_NAMES.length).toBeGreaterThan(100);
  });

  it("parses only in-range positions and drops anything else", () => {
    expect(parseLookValue("lks", "1")).toBe(1);
    expect(parseLookValue("lks", String(LOOK_AXES.lks.names.length))).toBe(LOOK_AXES.lks.names.length);
    for (const bad of ["0", "-1", "1000", "1.5", "x", "", undefined, 3]) expect(parseLookValue("lks", bad)).toBeUndefined();
    expect(parseLookValue("lkh", String(LOOK_AXES.lkh.names.length + 1))).toBeUndefined();
    expect(parseLook(() => undefined)).toBeUndefined();
  });

  it("is saved and cleaned together with the other design keys, without touching them", () => {
    const raw = { lks: "5", lkb: "120", lka: "9", lkh: "2", lkt: "3", faq: "D7", nope: "1" };
    const out = cleanSectionChoices(raw);
    expect(out).toMatchObject({ lks: "5", lkb: "120", lka: "9", lkh: "2", lkt: "3", faq: "D7" });
    expect(cleanSectionChoices({ lks: "99999", lkb: "abc" })).toEqual({});
    const s = resolveSections(undefined, { lks: "5", lkb: "120" });
    expect(s.look).toEqual({ style: 5, bg: 120 });
    for (const k of LOOK_KEYS) expect(out[k]).toMatch(/^[0-9]{1,3}$/); // what the database function accepts
  });

  it("the Look Lab colours pass the same contrast checks as every palette, and never name another product", () => {
    for (const seed of LAB_PALETTE_SEEDS) expect(paletteProblems(buildPalette(seed)), seed[0]).toEqual([]);
    expect(LAB_PALETTE_SEEDS.length).toBeGreaterThan(100);
    expect(LAB_PALETTE_SEEDS.every((s) => /^lab-\d+$/.test(s[0]))).toBe(true);
    expect(LAB_PALETTE_SEEDS.some((s) => /gateiq|pariksha|ugc|dronaiq/i.test(s[1]))).toBe(false);
    const id = LAB_PALETTE_SEEDS[0]![0];
    expect(isPaletteId(id)).toBe(true);
    expect(paletteById(id)?.id).toBe(id);
    expect(resolveDesign({ layout: "aurora", palette: id }).palette.id).toBe(id);
    expect(isPremiumPalette(id)).toBe(true);
  });

  it("every background recipe resolves to real colours, and every render is plain data attributes plus nonce'd CSS", () => {
    const p = buildPalette(LAB_PALETTE_SEEDS[0]!);
    for (let i = 1; i <= LOOK_BG_NAMES.length; i++) {
      const r = renderLook({ bg: i }, p)!;
      expect(r.css, LOOK_BG_NAMES[i - 1]).not.toMatch(/0a0b0\d|rgba\(10,11,|NaN|undefined/);
      expect(r.css).not.toMatch(/url\((?!"data:image\/svg\+xml|%23)/); // no outside images
      expect(r.css).not.toMatch(/@import|expression\(|javascript:/);
    }
    for (let i = 1; i <= LOOK_STYLE_NAMES.length; i++) expect(renderLook({ style: i }, p)!.root["data-lk-s"]).toMatch(/^\d+$/);
    for (let i = 1; i <= LOOK_ANIM_NAMES.length; i++) for (const v of Object.values(renderLook({ anim: i }, p)?.root ?? {})) expect(v).toMatch(/^[a-z0-9]+$/);
    expect(renderLook(undefined, p)).toBeNull();
  });

  it("fonts are only faces the site already ships, and the CSS keeps to the Content-Security-Policy", () => {
    const fonts = src("lib/site/look/fonts.ts"), layout = src("app/layout.tsx");
    for (const v of fonts.match(/--font-[a-z-]+/g) ?? []) expect(layout, v).toContain(v);
    expect(LOOK_HEAD_FONTS.length).toBe(303);
    expect(LOOK_TEXT_FONTS.length).toBe(290);
    for (const f of LOOK_FONT_FILES) for (const w of f.w) expect(existsSync(join(ROOT, `public/site-look/fonts/${f.s}-${w}.woff2`)), f.n).toBe(true);
    const face = renderLook({ head: LOOK_HEAD_FONTS.findIndex((f) => f.name === "Anton") + 1 }, buildPalette(LAB_PALETTE_SEEDS[0]!))!.css;
    expect(face).toContain('@font-face{font-family:"lk-anton";src:url(/site-look/fonts/anton-400.woff2)');
    const css = src("public/site-look/look.css");
    expect(css.split("\n")[0]).toContain("Generated by scripts/site/look-data.cjs");
    expect(css).not.toMatch(/@import|url\((?!"data:image\/svg\+xml|%23)/);
    for (const f of ["components/site/look/LookMotion.tsx", "lib/site/look/css.ts"]) expect(src(f)).not.toMatch(/style=\{\{|innerHTML/);
    expect(src("components/site/look/LookMotion.tsx")).toContain("prefers-reduced-motion");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("is kept apart from the section designs and the school's own button design", () => {
    expect(src("public/site-look/look.css")).not.toMatch(/\.site-btn|\.dq-|data-btn/);
    expect(src("supabase/migrations/20261211000052_site_design_more_sections.sql")).toContain("'lks', 'lkb', 'lka', 'lkh', 'lkt'");
  });

  it("all 1,000 ready-made looks of the file map to valid choices and readable colours", () => {
    expect(LOOK_PRESET_COUNT).toBe(1000);
    for (let n = 1; n <= 1000; n++) {
      const l = lookPreset(n)!;
      expect(isPaletteId(l.palette), `look ${n}`).toBe(true);
      expect(cleanSectionChoices(l)).toMatchObject(Object.fromEntries(Object.entries(l).filter(([k, v]) => k !== "palette" && v)));
    }
    expect(lookPreset(0)).toBeUndefined();
    expect(lookPreset(1001)).toBeUndefined();
  });

  it("the top bar keeps its ticker mode and light effect", () => {
    expect(parseTopbar("D7")).toMatchObject({ n: 7, ticker: 1, effect: 1 });
    expect(parseTopbar("D60-A5-E6")).toMatchObject({ n: 60, ticker: 5, effect: 6 });
    for (const bad of ["D61", "D7-A6-E1", "D7-A1-E7", "D7-A0-E1", "D7-A1", "x"]) expect(parseTopbar(bad)).toBeUndefined();
    expect(topbarId(parseTopbar("D7-A1-E1")!)).toBe("D7");
    expect(cleanSectionChoices({ topbar: "D12-A4-E3" }).topbar).toBe("D12-A4-E3");
    expect(resolveSections(undefined, { topbar: "D12-A4-E3" }).topbar).toMatchObject({ ticker: 4, effect: 3 });
  });

  it("accent colours: 210 combinations, all keep body text readable on every palette, and save as clean values", () => {
    expect(ACCENT_COMBINATIONS).toBeGreaterThanOrEqual(200);
    expect(new Set(ACCENT_SETS.map((x) => x[0])).size).toBe(ACCENT_SETS.length);
    for (const seed of [...ALL_PALETTE_SEEDS, ...LAB_PALETTE_SEEDS]) {
      const p = buildPalette(seed);
      for (let set = 0; set < ACCENT_SETS.length; set++) for (let strength = 1; strength <= 5; strength++) {
        for (const [k, t] of Object.entries(softTones(p, { set, strength }))) expect(contrast(p.fg, t.bg) >= 4.5, `${seed[0]} ${ACCENT_SETS[set]![0]}-${strength} ${k}`).toBe(true);
      }
    }
    expect(parseAccent("subtle")).toEqual({ set: 0, strength: 2 });
    expect(parseAccent("off")).toBe("off");
    for (const bad of ["loud", "classic-6", "nope-2", "classic-0", 3]) expect(parseAccent(bad)).toBeUndefined();
    expect(accentId({ set: 6, strength: 4 })).toBe("heritage-4");
    expect(cleanSectionChoices({ acc: "lively" }).acc).toBe("classic-4");
    expect(cleanSectionChoices({ acc: "holi-5" }).acc).toBe("holi-5");
    expect(cleanSectionChoices({ acc: "off" }).acc).toBe("off");
    expect(src("supabase/migrations/20261211000052_site_design_more_sections.sql")).toContain("'acc'");
    expect(src("public/site-sections/soft.css")).not.toMatch(/\.site-btn/);
  });
});

describe("caching of the section and Look files", () => {
  it("caches the versioned stylesheets for a year and the fonts for a month", () => {
    const cfg = readFileSync("next.config.ts", "utf8");
    expect(cfg).toMatch(/source: "\/site-sections\/:path\*", headers: \[\{ key: "Cache-Control", value: "public, max-age=31536000, immutable" \}\]/);
    expect(cfg).toMatch(/source: "\/site-look\/look\.css", headers: \[\{ key: "Cache-Control", value: "public, max-age=31536000, immutable" \}\]/);
    expect(cfg).toMatch(/source: "\/site-look\/fonts\/:path\*", headers: \[\{ key: "Cache-Control", value: "public, max-age=2592000/);
    // A year-long cache is only safe because every link carries ?v=N.
    const frame = readFileSync("components/site/SiteFrame.tsx", "utf8");
    for (const m of frame.matchAll(/href=\{`(\/site-(?:sections|look)\/[^`]+)`\}/g)) expect(m[1], m[1]).toMatch(/\?v=\$\{/);
  });
});
