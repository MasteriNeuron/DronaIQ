import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

describe("library missing copies are reported", () => {
  const sql = readFileSync("supabase/migrations/20261231000520_library_missing_copies_reported.sql", "utf8");
  it("the seed-copies trigger writes a discrepancy when it records missing copies", () => {
    expect(sql).toMatch(/create or replace function private\.library_seed_copies_trigger/);
    expect(sql).toMatch(/insert into public\.library_stock_discrepancies/);
    expect(sql).toMatch(/'legacy_copies_created'/);
  });
  it("books that already have unreported missing copies get one", () => {
    expect(sql).toMatch(/where c\.status = 'missing'/);
    expect(sql).toMatch(/not exists \(select 1 from public\.library_stock_discrepancies/);
  });
  it("uses a kind the table allows", () => {
    const base = readFileSync("supabase/migrations/20261219016001_library_management_completion.sql", "utf8");
    expect(base).toMatch(/kind in \([^)]*'legacy_copies_created'/);
  });
});
