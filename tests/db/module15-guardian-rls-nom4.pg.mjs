/**
 * Module 15 acceptance fix F1 — guardian access with Module 4 ABSENT (real PostgreSQL, synthetic data only).
 * Contract: without Module 4 the transport tables are FAIL-CLOSED for guardians (no row, no child in the parent summary), staff are
 * unaffected, and the helper functions are not callable by anon or authenticated users.
 * Run: DATABASE_URL=postgres://postgres@/postgres?host=/tmp/pg&port=54329 node tests/db/module15-guardian-rls-nom4.pg.mjs
 */
import { runSuite, makeSchool, eq, ok, fails } from "./module15-pg-harness.mjs";
import { LEGACY_TABLES, M15_TABLES, seedGuardianCase, parentRows, parentSummary } from "./module15-guardian-fixture.mjs";

await runSuite({ name: "module15-guardian-rls-nom4", expectedTests: 7, async body({ db, R }) {
  const c = await db.connect();
  const none = (r) => Object.fromEntries(Object.keys(r).map((k) => [k, 0]));
  const s = await makeSchool(c);
  await seedGuardianCase(c, s);

  await R.test("setup check: Module 4 really is absent in this database", async () => {
    eq((await c.query("select to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is null as absent")).rows[0].absent, true);
    eq((await c.query("select to_regprocedure('public.authorize_guardian_access(uuid,uuid,uuid,text,text)') is null as absent")).rows[0].absent, true);
  });
  await R.test("a linked parent reads NO row of the five legacy tables (fail closed, not 'link exists = access')", async () => {
    const r = await parentRows(c, s.users.parent, LEGACY_TABLES);
    eq(r, none(r));
  });
  await R.test("a linked parent reads no row of the Module 15 evidence tables either", async () => {
    const r = await parentRows(c, s.users.parent, M15_TABLES);
    eq(r, none(r));
  });
  await R.test("the parent application path returns no child, event or notice without Module 4", async () => {
    eq(await parentSummary(c, s), { children: 0, assignment: 0, events: 0, notices: 0 });
  });
  await R.test("staff are unaffected: principal and admin_staff still read the five tables", async () => {
    for (const u of [s.users.principal, s.users.admin]) {
      const r = await parentRows(c, u, LEGACY_TABLES);
      for (const t of LEGACY_TABLES) ok(r[t] >= 1, `${t} not visible to staff: ${JSON.stringify(r)}`);
    }
  });
  await R.test("a parent of another child in the same school and a user with no membership read nothing", async () => {
    const other = await s.member("parent");
    eq(Object.values(await parentRows(c, other, LEGACY_TABLES)).reduce((a, b) => a + b, 0), 0);
    const stranger = await s.user();
    eq(Object.values(await parentRows(c, stranger, LEGACY_TABLES)).reduce((a, b) => a + b, 0), 0);
  });
  await R.test("helper functions: anon/authenticated cannot call the decision function; the RLS entry point is safe to call (returns false)", async () => {
    await c.query("begin"); await c.query("set local role authenticated");
    await fails(c.query("select private.transport_guardian_allowed($1,$2,$3)", [s.tenant, s.students[0], s.users.parent]), "42501").finally(() => c.query("rollback"));
    await c.query("begin"); await c.query("set local role anon");
    await fails(c.query("select private.transport_guardian_can_read($1,$2)", [s.tenant, s.students[0]]), "42501").finally(() => c.query("rollback"));
    await c.query("begin"); await c.query("set local role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, true)", [s.users.parent]);
    const r = (await c.query("select private.transport_guardian_can_read($1,$2) as v", [s.tenant, s.students[0]])).rows[0].v; await c.query("rollback");
    eq(r, false);
  });
  await c.end();
}});
