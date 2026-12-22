/**
 * Cross-module migration replay for Module 25 on a DISPOSABLE LOCAL PostgreSQL.
 * Usage: node tests/db/module25-cross-module-replay.mjs <directory containing every migration to apply>
 * Build the directory by copying this branch's supabase/migrations and the migration files that other module branches add
 * (Module 4, 9, 10, 11, 12, 16, 17, 18, 24, 28...). It applies them in version order on a new database, then runs a smoke test of the vault
 * against the REAL Module 4 (guardian access) and Module 28 (campus scope) functions instead of stand-ins, and drops the database.
 * Connects only to 127.0.0.1 on REPLAY_PG_PORT (default 55432), user postgres.
 */
import pg from "pg";
import { readdirSync, readFileSync } from "node:fs";

const dir = process.argv[2];
if (!dir) { console.error("usage: node tests/db/module25-cross-module-replay.mjs <migrations dir>"); process.exit(2); }
const port = process.env.REPLAY_PG_PORT ?? "55432";
const mkClient = (db) => new pg.Client({ connectionString: `postgres://postgres@127.0.0.1:${port}/${db}` });
const BOOT = `
  do $$ begin
   if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
   if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
   if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  end $$;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`;

const name = "replay_" + Date.now().toString(36);
const admin = mkClient("postgres"); await admin.connect(); await admin.query(`create database ${name}`); await admin.end();
const c = mkClient(name); await c.connect(); await c.query(BOOT);
const files = readdirSync(dir).filter((n) => n.endsWith(".sql")).sort();
const versions = files.map((f) => f.split("_")[0]);
const dupes = versions.filter((v, i) => versions.indexOf(v) !== i);
let failed = null, applied = 0;
for (const f of files) { try { await c.query(readFileSync(`${dir}/${f}`, "utf8")); applied++; } catch (e) { failed = { file: f, message: e.message }; break; } }
console.log(`${failed || dupes.length ? "FAIL" : "PASS"} migrations applied: ${applied}/${files.length}${failed ? " " + JSON.stringify(failed) : ""}${dupes.length ? " DUPLICATE VERSIONS " + dupes.join(",") : ""}`);
if (failed || dupes.length) process.exitCode = 1;

