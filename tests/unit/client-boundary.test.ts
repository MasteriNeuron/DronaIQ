import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

// A server file may render a component from a "use client" file, but it must not CALL or READ any other export of it (a helper, a list,
// a class string). Next turns those into client references and the page fails with a 500 for everyone ("Attempted to call x() from the server").
const ROOTS = ["app", "components", "lib", "modules", "core"];
const walk = (d: string, out: string[] = []): string[] => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
};
const isClient = (src: string) => /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(src);
const resolve = (from: string, spec: string): string | null => {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : null;
  if (!base) return null;
  for (const ext of [".tsx", ".ts", "/index.tsx", "/index.ts"]) if (existsSync(base + ext)) return base + ext;
  return null;
};

describe("server files only import components from 'use client' files", () => {
  it("no helper, constant or list is imported across the client boundary", () => {
    const files = ROOTS.filter(existsSync).flatMap((r) => walk(r));
    const src = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
    const bad: string[] = [];
    for (const [f, s] of src) {
      if (isClient(s)) continue;
      for (const m of s.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g)) {
        if (m[1]) continue;
        const target = resolve(f, m[3]!);
        if (!target || !src.has(target) || !isClient(src.get(target)!)) continue;
        for (const raw of m[2]!.split(",").map((x) => x.trim()).filter(Boolean)) {
          if (raw.startsWith("type ")) continue;
          const name = raw.split(/\s+as\s+/)[0]!.trim();
          if (!/^[A-Z]/.test(name) || /^[A-Z0-9_]+$/.test(name)) bad.push(`${f}: ${name} from ${target}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
