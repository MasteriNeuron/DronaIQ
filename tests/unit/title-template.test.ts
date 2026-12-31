import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// The root layout adds " | DronaIQ" to every page title, so a page must not add it again.
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; });
describe("page titles", () => {
  it("do not repeat the brand the layout already adds", () => {
    const bad = walk("app").filter((p) => !p.endsWith("app/layout.tsx") && /metadata[^]*?\btitle: *"[^"]*\| DronaIQ"/.test(readFileSync(p, "utf8")));
    expect(bad).toEqual([]);
  });
});
