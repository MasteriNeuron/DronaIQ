/**
 * Module 15 acceptance fix F2 — mutation test of the real-PostgreSQL harness itself.
 * The finding: a suite that threw AFTER its last assertion (or failed to clean up) could still print PASS and exit 0.
 * This script proves the harness can no longer be fooled. It copies the concurrency suite and the harness into a scratch folder,
 * injects one fault at a time, runs the mutant, and REQUIRES a nonzero exit and NO "PASS" line. A control run (no fault) must still PASS.
 * Any disposable database a mutant leaks (the cleanup mutant leaks one on purpose) is dropped here.
 *   DATABASE_URL=postgres://postgres@/postgres?host=/tmp/pg&port=54329 node tests/db/module15-harness-mutation.mjs
 * Exit 0 only if every mutant was caught and the control passed. Without DATABASE_URL: NOT RUN, exit 2.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync, copyFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { loadPg, adminUrl } from "./module15-pg-harness.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");
if (!process.env.DATABASE_URL) { console.error("NOT RUN: set DATABASE_URL (module15-harness-mutation)."); process.exit(2); }

const harnessSrc = readFileSync(path.join(here, "module15-pg-harness.mjs"), "utf8");
const suiteSrc = readFileSync(path.join(here, "module15-concurrency.pg.mjs"), "utf8");
const must = (src, needle, label) => { if (!src.includes(needle)) throw new Error(`mutation anchor not found: ${label}`); return src; };
const BODY_OPEN = "async body({ db, R }) {";
const BODY_CLOSE = "\n}});";
must(suiteSrc, BODY_OPEN, "body open"); must(suiteSrc, BODY_CLOSE, "body close"); must(suiteSrc, "expectedTests: 5", "expectedTests");
must(harnessSrc, "await admin.query(`drop database ${name}`);", "drop statement"); must(harnessSrc, 'path.resolve(here, "..", "..")', "repo path");

const mutants = [
  { name: "exception AFTER the last assertion (the original false green)", suite: (s) => s.replace(BODY_CLOSE, `\n  throw new Error("injected after all assertions");${BODY_CLOSE}`), why: /injected after all assertions/ },
  { name: "exception BEFORE any assertion", suite: (s) => s.replace(BODY_OPEN, `${BODY_OPEN} throw new Error("injected before assertions");`), why: /injected before assertions/ },
  { name: "expected assertion count is one too high", suite: (s) => s.replace("expectedTests: 5", "expectedTests: 6"), why: /expected 6 assertions but 5 ran/ },
  { name: "expected assertion count is one too low", suite: (s) => s.replace("expectedTests: 5", "expectedTests: 4"), why: /expected 4 assertions but 5 ran/ },
  { name: "unhandled promise rejection escapes the body", suite: (s) => s.replace(BODY_OPEN, `${BODY_OPEN} Promise.reject(new Error("injected unhandled rejection"));`), why: /injected unhandled rejection/ },
  { name: "cleanup fails (database cannot be dropped)", harness: (h) => h.replace("await admin.query(`drop database ${name}`);", 'throw new Error("injected cleanup failure");'), why: /cleanup failed: injected cleanup failure/ },
];

const { default: pg } = await loadPg();
const listDbs = async () => { const a = new pg.Client({ connectionString: adminUrl() }); await a.connect(); const r = await a.query("select datname from pg_database where datname like 'm15_h_%'"); await a.end(); return new Set(r.rows.map((x) => x.datname)); };
const dropLeaks = async (before) => {
  const a = new pg.Client({ connectionString: adminUrl() }); await a.connect(); let n = 0;
  for (const d of await listDbs()) if (!before.has(d)) {
    await a.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()", [d]);
    await a.query(`drop database if exists ${d}`); n++;
  }
  await a.end(); return n;
};

const scratchRoot = path.join(here, ".mutation-scratch");
mkdirSync(scratchRoot, { recursive: true });
const run = (mutant) => {
  const dir = mkdtempSync(path.join(scratchRoot, "m-"));
  const h = (mutant.harness ?? ((x) => x))(harnessSrc).replace('path.resolve(here, "..", "..")', JSON.stringify(repo));
  const s = (mutant.suite ?? ((x) => x))(suiteSrc);
  writeFileSync(path.join(dir, "module15-pg-harness.mjs"), h);
  writeFileSync(path.join(dir, "suite.mjs"), s);
  copyFileSync(path.join(here, "pg-bootstrap.sql"), path.join(dir, "pg-bootstrap.sql"));
  const r = spawnSync(process.execPath, [path.join(dir, "suite.mjs")], { encoding: "utf8", env: process.env, timeout: 240_000 });
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

let bad = 0, leaked = 0;
try {
  const before = await listDbs();
  const control = run({ name: "control" });
  const controlOk = control.code === 0 && /^PASS: /m.test(control.out);
  console.log(`${controlOk ? "ok  " : "FAIL"} control (no fault) still passes: exit ${control.code}`);
  if (!controlOk) { bad++; console.error(control.out.split("\n").slice(-12).join("\n")); }
  for (const m of mutants) {
    const r = run(m);
    const caught = r.code !== 0 && !/^PASS: /m.test(r.out) && m.why.test(r.out); // caught for the RIGHT reason, not because the mutant could not start
    console.log(`${caught ? "ok  " : "FAIL"} mutant caught: ${m.name} (exit ${r.code}, PASS line printed: ${/^PASS: /m.test(r.out)})`);
    if (!caught) { bad++; console.error(r.out.split("\n").slice(-12).join("\n")); }
    leaked += await dropLeaks(before);
  }
} finally {
  rmSync(scratchRoot, { recursive: true, force: true });
}
console.log(`cleanup: ${leaked} leaked mutant database(s) dropped by the mutation test`);
const total = mutants.length + 1;
console.log(bad === 0 ? `PASS: module15-harness-mutation (${mutants.length}/${mutants.length} mutants caught, control passes)` : `FAIL: module15-harness-mutation (${bad} of ${total} checks failed)`);
process.exit(bad === 0 ? 0 : 1);
