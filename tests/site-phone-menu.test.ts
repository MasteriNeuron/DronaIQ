import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Class names a global stylesheet hides until hover or focus (styles/*.css is loaded on every page through app/globals.css). */
function hiddenByGlobalCss(): Set<string> {
  const out = new Set<string>();
  for (const f of readdirSync("styles").filter((x) => x.endsWith(".css"))) {
    const css = readFileSync(`styles/${f}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/visibility:\s*hidden|opacity:\s*0\b|display:\s*none/.test(m[2]!)) continue;
      for (const sel of m[1]!.split(",")) {
        const only = sel.trim().match(/^\.([a-z0-9-]+)$/i); // a bare ".class" rule applies everywhere
        if (only) out.add(only[1]!);
      }
    }
  }
  return out;
}

describe("phone menu in the school header", () => {
  const header = readFileSync("components/site/blocks/HeaderBlock.tsx", "utf8");
  const menu = header.slice(header.indexOf('<details className="site-menu'), header.indexOf("</details>"));

  it("uses no class that a global stylesheet hides (the menu opened but showed nothing)", () => {
    expect(menu.length).toBeGreaterThan(100);
    const used = [...menu.matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/));
    const hidden = hiddenByGlobalCss();
    expect(hidden.has("site-menu-panel"), "the old desktop drop-down rule is still there, so the check means something").toBe(true);
    expect(used.filter((c) => hidden.has(c))).toEqual([]);
  });

  it("styles its own panel class", () => {
    expect(menu).toContain('className="site-mnav-panel');
    expect(readFileSync("public/site-layouts/base.css", "utf8")).toContain(".site-root .site-mnav-panel {");
  });
});
