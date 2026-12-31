import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function walk(d: string, out: string[] = []): string[] {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("campus fields are pickers, not raw IDs", () => {
  it("no console input asks for a single 'Campus UUID' by typing", () => {
    const bad = walk("app/admin/(console)").filter((f) => /placeholder="[^"]*Campus UUID(?!s)[^"]*"/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
