#!/usr/bin/env node
// Detects migration version collisions. Usage: node scripts/check-migration-versions.mjs [dir ...]
// With no arguments it checks ./supabase/migrations. With several directories (for example the migration folders of other module
// worktrees) it also reports a version used by two different file names across them. Identical file names are the same migration.
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const dirs = process.argv.slice(2).length ? process.argv.slice(2) : [join(process.cwd(), "supabase", "migrations")];
const seen = new Map(); // version -> Map(fileName -> dir)
let bad = 0;
for (const d of dirs) {
  const dir = resolve(d);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql"))) {
    const m = /^(\d{14})_/.exec(f);
    if (!m) { console.error(`BAD NAME  ${dir}/${f}: expected <14-digit version>_name.sql`); bad++; continue; }
    const byName = seen.get(m[1]) ?? new Map();
    if (!byName.has(f)) byName.set(f, dir);
    seen.set(m[1], byName);
  }
}
for (const [version, byName] of [...seen].sort()) {
  if (byName.size > 1) { bad++; console.error(`COLLISION ${version}:`); for (const [f, d] of byName) console.error(`   ${f}   (${d})`); }
}
console.log(`${seen.size} distinct versions checked across ${dirs.length} folder(s); ${bad} problem(s)`);
process.exit(bad ? 1 : 0);