if (!failed) {
  const q = async (s, p = []) => (await c.query(s, p)).rows;
  const check = (label, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${label}${extra ? " " + extra : ""}`); if (!ok) process.exitCode = 1; };
  check("vault functions present", (await q("select count(*)::int n from pg_proc where proname like 'docs\\_%'"))[0].n >= 20);
  check("M4 fam_access_reason present", (await q("select to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is not null v"))[0].v);
  check("M28 campus_allows_user present", (await q("select to_regprocedure('private.campus_allows_user(uuid,uuid,uuid)') is not null v"))[0].v);
  check("M17 procurement_document_links present", (await q("select to_regclass('public.procurement_document_links') is not null v"))[0].v);
  check("M18 comms_system_templates present", (await q("select to_regclass('public.comms_system_templates') is not null v"))[0].v);

  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const T = id(1), PR = id(2), CL = id(3), PA = id(4), PB = id(5), S = id(6), CE = id(7), CW = id(8);
  await c.query(`insert into public.tenants (id,name,slug,board,status) values ($1,'Smoke','smoke','CBSE','active')`, [T]);
  for (const u of [PR, CL, PA, PB]) await c.query(`insert into auth.users (id) values ($1)`, [u]);
  await c.query(`insert into public.tenant_memberships (tenant_id,user_id,role,status) values ($1,$2,'principal','active'),($1,$3,'admin_staff','active'),($1,$4,'parent','active'),($1,$5,'parent','active')`, [T, PR, CL, PA, PB]);
  await c.query(`insert into public.students (id,tenant_id,admission_no,full_name,class_label,section,status) values ($1,$2,'S1','Smoke Student','5','A','active')`, [S, T]);
  const ga = (await q(`insert into public.guardians (tenant_id,user_id,full_name,phone) values ($1,$2,'Linked Parent','+919100000001') returning id`, [T, PA]))[0].id;
  await q(`insert into public.guardians (tenant_id,user_id,full_name,phone) values ($1,$2,'Unlinked Parent','+919100000002') returning id`, [T, PB]);
  await c.query(`insert into public.student_guardians (tenant_id,student_id,guardian_id,relationship,is_primary) values ($1,$2,$3,'mother',true)`, [T, S, ga]);
  await c.query(`insert into public.campuses (id,tenant_id,code,name,status) values ($1,$3,'east','East Campus','active'),($2,$3,'west','West Campus','active')`, [CE, CW, T]);
  const mid = (await q(`select id from public.tenant_memberships where tenant_id=$1 and user_id=$2`, [T, CL]))[0].id;
  await c.query(`insert into public.membership_scopes (tenant_id,membership_id,kind,ref_id) values ($1,$2,'campus',$3)`, [T, mid, CE]);

  const rpc = async (fn, args) => {
    const keys = Object.keys(args); await c.query("begin"); await c.query("set local role service_role");
    try {
      const r = await c.query(`select ${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) r`, keys.map((k) => (args[k] && typeof args[k] === "object" && !Array.isArray(args[k]) ? JSON.stringify(args[k]) : args[k])));
      await c.query("commit"); return r.rows[0].r;
    } catch (e) { await c.query("rollback"); throw e; }
  };
  const mk = (actor, over) => rpc("public.docs_create_v1", { p_tenant_id: T, p_actor_id: actor, p_title: "Doc", p_category: "general", p_subject_kind: "school", p_subject_id: null, p_visibility: "office", p_campus_code: "", p_tags: "{}", p_metadata: {}, p_expires_on: null, p_entity_type: null, p_entity_id: null, p_idempotency_key: null, ...over }).then((r) => r.document.id);
  const get = (actor, doc) => rpc("public.docs_get_v1", { p_tenant_id: T, p_actor_id: actor, p_document_id: doc });

  const guardianDoc = await mk(PR, { p_title: "Report", p_category: "academic", p_subject_kind: "student", p_subject_id: S, p_visibility: "guardian", p_campus_code: "east" });
  const g1 = await get(PA, guardianDoc);
  check("real M4: a verified guardian with the results grant can open it", g1.found === true, JSON.stringify(g1.access ?? g1));
  check("real M4: a parent with no link to the child cannot", (await get(PB, guardianDoc)).found === false);
  await c.query(`update public.student_guardians set verification_status='disputed' where tenant_id=$1 and guardian_id=$2`, [T, ga]);
  check("real M4: a disputed link is refused", (await get(PA, guardianDoc)).found === false);
  await c.query(`update public.student_guardians set verification_status='verified', access_state='suspended' where tenant_id=$1 and guardian_id=$2`, [T, ga]);
  check("real M4: a suspended link is refused", (await get(PA, guardianDoc)).found === false);
  await c.query(`update public.student_guardians set access_state='active' where tenant_id=$1 and guardian_id=$2`, [T, ga]);
  check("real M4: access returns when the link is restored", (await get(PA, guardianDoc)).found === true);
  const grants = await q(`update public.fam_access_grants set allowed=false where tenant_id=$1 and category='results' returning 1`, [T]);
  check("real M4: turning off the results grant hides an academic document", grants.length > 0 && (await get(PA, guardianDoc)).found === false, `grants changed=${grants.length}`);

  const east = await mk(PR, { p_title: "East doc", p_campus_code: "east" }), west = await mk(PR, { p_title: "West doc", p_campus_code: "west" }), none = await mk(PR, { p_title: "No campus" });
  check("real M28: scoped staff sees their own campus", (await get(CL, east)).found === true);
  check("real M28: scoped staff cannot see another campus", (await get(CL, west)).found === false);
  check("real M28: scoped staff cannot see unattributed documents", (await get(CL, none)).found === false);
  check("real M28: the school-wide principal sees every campus", (await get(PR, west)).found === true && (await get(PR, none)).found === true);
  check("real M28: an unknown campus code is refused", await mk(CL, { p_title: "x", p_campus_code: "north" }).then(() => false, () => true));
  const list = await rpc("public.docs_list_v1", { p_tenant_id: T, p_actor_id: CL, p_filters: {} });
  check("real M28: listing is filtered the same way", list.items.map((i) => i.id).includes(east) && !list.items.map((i) => i.id).includes(west));
  check("M17 contract: an opaque legacy reference resolves to 'unsupported', not an error", (await rpc("public.docs_ref_resolve_v1", { p_tenant_id: T, p_actor_id: PR, p_ref: "legacy-document-ref-1" })).reason === "unsupported_reference");
}
await c.end();
const admin2 = mkClient("postgres"); await admin2.connect(); await admin2.query(`drop database ${name} with (force)`); await admin2.end();
