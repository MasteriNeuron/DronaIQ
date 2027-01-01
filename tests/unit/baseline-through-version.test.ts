import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyMigrations, parseArgs } from "../../scripts/apply-migrations.mjs";

/** A migration list whose last six digits are NOT in order, like the real one after 20261217. */
function dir() {
  const d = mkdtempSync(join(tmpdir(), "mig-"));
  for (const v of ["20261217000060_a", "20261217000061_b", "20261219000047_c", "20261219000048_d"]) writeFileSync(join(d, `${v}.sql`), `select '${v}';`);
  return d;
}
const client = () => ({
  tracked: new Map<string, string>(),
  async query(sql: string, p?: unknown[]) { if (/select version, checksum/.test(sql)) return { rows: [] }; if (/to_regclass/.test(sql)) return { rows: [{ present: true }] }; void p; return { rows: [] }; },
  async exec() { return {}; },
});

describe("--baseline-through-version", () => {
  it("parses a 14-digit version and rejects anything else", () => {
    expect(parseArgs(["--baseline-through-version", "20261217000060"]).baselineThroughVersion).toBe("20261217000060");
    expect(() => parseArgs(["--baseline-through-version", "60"])).toThrow(/14-digit/);
  });
  it("baselines by full version, so a file whose last digits are lower is still pending", async () => {
    const r = await applyMigrations(client(), { dir: dir(), baselineThroughVersion: "20261217000060", dryRun: true });
    expect(r.baselined).toEqual(["20261217000060_a.sql"]);
    expect(r.pending).toEqual(["20261217000061_b.sql", "20261219000047_c.sql", "20261219000048_d.sql"]);
  });
  it("the old number option would have skipped real migrations (why the new one exists)", async () => {
    const r = await applyMigrations(client(), { dir: dir(), baselineThrough: 60, dryRun: true });
    expect(r.baselined).toContain("20261219000047_c.sql");
  });
  it("refuses a version that is not a file, and refuses both options together", async () => {
    await expect(applyMigrations(client(), { dir: dir(), baselineThroughVersion: "20261217000099", dryRun: true })).rejects.toThrow(/not the version of any/);
    await expect(applyMigrations(client(), { dir: dir(), baselineThrough: 1, baselineThroughVersion: "20261217000060", dryRun: true })).rejects.toThrow(/not both/);
  });
});

describe("dry run writes nothing", () => {
  it("does not create the tracking table and issues no write statements", async () => {
    const seen: string[] = [];
    const c = {
      async query(sql: string) { seen.push(sql); if (/to_regclass\('dronaiq_ops/.test(sql)) return { rows: [{ present: false }] }; if (/to_regclass\('public\.tenants/.test(sql)) return { rows: [{ present: true }] }; return { rows: [] }; },
      async exec(sql: string) { seen.push("EXEC " + sql); return {}; },
    };
    const r = await applyMigrations(c, { dir: dir(), baselineThroughVersion: "20261217000060", dryRun: true });
    expect(r.pending.length).toBe(3);
    const writes = seen.filter((q) => /^EXEC|create |insert |alter |drop |revoke /i.test(q.trim()));
    expect(writes).toEqual([]);
  });
});
