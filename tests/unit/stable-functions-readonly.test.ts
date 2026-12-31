import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * PostgREST runs STABLE and IMMUTABLE functions in a read-only transaction. A function declared that way which writes
 * (insert, update, delete or an audit helper) fails at run time with SQLSTATE 25006 and the API returns 500.
 * Functions made volatile by a later migration are listed in `fixedLater`.
 */
const dir = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const all = files.map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);
const fn = /create (?:or replace )?function ([\w.]+)\(([^$]*?)\) returns [^$]*?language (?:plpgsql|sql) (stable|immutable)[^$]*?\$(\w*)\$([\s\S]*?)\$\4\$/gi;

const fixedLater = new Set(
  all.flatMap(([, s]) => [...s.matchAll(/alter function ([\w.]+)\([^)]*\) volatile/gi)].map((m) => (m[1] ?? "").toLowerCase())),
);

describe("stable functions do not write", () => {
  it("no STABLE or IMMUTABLE function inserts, updates, deletes or logs", () => {
    const bad: string[] = [];
    for (const [file, sql] of all) {
      for (const m of sql.matchAll(fn)) {
        const body = m[5] ?? "";
        const writes = /\b(insert\s+into|update\s+(public|private)\.|delete\s+from)\b/i.test(body) || /perform\s+private\.\w*(event|audit|log)\w*\(/i.test(body);
        if (writes && !fixedLater.has((m[1] ?? "").toLowerCase())) bad.push(`${m[1] ?? "?"} in ${file}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("the two report functions that wrote while stable are made volatile", () => {
    expect(fixedLater.has("public.caf_report_v1")).toBe(true);
    expect(fixedLater.has("public.alu_report_v1")).toBe(true);
  });
});
