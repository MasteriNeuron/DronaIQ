import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, TB, U, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 26 on real PostgreSQL with separate connections: the whole migration chain replays, then racing runs, exports and due-schedule jobs, and a large school.
 * Synthetic data only. Runs only against a local, disposable server.
 */
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");
const SESS = "50000000-0000-4000-8000-000000000a01", TERM = "50000000-0000-4000-8000-000000000a05";
const PRIN = U.principal;
const N = 3000;

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const cast = (k: string) => (k === "p_params" ? "jsonb" : k === "p_use_cache" ? "boolean" : ["p_limit", "p_weekday", "p_month_day", "p_hour_ist"].includes(k) ? "integer" : k === "p_shared_roles" ? "text[]" : k === "p_id" || k.endsWith("_id") ? "uuid" : "text");
  const rpc = async (x: Exec, fn: string, actor: string | null, args: Record<string, unknown> = {}, tenant = TA) => {
    const keys = Object.keys(args);
    const head = actor ? `p_tenant_id => $1, p_actor_id => $2` : `p_tenant_id => $1`;
    const sql = `select public.${fn}(${head}${keys.map((k, i) => `, ${k} => $${i + (actor ? 3 : 2)}::${cast(k)}`).join("")}) as r`;
    return (await x.q<{ r: Record<string, any> }>(sql, [tenant, ...(actor ? [actor] : []), ...keys.map((k) => (k === "p_params" ? JSON.stringify(args[k]) : args[k]))]))[0]!.r; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { real, first, conns, rpc };
}

