/**
 * Module 15 + Module 4 contract check on real PostgreSQL (synthetic data only).
 * Module 4's migrations are NOT part of this branch, so the suite needs them from a path in M4_MIGRATIONS_DIR
 * (a directory holding the four Module 4 SQL files, applied in name order). Without it: exit 2 "NOT RUN".
 * It proves: (a) the Module 4 migrations apply on top of the Module 15 remediation migration, (b) the remediation migration
 * can be re-applied afterwards, (c) authorize_guardian_access / check_fam_consent return the contract the Module 15 adapter
 * (lib/modules/transport-fleet/guardian.ts) requires, and deny for each blocking state.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createDatabase, makeSchool, createRunner, eq, ok, fails } from "./module15-pg-harness.mjs";

const dir = process.env.M4_MIGRATIONS_DIR;
if (!dir) { console.error("NOT RUN: set M4_MIGRATIONS_DIR to a folder with the Module 4 migration files."); process.exit(2); }
const db = await createDatabase();
const R = createRunner("module15-guardian-m4");
let exit = 1;
try {
  const c = await db.connect();
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) await c.query(readFileSync(path.join(dir, f), "utf8"));
  await c.query(readFileSync(path.resolve("supabase/migrations/20261219015002_m15_transport_remediation.sql"), "utf8"));
  console.log(`\n[setup] ${db.migrations} repo migrations + ${files.length} Module 4 files applied; remediation re-applied after Module 4`);

  const s = await makeSchool(c);
  const parent = s.users.parent, stu = s.students[0];
  const [{ id: gid }] = (await c.query("insert into public.guardians (tenant_id, user_id, full_name, phone) values ($1,$2,'Parent One','+919800000001') returning id", [s.tenant, parent])).rows;
  const [{ id: lid }] = (await c.query("insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ($1,$2,$3,'mother',true) returning id", [s.tenant, stu, gid])).rows;
  const access = async (student = stu, cat = "transport") => (await c.query("select public.authorize_guardian_access($1,$2,$3,$4,'live bus tracking') r", [s.tenant, parent, student, cat])).rows[0].r;
  const consent = async (p = "transport_tracking") => (await c.query("select public.check_fam_consent($1,$2,$3,'') r", [s.tenant, stu, p])).rows[0].r;

  await R.test("contract shape the adapter requires", async () => {
    const r = await access(); eq(r.contract, "guardian-access.v1"); eq(r.allowed, true);
    const k = await consent(); eq(k.contract, "guardian-consent.v1");
  });
  await R.test("no consent record => consent NOT granted (adapter denies tracking)", async () => { eq((await consent()).granted, false); });
  await R.test("a parent with no link to the student is denied", async () => {
    const r = await access(s.students[1]); eq(r.allowed, false);
  });
  await R.test("disputed link denied", async () => {
    await c.query("update public.student_guardians set verification_status='disputed' where id=$1", [lid]);
    eq((await access()).allowed, false); eq((await access()).reason, "link_disputed");
    await c.query("update public.student_guardians set verification_status='verified' where id=$1", [lid]);
  });
  await R.test("suspended link denied", async () => {
    await c.query("update public.student_guardians set access_state='suspended' where id=$1", [lid]);
    eq((await access()).allowed, false); eq((await access()).reason, "link_suspended");
    await c.query("update public.student_guardians set access_state='active' where id=$1", [lid]);
  });
  await R.test("revoked/unverified link denied", async () => {
    await c.query("update public.student_guardians set verification_status='revoked' where id=$1", [lid]);
    eq((await access()).allowed, false);
    await c.query("update public.student_guardians set verification_status='verified' where id=$1", [lid]);
  });
  await R.test("unknown category and empty purpose raise (adapter treats as denial)", async () => {
    await fails(c.query("select public.authorize_guardian_access($1,$2,$3,'nonsense','x y z')", [s.tenant, parent, stu]), "22023");
    await fails(c.query("select public.authorize_guardian_access($1,$2,$3,'transport','')", [s.tenant, parent, stu]), "22023");
  });
  await R.test("Module 15 tables still reject parent reads of evidence after Module 4 is applied", async () => {
    await c.query("begin"); await c.query("set local role authenticated"); await c.query("select set_config('request.jwt.claim.sub',$1,true)", [parent]);
    const n = (await c.query("select count(*)::int n from public.transport_gps_events")).rows[0].n; await c.query("rollback");
    eq(n, 0);
  });
  ok(true);
  exit = R.summary() === 0 ? 0 : 1;
} catch (e) { console.error("SUITE ERROR:", e.message); exit = 1; }
finally {
  try { await db.drop(); console.log("cleanup: disposable database dropped"); } catch (e) { console.error("CLEANUP FAILED:", e.message); exit = 1; }
}
console.log(exit === 0 ? "PASS: module15-guardian-m4" : "FAIL: module15-guardian-m4");
process.exit(exit);
