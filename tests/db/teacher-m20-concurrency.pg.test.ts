import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { S, STAFF_T, TA, U, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 20 on real PostgreSQL with separate connections: racing writers on the same lesson plan, and every migration of this branch
 * applied in order (which is also the migration replay check). Synthetic data only.
 */
const SES = "50000000-0000-4000-8000-000000000a01", CLS = "50000000-0000-4000-8000-000000000a02", SEC = "50000000-0000-4000-8000-000000000a03", SUB = "50000000-0000-4000-8000-000000000a04";
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");
const day = (d: number) => new Date(Date.now() + 330 * 60_000 + d * 86_400_000).toISOString().slice(0, 10);

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  await first.q(`insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SES}', '${TA}', '2026-27', '2026-04-01', '2027-03-31', true, 'active')`);
  await first.q(`insert into public.classes (id, tenant_id, name, code) values ('${CLS}', '${TA}', 'Class 5', 'C5')`);
  await first.q(`insert into public.sections (id, tenant_id, class_id, name) values ('${SEC}', '${TA}', '${CLS}', 'A')`);
  await first.q(`insert into public.subjects (id, tenant_id, name, code) values ('${SUB}', '${TA}', 'Mathematics', 'MATH')`);
  await first.q(`insert into public.teacher_assignments (tenant_id, academic_session_id, staff_id, section_id, subject_id) values ('${TA}', '${SES}', '${STAFF_T}', '${SEC}', '${SUB}')`);
  await first.q(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id) values ('${TA}', '${S.s1}', '${SES}', '${CLS}', '${SEC}')`);
  const conns = [await mk(), await mk(), await mk(), await mk(), await mk(), await mk()];
  const rpc = async (x: Exec, fn: string, actor: string, args: Record<string, unknown>) => {
    const keys = Object.keys(args);
    const sql = `select public.${fn}(p_tenant_id => $1, p_actor_id => $2${keys.map((k, i) => `, ${k} => $${i + 3}`).join("")}) as r`;
    return (await x.q<{ r: Record<string, unknown> }>(sql, [TA, actor, ...keys.map((k) => args[k])]))[0]!.r;
  };
  return { real, first, conns, rpc };
}
const draft = (over: Record<string, unknown> = {}) => ({ p_id: null, p_section_id: SEC, p_subject_id: SUB, p_plan_date: day(1), p_period_no: 1, p_title: "Fractions", p_objectives: "Add fractions", p_activities: null, p_resources: null, p_homework_note: null, p_expected_version: null, ...over });

describe.skipIf(!pgEnabled)("Module 20 lesson plans (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("six saves racing on one version: exactly one wins, the rest see a conflict, and the version moves once", async () => {
    w = await world();
    const p = await w.rpc(w.first, "teacher_lesson_plan_save_v1", U.teacher, draft());
    const rs = await Promise.allSettled(w.conns.map((c, i) => w.rpc(c, "teacher_lesson_plan_save_v1", U.teacher, draft({ p_id: p.id, p_title: `Edit ${i}`, p_expected_version: 1 }))));
    expect(rs.filter((r) => code(r) === "ok")).toHaveLength(1);
    expect(rs.filter((r) => code(r) === "P0409")).toHaveLength(5);
    const row = (await w.first.q<{ version: number }>(`select version from public.lesson_plans where id = $1`, [p.id]))[0]!;
    expect(row.version).toBe(2);
  });

  it("approve racing return on one submitted plan: one decision stands, the other is refused, never both applied", async () => {
    const p = await w.rpc(w.first, "teacher_lesson_plan_save_v1", U.teacher, draft({ p_title: "Decimals" }));
    await w.rpc(w.first, "teacher_lesson_plan_submit_v1", U.teacher, { p_id: p.id });
    const [a, b] = await Promise.allSettled([
      w.rpc(w.conns[0]!, "lesson_plan_decide_v1", U.principal, { p_id: p.id, p_decision: "approved", p_note: null }),
      w.rpc(w.conns[1]!, "lesson_plan_decide_v1", U.principal2, { p_id: p.id, p_decision: "returned", p_note: "Needs an exit ticket" }),
    ]);
    expect([code(a!), code(b!)].sort()).toEqual(["P0409", "ok"]);
    const final = (await w.first.q<{ status: string }>(`select status from public.lesson_plans where id = $1`, [p.id]))[0]!;
    expect(["approved", "returned"]).toContain(final.status);
    expect(await w.first.q(`select 1 from public.dpdp_audit_logs where tenant_id = $1 and resource_id = $2 and action like 'lesson_plan.%'`, [TA, p.id])).toHaveLength(1);
  });

  it("submit racing edit: the plan ends submitted, and an edit is either applied before it or refused as locked", async () => {
    const p = await w.rpc(w.first, "teacher_lesson_plan_save_v1", U.teacher, draft({ p_title: "Geometry" }));
    const rs = await Promise.allSettled([
      w.rpc(w.conns[0]!, "teacher_lesson_plan_submit_v1", U.teacher, { p_id: p.id }),
      w.rpc(w.conns[1]!, "teacher_lesson_plan_save_v1", U.teacher, draft({ p_id: p.id, p_title: "Geometry v2" })),
    ]);
    expect(rs.map(code).filter((c) => c !== "ok" && c !== "P0409")).toEqual([]);
    const row = (await w.first.q<{ status: string; title: string }>(`select status, title from public.lesson_plans where id = $1`, [p.id]))[0]!;
    expect(row.status).toBe("submitted");
    if (code(rs[1]!) === "P0409") expect(row.title).toBe("Geometry");
  });

  it("the teacher functions refuse a non-teacher and serve the teacher, on real PostgreSQL", async () => {
    for (const who of [U.principal, U.parent1, U.student1]) {
      const r = await Promise.allSettled([w.rpc(w.first, "teacher_classes_v1", who, {})]);
      expect(code(r[0]!)).toBe("42501");
    }
    const r = await Promise.allSettled([w.rpc(w.first, "teacher_roster_v1", U.teacher, { p_section_id: SEC, p_on: null })]);
    expect(code(r[0]!)).toBe("ok");
  });
});