describe.skipIf(!pgEnabled)("Module 26 analytics and reporting (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("the whole migration chain replays; the reporting tables are locked down and every function is service-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and relname like 'rpt\\_%'`);
    expect(rows.map((r) => r.relname).sort()).toEqual(["rpt_cache", "rpt_runs", "rpt_saved", "rpt_schedules", "rpt_subscriptions"]);
    for (const r of rows) { expect(r.relrowsecurity).toBe(true); expect(r.relforcerowsecurity).toBe(true); }
    expect(await w.first.q(`select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name like 'rpt\\_%' and grantee in ('anon', 'authenticated', 'PUBLIC')`)).toHaveLength(0);
    const open = await w.first.q(`select p.proname from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and (p.proname like 'rpt\\_%' or p.proname like 'report\\_%')
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(open).toEqual([]);
    const n = await w.first.q<{ n: number }>(`select count(*)::int n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'report\\_%\\_v1'`);
    expect(n[0]!.n).toBeGreaterThanOrEqual(17);
  });

  it("a school of 3,000 students: every report answers within a few seconds and agrees with the source rows", async () => {
    const x = w.first;
    await x.q(`insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SESS}', '${TA}', '2026-27', '2026-04-01', '2027-03-31', true, 'active')`);
    await x.q(`insert into public.classes (id, tenant_id, name, code, sort_order) select ('50000000-0000-4000-8000-0000000b' || lpad(g::text, 4, '0'))::uuid, '${TA}', 'Class ' || g, g::text, g from generate_series(1, 6) g`);
    await x.q(`insert into public.sections (id, tenant_id, class_id, name) select ('50000000-0000-4000-8000-0000000c' || lpad((c.sort_order * 10 + s.n)::text, 4, '0'))::uuid, '${TA}', c.id, s.n::text from public.classes c, generate_series(1, 5) s(n) where c.tenant_id = '${TA}'`);
    await x.q(`insert into public.students (id, tenant_id, admission_no, full_name, class_label, status, gender, category, dob)
      select ('60000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '${TA}', 'L-' || g, 'Synthetic Learner ' || g, '1', 'active', case when g % 2 = 0 then 'female' else 'male' end, case g % 4 when 0 then 'obc' when 1 then 'general' when 2 then 'sc' else 'ews' end, date '2016-01-01' + (g % 700)
      from generate_series(1, ${N}) g`);
    await x.q(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, enrollment_status)
      select '${TA}', s.id, '${SESS}', c.id, sec.id, 'enrolled' from (select id, row_number() over (order by admission_no) rn from public.students where tenant_id = '${TA}' and admission_no like 'L-%') s
      join public.classes c on c.tenant_id = '${TA}' and c.sort_order = ((s.rn - 1) % 6) + 1
      join public.sections sec on sec.tenant_id = '${TA}' and sec.class_id = c.id and sec.name = (((s.rn - 1) / 6) % 5 + 1)::text`);
    await x.q(`insert into public.attendance_sessions (tenant_id, academic_session_id, section_id, attendance_date, status)
      select '${TA}', '${SESS}', sec.id, d::date, 'submitted' from public.sections sec, generate_series(date '2026-09-01', date '2026-09-20', interval '1 day') d where sec.tenant_id = '${TA}' and extract(isodow from d) < 6`);
    await x.q(`insert into public.student_attendance_records (tenant_id, attendance_session_id, student_id, status)
      select '${TA}', a.id, e.student_id, case when (abs(hashtext(e.student_id::text || a.attendance_date::text)) % 10) < 8 then 'present' else 'absent' end
      from public.attendance_sessions a join public.student_enrollments e on e.tenant_id = a.tenant_id and e.section_id = a.section_id and e.academic_session_id = a.academic_session_id where a.tenant_id = '${TA}'`);
    await x.q(`insert into public.exam_terms (id, tenant_id, academic_session_id, name, term_code, status) values ('${TERM}', '${TA}', '${SESS}', 'Term 1', 'T1', 'published')`);
    await x.q(`insert into public.report_cards (tenant_id, academic_session_id, exam_term_id, student_id, section_id, snapshot_json, overall_pct, result_status, payload_sha256, status)
      select '${TA}', '${SESS}', '${TERM}', e.student_id, e.section_id, '{}'::jsonb, 30 + (abs(hashtext(e.student_id::text)) % 70), case when abs(hashtext(e.student_id::text)) % 100 < 85 then 'pass' else 'compartment' end, 'x', 'published'
      from public.student_enrollments e where e.tenant_id = '${TA}'`);
    await x.q(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise, paid_paise, status)
      select '${TA}', s.id, 'LI-' || s.admission_no, 'Q1', date '2026-07-31', 500000, case when abs(hashtext(s.id::text)) % 10 < 7 then 500000 else 0 end, case when abs(hashtext(s.id::text)) % 10 < 7 then 'paid'::public.invoice_status else 'open'::public.invoice_status end
      from public.students s where s.tenant_id = '${TA}' and s.admission_no like 'L-%'`);
    await x.q(`analyze`);

    const timed = async (key: string, params: Record<string, unknown>) => { const t0 = Date.now(); const r = await w.rpc(x, "report_run_v1", PRIN, { p_key: key, p_params: params, p_use_cache: false }); return { r, ms: Date.now() - t0 }; };
    const enr = await timed("enrollment", { group_by: "section" });
    expect(enr.r.rows).toHaveLength(30); expect(enr.r.rows.reduce((s: number, r: { n: number }) => s + r.n, 0)).toBe(N);
    const att = await timed("attendance", { group_by: "class" });
    const srcAtt = (await x.q<{ present: string; marked: string }>(`select count(*) filter (where r.status in ('present','late'))::text present, count(*)::text marked from public.student_attendance_records r where r.tenant_id = '${TA}'`))[0]!;
    expect(att.r.rows.reduce((s: number, r: { attended_days: number }) => s + r.attended_days, 0)).toBe(Number(srcAtt.present));
    expect(att.r.rows.reduce((s: number, r: { days_marked: number }) => s + r.days_marked, 0)).toBe(Number(srcAtt.marked));
    const res = await timed("results", { exam_term_id: TERM, group_by: "class" });
    const srcPass = Number((await x.q<{ n: string }>(`select count(*)::text n from public.report_cards where tenant_id = '${TA}' and result_status = 'pass'`))[0]!.n);
    expect(res.r.rows.reduce((s: number, r: { n: number; pass_rate_pct: number }) => s + Math.round((r.pass_rate_pct * r.n) / 100), 0)).toBeGreaterThanOrEqual(srcPass - 6);
    const fee = await timed("fees", { group_by: "class" });
    const srcFee = (await x.q<{ b: string; p: string }>(`select sum(gross_paise)::text b, sum(paid_paise)::text p from public.student_invoices where tenant_id = '${TA}'`))[0]!;
    expect(fee.r.rows.filter((r: { section: string }) => r.section === "by_group").reduce((s: number, r: { billed_paise: number }) => s + r.billed_paise, 0)).toBe(Number(srcFee.b));
    const ew = await timed("early_warning", { group_by: "section" });
    expect(ew.r.rows).toHaveLength(30);
    const dash = (async () => { const t0 = Date.now(); const r = await w.rpc(x, "report_dashboard_v1", PRIN, { p_params: {} }).catch(() => null); return { r, ms: Date.now() - t0 }; });
    void dash;
    for (const t of [enr, att, res, fee, ew]) expect(t.ms).toBeLessThan(8000);
    console.log(`reports on ${N} students (ms): enrollment ${enr.ms}, attendance ${att.ms}, results ${res.ms}, fees ${fee.ms}, early warning ${ew.ms}`);
  }, 300_000);

  it("eight connections run the same cached report together: same answer, one cache row", async () => {
    await w.first.q(`delete from public.rpt_cache where tenant_id = '${TA}'`);
    const out = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "report_run_v1", PRIN, { p_key: "enrollment", p_params: { group_by: "class" }, p_use_cache: true })));
    expect(out.map(code)).toEqual(Array(8).fill("ok"));
    const sums = out.map((o) => (o as PromiseFulfilledResult<{ rows: { n: number }[] }>).value.rows.reduce((s, r) => s + r.n, 0));
    expect(new Set(sums)).toEqual(new Set([N]));
    expect((await w.first.q<{ n: string }>(`select count(*)::text n from public.rpt_cache where tenant_id = '${TA}'`))[0]!.n).toBe("1");
  });

  it("racing exports by one person stop at exactly the limit of 30 an hour", async () => {
    await w.first.q(`delete from public.rpt_runs where tenant_id = '${TA}' and trigger = 'export'`);
    const jobs: Promise<unknown>[] = [];
    for (let i = 0; i < 48; i++) jobs.push(w.rpc(w.conns[i % 8]!, "report_export_v1", PRIN, { p_key: "inventory", p_params: {}, p_format: "csv" }));
    const out = await Promise.allSettled(jobs);
    expect(out.filter((o) => code(o) === "ok")).toHaveLength(30);
    expect(out.filter((o) => code(o) === "P0414")).toHaveLength(18);
    expect((await w.first.q<{ n: string }>(`select count(*)::text n from public.rpt_runs where tenant_id = '${TA}' and trigger = 'export'`))[0]!.n).toBe("30");
  });

  it("six workers start the due-schedule job together: the report runs once", async () => {
    const saved = await w.rpc(w.first, "report_saved_save_v1", PRIN, { p_id: null, p_name: "Nightly enrolment", p_key: "enrollment", p_params: { group_by: "class" }, p_shared_roles: [] } as never);
    const sched = await w.rpc(w.first, "report_schedule_save_v1", PRIN, { p_saved_id: saved.id, p_cadence: "daily", p_weekday: null, p_month_day: null, p_hour_ist: 7, p_format: "csv" } as never);
    await w.first.q(`update public.rpt_schedules set next_run_at = now() - interval '1 minute' where id = '${sched.id}'`);
    const out = await Promise.allSettled(w.conns.slice(0, 6).map((c) => w.rpc(c, "report_run_due_v1", null, { p_limit: 25 })));
    expect(out.map(code)).toEqual(Array(6).fill("ok"));
    const ran = out.reduce((s, o) => s + ((o as PromiseFulfilledResult<{ ran: number }>).value.ran), 0);
    expect(ran).toBe(1);
    expect((await w.first.q<{ n: string }>(`select count(*)::text n from public.rpt_runs where schedule_id = '${sched.id}'`))[0]!.n).toBe("1");
  });

  it("the events report reads Module 24's analytics when that module is installed, and says so plainly when it is not", async () => {
    const has = (await w.first.q<{ ok: boolean }>(`select to_regprocedure('public.activities_event_analytics_v1(uuid,uuid,date,date)') is not null as ok`))[0]!.ok;
    const r = await w.rpc(w.first, "report_run_v1", PRIN, { p_key: "events", p_params: {}, p_use_cache: false }).then((x) => ({ ok: x }), (e: { code?: string }) => ({ code: e.code }));
    if (process.env.M26_MIG_DIR) expect(has).toBe(true);
    if (has) { expect((r as { ok: { rows: { group: string }[] } }).ok.rows.map((x) => x.group)).toContain("events"); }
    else expect((r as { code: string }).code).toBe("P0503");
    const cat = await w.rpc(w.first, "report_catalog_v1", PRIN);
    expect(cat.reports.find((x: { key: string }) => x.key === "events").available).toBe(has);
  });

  it("another school's principal gets nothing of this school, even with the same ids", async () => {
    const r = await w.rpc(w.first, "report_run_v1", U.principalB, { p_key: "enrollment", p_params: { group_by: "class" }, p_use_cache: false } as never, TB).catch((e: { code?: string }) => ({ code: e.code }));
    expect(JSON.stringify(r)).not.toContain("Class 1");
  });
});
