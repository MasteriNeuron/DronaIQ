import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrast } from "@/lib/site/color";
import { MAGAZINE_MOODS, MAGAZINE_STYLES, coverVars } from "@/lib/magazine/styles";

const css = readFileSync(join(process.cwd(), "public", "magazine", "magazine.css"), "utf8");

describe("magazine studio styles", () => {
  it("has 56 styles with unique ids, each in a known mood", () => {
    expect(MAGAZINE_STYLES).toHaveLength(56);
    expect(new Set(MAGAZINE_STYLES.map((s) => s.id)).size).toBe(56);
    for (const s of MAGAZINE_STYLES) expect(MAGAZINE_MOODS.includes(s.mood), s.id).toBe(true);
  });

  it("keeps the stylesheet in step with the data", () => {
    for (const s of MAGAZINE_STYLES) {
      const rule = css.match(new RegExp(`\\.mz-${s.id} \\{([^}]*)\\}`));
      expect(rule, s.id).toBeTruthy();
      for (const [k, v] of Object.entries(coverVars(s))) expect((rule?.[1] ?? "").includes(`${k}: ${v}`), `${s.id} ${k}`).toBe(true);
    }
  });

  it("keeps body text and large headings readable", () => {
    for (const s of MAGAZINE_STYLES) {
      expect(contrast(s.ink, s.paper), `${s.id} body`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.headline, s.paper), `${s.id} headline`).toBeGreaterThanOrEqual(3);
      expect(contrast(s.onPrimary, s.primary), `${s.id} masthead`).toBeGreaterThanOrEqual(3);
    }
  });
});
