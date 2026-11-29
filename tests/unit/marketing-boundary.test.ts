import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, sep, dirname } from "node:path";
import { PLATFORM_CORE, PLATFORM_WORKSPACES, PHILOSOPHY_NAV, RESOURCES_NAV, SOLUTIONS_NAV, WEBSITES_NAV } from "@/lib/marketing/nav-data";

const ROOT = process.cwd();
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : []; });
const files = ["lib/marketing", "components/marketing", "app/(marketing)"].flatMap((d) => walk(join(ROOT, d)));
const text = (f: string) => readFileSync(f, "utf8");
const isClient = (f: string) => /^\s*["']use client["']/.test(text(f));

/** Resolves an import specifier to a file on disk, or null when it is a package. */
function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : null;
  if (!base) return null;
  return [".tsx", ".ts", "/index.ts", "/index.tsx"].map((e) => base + e).find(existsSync) ?? null;
}

describe("server and client modules in the marketing site", () => {
  it("keeps the menu data in a plain module that both sides import", () => {
    expect(isClient(join(ROOT, "lib/marketing/nav-data.ts"))).toBe(false);
    for (const list of [PLATFORM_WORKSPACES, PLATFORM_CORE, SOLUTIONS_NAV, WEBSITES_NAV, PHILOSOPHY_NAV, RESOURCES_NAV]) { expect(Array.isArray(list)).toBe(true); expect(list.length).toBeGreaterThan(0); }
    expect(text(join(ROOT, "components/marketing/MarketingChrome.tsx"))).toMatch(/from "@\/lib\/marketing\/nav-data"/);
    expect(text(join(ROOT, "components/marketing/MarketingChrome.tsx"))).not.toMatch(/PLATFORM_WORKSPACES[\s\S]{0,40}from "@\/components\/marketing\/MarketingMegaNav"/);
  });

  it("never imports a constant, helper or object from a client file into a server file", () => {
    const offenders: string[] = [];
    for (const f of files.filter((x) => !isClient(x))) {
      for (const m of text(f).matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)) {
        if (m[1]) continue;
        const target = resolve(f, m[3]!);
        if (!target || !isClient(target)) continue;
        for (const raw of m[2]!.split(",").map((s) => s.trim()).filter(Boolean)) {
          if (raw.startsWith("type ")) continue;
          const name = raw.split(/\s+as\s+/)[0]!;
          // a component is PascalCase; anything else (UPPER_CASE data, camelCase helpers) would arrive as a client reference
          if (!/^[A-Z][a-z0-9]/.test(name) || /^[A-Z0-9_]+$/.test(name)) offenders.push(`${relative(ROOT, f).split(sep).join("/")} imports ${name} from a client file`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("uses no inline styles", () => { for (const f of files) expect(text(f), f).not.toMatch(/style=\{\{/); });
});

describe("marketing links", () => {
  const pages = walk(join(ROOT, "app")).filter((f) => f.endsWith("page.tsx")).map((f) => "/" + relative(join(ROOT, "app"), dirname(f)).split(sep).filter((s) => !(s.startsWith("(") && s.endsWith(")"))).join("/"));
  const routes = new Set(pages.map((p) => (p === "/" ? "/" : p)));
  const dyn = [...routes].filter((r) => r.includes("["));
  const catalog = text(join(ROOT, "lib/marketing/catalog.ts"));
  it("every internal href points at a real page", () => {
    const bad: string[] = [];
    for (const f of files) for (const m of text(f).matchAll(/href\s*[:=]\s*\{?\s*["'`](\/[^"'`#?\s$]*)/g)) {
      const p = m[1]!.length > 1 ? m[1]!.replace(/\/$/, "") : m[1]!;
      if (routes.has(p)) continue;
      const segs = p.split("/");
      const hit = dyn.find((r) => { const rs = r.split("/"); return rs.length === segs.length && rs.every((s, i) => s.startsWith("[") || s === segs[i]); });
      if (hit && catalog.includes(segs[segs.length - 1]!)) continue;
      bad.push(`${relative(ROOT, f).split(sep).join("/")} -> ${m[1]}`);
    }
    expect(bad).toEqual([]);
  });
  it("keeps internal terms out of the public copy", () => {
    const copy = [text(join(ROOT, "lib/marketing/catalog.ts")), text(join(ROOT, "lib/marketing/nav-data.ts"))].join("\n");
    expect(copy).not.toMatch(/api\/v1|service_role|tenantRoute|row.level security|\bRLS\b|[a-z]+:(read|manage|scan|governance)\b|core\.[a-z_]+/);
  });
});
