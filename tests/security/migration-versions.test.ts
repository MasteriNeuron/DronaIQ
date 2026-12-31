import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const DIR = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();

describe("migration versions", () => {
  it("every file name starts with a 14-digit version", () => {
    expect(files.filter((f) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(f))).toEqual([]);
  });
  it("no two migrations share a version (a duplicate version breaks the migration history)", () => {
    const byVersion = new Map<string, string[]>();
    for (const f of files) { const v = f.slice(0, 14); byVersion.set(v, [...(byVersion.get(v) ?? []), f]); }
    expect([...byVersion].filter(([, fs]) => fs.length > 1)).toEqual([]);
  });
  it("the Module 16 migrations use their own 2026121901600x range", () => {
    expect(files.filter((f) => f.includes("library") && f.startsWith("2026121901600")).map((f) => f.slice(0, 14)).sort()).toEqual(["20261219016001", "20261219016002", "20261219016003"]);
  });
});
