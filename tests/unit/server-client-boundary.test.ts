import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A server module may render a component from a "use client" module, but must not call its functions or read its values:
 * the build and the type check pass, and the page then fails on every request. Shared rules belong in a plain module.
 */
const files = ["app", "components", "lib"].flatMap((d) => readdirSync(d, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => join(d, f)));
const source = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
const isClient = (s: string) => /^\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*["']use client["']/.test(s);
const resolve = (from: string, spec: string) => {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : null;
  return base === null ? null : [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")].find((c) => existsSync(c)) ?? null;
};

describe("server and client modules", () => {
  it("server modules import only components and types from client modules", () => {
    const bad: string[] = [];
    for (const [file, code] of source) {
      if (isClient(code)) continue;
      for (const m of code.matchAll(/^import\s+(?!type\b)(?:\w+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/gm)) {
        const target = resolve(file, m[2]!);
        if (!target || !isClient(source.get(target) ?? "")) continue;
        for (const name of m[1]!.split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type "))) {
          // Components are PascalCase; anything else (camelCase, CONSTANT_CASE) is a value the server cannot use.
          if (!/^[A-Z][A-Za-z0-9]*[a-z]/.test(name.split(" as ").at(-1)!)) bad.push(`${file}: ${name} from ${target}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
