import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HERO_CATEGORIES, HERO_DESIGNS, READY_HEROES, readyHero } from "@/lib/site/heroes/catalog";

const pub = (p: string) => join(process.cwd(), "public", p);

describe("hero design library", () => {
  it("lists 33 designs with unique ids, numbered 1 to 33, all built", () => {
    expect(HERO_DESIGNS).toHaveLength(33);
    expect(new Set(HERO_DESIGNS.map((d) => d.id)).size).toBe(33);
    expect(HERO_DESIGNS.map((d) => d.n)).toEqual(Array.from({ length: 33 }, (_, i) => i + 1));
    expect(READY_HEROES).toHaveLength(33);
  });
  it("gives tile and deck designs enough tiles, and never uses the old classroom photo", () => {
    for (const d of HERO_DESIGNS) {
      if (d.mode !== "stage") expect(d.visible, d.id).toBeGreaterThan(1);
      expect(d.samples.length, d.id).toBeGreaterThan(2);
      expect(d.samples.some((x) => x.includes("classroom")), d.id).toBe(false);
    }
  });
  it("uses all nine categories", () => {
    const used = new Set(HERO_DESIGNS.map((d) => d.category));
    for (const c of HERO_CATEGORIES) expect(used.has(c.id), c.id).toBe(true);
  });
  it("points every design at real sample photos", () => {
    for (const d of HERO_DESIGNS) for (const s of d.samples) expect(existsSync(pub(s)), `${d.id}: ${s}`).toBe(true);
  });
  it("ships a balanced stylesheet for every ready design", () => {
    for (const name of ["base", ...READY_HEROES.map((d) => d.id)]) {
      const f = pub(`site-heroes/${name}.css`);
      expect(existsSync(f), name).toBe(true);
      const css = readFileSync(f, "utf8");
      expect(css.split("{").length, name).toBe(css.split("}").length);
      expect(css, name).not.toMatch(/url\((?!"data:image\/svg\+xml)/);
    }
  });
  it("only renders designs that are built", () => {
    expect(readyHero("cinematic-fullscreen")?.n).toBe(1);
    expect(readyHero("circular-hub")?.n).toBe(33);
    expect(readyHero("video-hero")).toBeUndefined();
    expect(readyHero("nope")).toBeUndefined();
    expect(readyHero(undefined)).toBeUndefined();
  });
});
