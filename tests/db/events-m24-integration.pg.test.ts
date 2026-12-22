import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";

/**
 * Module 24 against the neighbouring modules, on real PostgreSQL: the migration folder named by M24_MIG_DIR holds the M28 campus, M21 reception, M22 medical and M23
 * facilities migrations as well as this module's (copied, read-only, from their branches). Without it, this file does not run and the report says so.
 * Synthetic data only. Runs only against a local, disposable server.
 */
const integrated = pgEnabled && !!process.env.M24_MIG_DIR;
const T = "00000000-0000-4000-8000-000000000324";
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const U = { wide: id("1", 1), north: id("1", 2), main: id("1", 3), teacherN: id("1", 4), parent: id("1", 5), med: id("1", 6), host: id("1", 7) };
const CAMPUS = { main: id("6", 1), north: id("6", 2) };
const STU = { main: id("2", 1), north: id("2", 2) };
const SESSION = id("4", 1), STAFF_HOST = id("5", 1), GUARDIAN = id("3", 1);
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");
const day = (d: number) => new Date(Date.now() + 5.5 * 3600_000 + d * 86400_000).toISOString().slice(0, 10);

describe.skipIf(!integrated)("Module 24 with M28 campuses, M23 rooms, M22 medical and M21 reception (real PostgreSQL)", () => {
  let real: Awaited<ReturnType<typeof createRealDb>>;
  let c: Awaited<ReturnType<Awaited<ReturnType<typeof createRealDb>>["conn"]>>;
  afterAll(async () => { await real?.drop(); });
  let n = 0;
  const rpc = async <X = Record<string, any>>(sql: string, args: unknown[]): Promise<X> => (await c.query(`select ${sql} as r`, args)).rows[0]!.r as X; // eslint-disable-line @typescript-eslint/no-explicit-any
  const fail = async (sql: string, args: unknown[]) => code(await Promise.allSettled([rpc(sql, args)]).then((x) => x[0]!));
  const create = (actor: string, o: Record<string, unknown> = {}) => rpc<{ id: string }>(`public.activities_event_create_v1($1,$2,$3::jsonb)`, [T, actor, JSON.stringify({
    academic_session_id: SESSION, title: `Integrated ${++n}`, event_type: "workshop", category: "academic", calendar_type: "academic", starts_on: day(20), ends_on: day(20),
    starts_at: "10:00:00", ends_at: "12:00:00", max_participants: 10, waitlist_enabled: false, requires_guardian_consent: false, fee_amount_paise: 0, eligibility_json: {}, ...o })]);
  const live = async (actor: string, o: Record<string, unknown> = {}) => {
    const e = await create(actor, o);
    await rpc(`public.activities_event_decide_v1($1,$2,$3,'approved',null)`, [T, U.wide, e.id]);
    await rpc(`public.activities_event_status_v1($1,$2,$3,'registration_open')`, [T, U.wide, e.id]);
    return e.id;
  };

  it("replays every migration of all five modules together, and the guarded adapters find their neighbours", async () => {
    real = await createRealDb(); c = await real.conn();
    const have = (await c.query<{ r: string | null }>(`select to_regclass('public.fac_locations')::text as r`)).rows[0]!.r;
    expect(have).toBe("fac_locations");
    const procs = (await c.query<{ n: number }>(`select count(*)::int as n from pg_proc where proname in ('campus_allows_user','reception_visit_create_v1','facility_request_submit_v1','med_notify_staff')`)).rows[0]!.n;
    expect(procs).toBe(4);
    await c.query(`
      insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
      insert into public.tenants (id, slug, board, name, status) values ('${T}', 'ev-int', 'CBSE', 'Synthetic Integrated School', 'active');
      insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${T}','${U.wide}','principal','active'),('${T}','${U.north}','principal','active'),('${T}','${U.main}','principal','active'),
        ('${T}','${U.teacherN}','teacher','active'),('${T}','${U.parent}','parent','active'),('${T}','${U.med}','admin_staff','active'),('${T}','${U.host}','admin_staff','active');
      insert into public.campuses (id, tenant_id, code, name, status, is_primary) values ('${CAMPUS.main}','${T}','main','Main','active',true),('${CAMPUS.north}','${T}','north','North','active',false);
      insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label)
        select '${T}', m.id, 'campus', case m.user_id when '${U.wide}' then null when '${U.main}' then '${CAMPUS.main}'::uuid else '${CAMPUS.north}'::uuid end, case m.user_id when '${U.wide}' then '*' else null end
          from public.tenant_memberships m where m.tenant_id = '${T}' and m.user_id in ('${U.wide}','${U.north}','${U.main}','${U.teacherN}','${U.med}','${U.host}');
      insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SESSION}','${T}','2026-27','2026-04-01','2027-12-31',true,'active');
      insert into public.students (id, tenant_id, admission_no, full_name, class_label) values ('${STU.main}','${T}','I-1','Synthetic Main','Grade 6'),('${STU.north}','${T}','I-2','Synthetic North','Grade 6');
      insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) values ('${T}','${STU.main}','${CAMPUS.main}','2026-04-01'),('${T}','${STU.north}','${CAMPUS.north}','2026-04-01');
      insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('${GUARDIAN}','${T}','${U.parent}','Guardian','+919876500101');
      insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, receives_alerts) values ('${T}','${STU.main}','${GUARDIAN}','legal_guardian',true);
      insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values ('${STAFF_HOST}','${T}','${U.host}','H-1','Host Staff');
      insert into public.med_designations (tenant_id, user_id, role, campus_id, granted_by) values ('${T}','${U.med}','medical','${CAMPUS.north}','${U.wide}');
      insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${T}','fee_recovery',true);
    `);
  });

  it("keeps events inside their campus: create, read, change, list and analytics", async () => {
    const north = await create(U.north, { campus_id: CAMPUS.north, title: "North only" });
    expect(await fail(`public.activities_event_create_v1($1,$2,$3::jsonb)`, [T, U.north, JSON.stringify({ academic_session_id: SESSION, title: "Wrong campus", event_type: "workshop", starts_on: day(20), ends_on: day(20), campus_id: CAMPUS.main })])).toBe("P0404");
    expect(await fail(`public.activities_event_create_v1($1,$2,$3::jsonb)`, [T, U.north, JSON.stringify({ academic_session_id: SESSION, title: "No campus", event_type: "workshop", starts_on: day(20), ends_on: day(20) })])).toBe("22023");
    const school = await create(U.wide, { title: "School-wide" });
    const main = await create(U.main, { campus_id: CAMPUS.main, title: "Main only" });
    expect(await fail(`public.activities_event_get_v1($1,$2,$3)`, [T, U.main, north.id])).toBe("P0404");
    expect(await fail(`public.activities_event_update_v1($1,$2,$3,'{"description":"x"}'::jsonb)`, [T, U.main, north.id])).toBe("P0404");
    // a campus principal can see, but not change, a school-wide event
    expect((await rpc(`public.activities_event_get_v1($1,$2,$3)`, [T, U.main, school.id])).access).toBe("staff");
    expect(await fail(`public.activities_event_update_v1($1,$2,$3,'{"description":"x"}'::jsonb)`, [T, U.main, school.id])).toBe("42501");
    const titles = async (u: string) => (await rpc<{ title: string }[]>(`public.activities_event_list_v1($1,$2,'{}'::jsonb)`, [T, u])).map((e) => e.title);
    const mainList = await titles(U.main);
    expect(mainList).toContain("Main only"); expect(mainList).toContain("School-wide"); expect(mainList).not.toContain("North only");
    expect(await titles(U.wide)).toEqual(expect.arrayContaining(["Main only", "North only", "School-wide"]));
    expect(await fail(`public.activities_event_audit_list_v1($1,$2,$3::jsonb)`, [T, U.main, JSON.stringify({ event_id: north.id })])).toBe("ok");
    const audit = await rpc<{ items: unknown[] }>(`public.activities_event_audit_list_v1($1,$2,$3::jsonb)`, [T, U.main, JSON.stringify({ event_id: north.id })]);
    expect(audit.items).toHaveLength(0);
    // analytics counts only approved events the viewer covers
    await rpc(`public.activities_event_decide_v1($1,$2,$3,'approved',null)`, [T, U.wide, north.id]);
    await rpc(`public.activities_event_decide_v1($1,$2,$3,'approved',null)`, [T, U.wide, main.id]);
    const a = await rpc<{ total_events: number }>(`public.activities_event_analytics_v1($1,$2,null,null)`, [T, U.main]);
    const w = await rpc<{ total_events: number }>(`public.activities_event_analytics_v1($1,$2,null,null)`, [T, U.wide]);
    expect(w.total_events - a.total_events).toBeGreaterThanOrEqual(1);
  });

  it("shows families the events of their child's campus only, and refuses a child registering at another campus", async () => {
    const northEv = await live(U.north, { campus_id: CAMPUS.north, title: "Family north" });
    const mainEv = await live(U.main, { campus_id: CAMPUS.main, title: "Family main" });
    const titles = (await rpc<{ title: string }[]>(`public.activities_event_list_v1($1,$2,'{}'::jsonb)`, [T, U.parent])).map((e) => e.title);
    expect(titles).toContain("Family main"); expect(titles).not.toContain("Family north");
    expect(await fail(`public.activities_event_get_v1($1,$2,$3)`, [T, U.parent, northEv])).toBe("P0404");
    expect(await fail(`public.activities_event_register_v1($1,$2,$3,$4,null,$5,null,null,null,null)`, [T, U.wide, northEv, STU.main, "int-key-000001"])).toBe("P0415");
    expect((await rpc<{ participation: { status: string } }>(`public.activities_event_register_v1($1,$2,$3,$4,null,$5,null,null,null,null)`, [T, U.wide, mainEv, STU.main, "int-key-000002"])).participation.status).toBe("registered");
  });

  it("books a room once per time slot, and refuses a closed, unsafe, out-of-service or other-campus room", async () => {
    const room = (await c.query<{ id: string }>(`insert into public.fac_locations (tenant_id, campus_id, kind, code, name, created_by) values ($1,$2,'room','HALL1','Hall 1',$3) returning id`, [T, CAMPUS.north, U.wide])).rows[0]!.id;
    const other = (await c.query<{ id: string }>(`insert into public.fac_locations (tenant_id, campus_id, kind, code, name, created_by) values ($1,$2,'room','HALL2','Hall 2',$3) returning id`, [T, CAMPUS.main, U.wide])).rows[0]!.id;
    const a = await live(U.north, { campus_id: CAMPUS.north, title: "Room A" });
    const b = await live(U.north, { campus_id: CAMPUS.north, title: "Room B" });
    const save = (ev: string, loc: string) => rpc<{ id: string }>(`public.activities_event_resource_save_v1($1,$2,$3,$4::jsonb)`, [T, U.north, ev, JSON.stringify({ kind: "room", label: "Hall", facility_location_id: loc })]);
    expect(await fail(`public.activities_event_resource_save_v1($1,$2,$3,$4::jsonb)`, [T, U.north, a, JSON.stringify({ kind: "room", label: "Hall", facility_location_id: other })])).toBe("P0404");
    const ra = await save(a, room), rb = await save(b, room);
    const confirm = (rid: string) => rpc<{ status: string }>(`public.activities_event_resource_decide_v1($1,$2,$3,'confirm')`, [T, U.north, rid]);
    expect((await confirm(ra.id)).status).toBe("confirmed");
    expect(await fail(`public.activities_event_resource_decide_v1($1,$2,$3,'confirm')`, [T, U.north, rb.id])).toBe("P0409");
    // two bookings of the same room racing from separate connections: exactly one is confirmed
    const c2 = await real.conn(), c3 = await real.conn();
    const x = await live(U.north, { campus_id: CAMPUS.north, title: "Race X", starts_on: day(30), ends_on: day(30) });
    const y = await live(U.north, { campus_id: CAMPUS.north, title: "Race Y", starts_on: day(30), ends_on: day(30) });
    const rx = await save(x, room), ry = await save(y, room);
    const race = await Promise.allSettled([c2, c3].map((k, i) => k.query(`select public.activities_event_resource_decide_v1($1,$2,$3,'confirm') as r`, [T, U.north, i ? ry.id : rx.id])));
    expect(race.map(code).sort()).toEqual(["P0409", "ok"]);
    // an event on another day may use it; an unsafe room may not
    const later = await live(U.north, { campus_id: CAMPUS.north, title: "Later", starts_on: day(40), ends_on: day(40) });
    const rl = await save(later, room);
    await c.query(`update public.fac_locations set condition = 'unsafe' where id = $1`, [room]);
    expect(await fail(`public.activities_event_resource_decide_v1($1,$2,$3,'confirm')`, [T, U.north, rl.id])).toBe("P0409");
    await c.query(`update public.fac_locations set condition = 'good' where id = $1`, [room]);
    await c.query(`insert into public.fac_downtime (tenant_id, campus_id, location_id, reason, started_at, ended_at, opened_by) values ($1,$2,$3,'Repainting',$4,$5,$6)`,
      [T, CAMPUS.north, room, `${day(40)}T00:00:00+05:30`, `${day(41)}T00:00:00+05:30`, U.wide]);
    expect(await fail(`public.activities_event_resource_decide_v1($1,$2,$3,'confirm')`, [T, U.north, rl.id])).toBe("P0409");
    // changing the date of a confirmed booking sends it back for review
    await rpc(`public.activities_event_update_v1($1,$2,$3,$4::jsonb)`, [T, U.north, a, JSON.stringify({ starts_on: day(21), ends_on: day(21) })]);
    expect((await rpc<{ items: { status: string }[] }>(`public.activities_event_resource_list_v1($1,$2,$3)`, [T, U.north, a])).items[0]!.status).toBe("needs_review");
  });

  it("attaches a library item, and hands facilities, medical and reception requests to those modules", async () => {
    const book = (await c.query<{ id: string }>(`insert into public.library_books (tenant_id, title, author, category) values ($1,'Synthetic Atlas','Author','reference') returning id`, [T])).rows[0]!.id;
    const ev = await live(U.north, { campus_id: CAMPUS.north, title: "Support", coordinator_staff_id: STAFF_HOST });
    expect((await rpc<{ kind: string }>(`public.activities_event_resource_save_v1($1,$2,$3,$4::jsonb)`, [T, U.north, ev, JSON.stringify({ kind: "library", label: "Atlas", library_book_id: book })])).kind).toBe("library");
    const room = (await c.query<{ id: string }>(`select id from public.fac_locations where tenant_id = $1 and code = 'HALL1'`, [T])).rows[0]!.id;
    const fac = await rpc<{ status: string; delivered_ref: string | null }>(`public.activities_event_support_v1($1,$2,$3,$4::jsonb)`, [T, U.north, ev, JSON.stringify({ kind: "facilities", idempotency_key: "int-fac-0001", location_id: room, category: "it_av", note: "Set up the stage" })]);
    expect(fac.status).toBe("delivered"); expect(fac.delivered_ref).toMatch(/^MR/);
    expect((await c.query(`select 1 from public.fac_requests where tenant_id = $1 and request_no = $2`, [T, fac.delivered_ref])).rows).toHaveLength(1);
    const med = await rpc<{ status: string }>(`public.activities_event_support_v1($1,$2,$3,$4::jsonb)`, [T, U.north, ev, JSON.stringify({ kind: "medical", idempotency_key: "int-med-0001", note: "First aid for 200 students" })]);
    expect(med.status).toBe("delivered");
    expect((await rpc<{ status: string }>(`public.activities_event_support_v1($1,$2,$3,$4::jsonb)`, [T, U.north, ev, JSON.stringify({ kind: "medical", idempotency_key: "int-med-0001", note: "First aid for 200 students" })])).status).toBe("delivered");
    const guest = await rpc<{ reception_status: string; reception_visit_id: string | null; reception_detail: string | null }>(`public.activities_event_guest_v1($1,$2,$3,$4::jsonb)`,
      [T, U.north, ev, JSON.stringify({ full_name: "Chief Guest", phone: "+919800000777", idempotency_key: "int-guest-0001" })]);
    expect(guest.reception_detail).toBeNull();
    expect(guest.reception_status).toBe("created");
    expect((await c.query(`select 1 from public.gate_visitors where tenant_id = $1 and id = $2`, [T, guest.reception_visit_id])).rows).toHaveLength(1);
    // an event with nobody to host the guest is recorded honestly, not claimed as delivered
    const noHost = await live(U.north, { campus_id: CAMPUS.north, title: "No host" });
    const g2 = await rpc<{ reception_status: string; reception_detail: string }>(`public.activities_event_guest_v1($1,$2,$3,$4::jsonb)`, [T, U.north, noHost, JSON.stringify({ full_name: "Other Guest", phone: "+919800000778", idempotency_key: "int-guest-0002" })]);
    expect(g2.reception_status).toBe("not_delivered"); expect(g2.reception_detail).toMatch(/reception/);
  });
});
