/**
 * Module 15 acceptance fix F1 — guardian access WITH Module 4 applied (real PostgreSQL, synthetic data only).
 * Direct database reads (authenticated role, RLS) and the parent application path (transport_parent_summary) must follow
 * Module 4's decision for the TRANSPORT category: verified, revoked, suspended, disputed, custody order, category_block[transport].
 * Module 4's migrations are not part of this branch: set M4_MIGRATIONS_DIR to a folder holding its SQL files (applied in name order),
 * otherwise this suite reports NOT RUN (exit 2). The same run proves the M15 migrations are order independent
 * (applied before Module 4, then re-applied after it).
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { runSuite, makeSchool, eq, ok } from "./module15-pg-harness.mjs";
import { LEGACY_TABLES, M15_TABLES, seedGuardianCase, parentRows, parentSummary } from "./module15-guardian-fixture.mjs";

const dir = process.env.M4_MIGRATIONS_DIR;
if (!dir) { console.error("NOT RUN: set M4_MIGRATIONS_DIR to a folder with the Module 4 migration files."); process.exit(2); }

await runSuite({ name: "module15-guardian-rls", expectedTests: 14, async body({ db, R }) {
  const c = await db.connect();
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) await c.query(readFileSync(path.join(dir, f), "utf8"));
  for (const f of ["20261219015002_m15_transport_remediation.sql", "20261219015003_m15_acceptance_guardian_rls.sql"]) await c.query(readFileSync(path.resolve("supabase/migrations", f), "utf8"));
  console.log(`\n[setup] ${db.migrations} repo migrations + ${files.length} Module 4 files; M15 follow-ups re-applied after Module 4`);

  const s = await makeSchool(c);
  const { student, guardianId, linkId } = await seedGuardianCase(c, s);
  const BASE = { student_transport_assignments: 1, transport_trips: 1, transport_boarding_events: 1, transport_routes: 1, transport_stops: 3 };
  const ZERO = Object.fromEntries(LEGACY_TABLES.map((t) => [t, 0]));
  const ALL = [...LEGACY_TABLES, ...M15_TABLES];
  const SUMMARY_OPEN = { children: 1, assignment: 1, events: 1, notices: 1 };
  const SUMMARY_CLOSED = { children: 0, assignment: 0, events: 0, notices: 0 };
  const authorize = async () => (await c.query("select public.authorize_guardian_access($1,$2,$3,'transport','live bus tracking') r", [s.tenant, s.users.parent, student])).rows[0].r;
  /** Direct reads + parent application path + the Module 4 service contract, all at once. */
  const probe = async () => {
    const rows = await parentRows(c, s.users.parent, ALL);
    return { legacy: Object.fromEntries(LEGACY_TABLES.map((t) => [t, rows[t]])), m15: Object.fromEntries(M15_TABLES.map((t) => [t, rows[t]])), summary: await parentSummary(c, s), contract: await authorize() };
  };
  const m15Closed = Object.fromEntries(M15_TABLES.map((t) => [t, 0]));
  const expectClosed = async (why) => {
    const p = await probe();
    eq(p.legacy, ZERO, `${why}: legacy tables`); eq(p.m15, m15Closed, `${why}: M15 tables`); eq(p.summary, SUMMARY_CLOSED, `${why}: parent summary`); eq(p.contract.allowed, false, `${why}: contract`);
    return p;
  };
  const expectOpen = async (why) => {
    const p = await probe();
    eq(p.legacy, BASE, `${why}: legacy tables`); eq(p.m15, m15Closed, `${why}: M15 tables stay closed to guardians`); eq(p.summary, SUMMARY_OPEN, `${why}: parent summary`); eq(p.contract.allowed, true, `${why}: contract`);
  };
  const setLink = (col, v) => c.query(`update public.student_guardians set ${col}=$1 where id=$2`, [v, linkId]);
  let orderId;
  const restrict = async (kind, categories = []) => {
    if (!orderId) {
      orderId = (await c.query(`insert into public.fam_custody_orders (tenant_id,code,student_id,order_kind,order_ref,issued_by,effective_from,summary,status,created_by,approved_by,approved_at)
        values ($1,'CO-F1',$2,'court_order','Order F1/2026','Family Court',current_date - 1,'Synthetic order for the F1 test','active',$3,$4,now()) returning id`, [s.tenant, student, s.users.principal, s.users.admin])).rows[0].id;
    }
    await c.query("delete from public.fam_custody_restrictions where order_id=$1", [orderId]);
    await c.query("insert into public.fam_custody_restrictions (tenant_id,order_id,student_id,guardian_id,kind,categories) values ($1,$2,$3,$4,$5,$6)", [s.tenant, orderId, student, guardianId, kind, categories]);
  };
  const within = async (on, off, fn) => { await on(); try { return await fn(); } finally { await off(); } };
  const lift = () => c.query("update public.fam_custody_restrictions set status='lifted' where order_id=$1", [orderId]);

  await R.test("verified, active, transport-granted guardian keeps legitimate access (direct reads and application path)", async () => { await expectOpen("verified"); });
  await R.test("disputed link: no rows, no summary", async () => {
    await within(() => setLink("verification_status", "disputed"), () => setLink("verification_status", "verified"), () => expectClosed("disputed"));
  });
  await R.test("revoked link: no rows, no summary", async () => {
    await within(() => setLink("verification_status", "revoked"), () => setLink("verification_status", "verified"), () => expectClosed("revoked"));
  });
  await R.test("suspended link: no rows, no summary", async () => {
    await within(() => setLink("access_state", "suspended"), () => setLink("access_state", "active"), () => expectClosed("suspended"));
  });
  await R.test("custody order no_info_access (restricted_by_order): no rows, no summary", async () => {
    await within(() => restrict("no_info_access"), lift, async () => { const p = await expectClosed("no_info_access"); eq(p.contract.reason, "restricted_by_order"); });
  });
  await R.test("custody category_block[transport] ONLY: no rows, no summary (the audited F1 gap)", async () => {
    await within(() => restrict("category_block", ["transport"]), lift, async () => { const p = await expectClosed("category_block[transport]"); eq(p.contract.reason, "restricted_by_order"); });
  });
  await R.test("category_block for ANOTHER category (fees) does not hide transport", async () => {
    await within(() => restrict("category_block", ["fees"]), lift, () => expectOpen("category_block[fees]"));
  });
  await R.test("no_pickup order alone does not hide transport (it is a pickup-mode restriction in Module 4)", async () => {
    await within(() => restrict("no_pickup"), lift, () => expectOpen("no_pickup"));
  });
  await R.test("transport grant withdrawn (category_not_granted): no rows, no summary", async () => {
    const grant = (v) => () => c.query("update public.fam_access_grants set allowed=$3 where tenant_id=$1 and link_id=$2 and category='transport'", [s.tenant, linkId, v]);
    await within(grant(false), grant(true), async () => { const p = await expectClosed("grant withdrawn"); eq(p.contract.reason, "category_not_granted"); });
  });
  await R.test("restriction lifted and state restored: access returns", async () => { await expectOpen("restored"); });
  await R.test("inactive guardian record: no rows, no summary", async () => {
    const st = (v) => () => c.query("update public.guardians set status=$2 where id=$1", [guardianId, v]);
    await within(st("inactive"), st("active"), () => expectClosed("guardian inactive"));
  });
  await R.test("a parent linked to a DIFFERENT child (and one with no guardian record) sees none of this child's transport data", async () => {
    const other = await s.member("parent");
    const [{ id: g2 }] = (await c.query("insert into public.guardians (tenant_id, user_id, full_name, phone) values ($1,$2,'Parent Two','+919800000002') returning id", [s.tenant, other])).rows;
    await c.query("insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship) values ($1,$2,$3,'father')", [s.tenant, s.students[1], g2]);
    eq(Object.values(await parentRows(c, other, ALL)).reduce((a, b) => a + b, 0), 0);
    const bare = await s.member("parent");
    eq(Object.values(await parentRows(c, bare, ALL)).reduce((a, b) => a + b, 0), 0);
  });
  await R.test("parity: for every state the direct-read decision equals Module 4's authorize_guardian_access decision", async () => {
    const states = [
      ["verified", async () => {}, async () => {}],
      ["disputed", () => setLink("verification_status", "disputed"), () => setLink("verification_status", "verified")],
      ["revoked", () => setLink("verification_status", "revoked"), () => setLink("verification_status", "verified")],
      ["suspended", () => setLink("access_state", "suspended"), () => setLink("access_state", "active")],
      ["order", () => restrict("no_info_access"), lift],
      ["block-transport", () => restrict("category_block", ["transport"]), lift],
      ["block-fees", () => restrict("category_block", ["fees"]), lift],
    ];
    for (const [name, on, off] of states) {
      const p = await within(on, off, probe);
      const open = Object.values(p.legacy).some((n) => n > 0);
      eq(open, p.contract.allowed, `${name}: direct reads (${open}) disagree with the contract (${p.contract.allowed})`);
      eq(p.summary.children === 1, p.contract.allowed, `${name}: parent summary disagrees with the contract`);
    }
  });
  await R.test("staff are unaffected by guardian restrictions", async () => {
    const r = await within(() => restrict("category_block", ["transport"]), lift, () => parentRows(c, s.users.admin, LEGACY_TABLES));
    for (const t of LEGACY_TABLES) ok(r[t] >= 1, `${t} hidden from staff: ${JSON.stringify(r)}`);
  });
  await c.end();
}});
