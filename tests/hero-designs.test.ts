import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HERO_CATEGORIES, HERO_DESIGNS, READY_HEROES, readyHero } from "@/lib/site/heroes/catalog";

const pub = (p: string) => join(process.cwd(), "public", p);

describe("hero design library", () => {
  it("lists 54 designs with unique ids and numbers 1 to 54", () => {
    expect(HERO_DESIGNS).toHaveLength(54);
    expect(new Set(HERO_DESIGNS.map((d) => d.id)).size).toBe(54);
    expect(HERO_DESIGNS.map((d) => d.n)).toEqual(Array.from({ length: 54 }, (_, i) => i + 1));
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
    expect(readyHero("glassmorphism-modern")).toBeUndefined();
    expect(readyHero("nope")).toBeUndefined();
    expect(readyHero(undefined)).toBeUndefined();
  });
});
