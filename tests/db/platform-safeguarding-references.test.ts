/**
 * Platform hardening, P0: no function outside M34 reads safeguarding or support-record tables except the named, reviewed contracts.
 * This is a structural check on the installed database, so a new function that reaches into M34 fails here until someone reviews it.
 * Also: no domain event or notification text written by M34 carries a name or narrative. Synthetic data only.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus } from "./multicampus-fixture";

let db: PGlite;
beforeAll(async () => { db = await createDb(); await seedMulticampus(db); }, 600_000);

// Reviewed contracts that may read M34 tables. Each is minimal by design (see the matrix).
const REVIEWED: Record<string, string> = {
  "doc_parent_gate": "M25 asks M34 who may open a linked document (id and level only)",
  "ext_safe_accommodations": "M35 reads approved, in-effect operating instructions only",
};

describe("who reaches into M34", () => {
  it("only M34's own functions and the reviewed contracts reference sg_* or sup_* tables", async () => {
    const rows = (await db.query<{ proname: string }>(`
      select distinct p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and p.prosrc ~ '(public\\.)?\\m(sg|sup)_(cases|notes|access|documents|breakglass|profiles|accommodations|plans|referrals|concerns|actions|reviews|meetings)\\M'
         and p.proname !~ '^(sg_|sup_|sp_)'
       order by 1`)).rows.map((r) => r.proname);
    const unexpected = rows.filter((n) => !Object.keys(REVIEWED).some((k) => n.includes(k)));
    expect(unexpected).toEqual([]);
  });
  it("M34 events and notifications carry only generic text and ids", async () => {
    const src = (await db.query<{ prosrc: string; proname: string }>(`select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.proname ~ '^(sg_|sup_|sp_)' and p.prosrc ~ 'emit_domain_event|private\\.notify'`)).rows;
    expect(src.length).toBeGreaterThan(0);
    for (const r of src) {
      for (const m of r.prosrc.matchAll(/private\.notify\([^;]*?'system',\s*([^;]*?)\);/g)) {
        // the title and body arguments must not interpolate a column such as a name, body, concern or summary
        expect(m[1], `${r.proname}: ${m[1]}`).not.toMatch(/\b(\w+\.)?(body|summary|concern|narrative|full_name|student_name|reason|note)\b\s*(\|\||,|\))/);
      }
    }
  });
});
