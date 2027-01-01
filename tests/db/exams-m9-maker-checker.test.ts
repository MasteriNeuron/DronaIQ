import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { can, canAs } from "@/lib/auth/rbac";
import "@/lib/auth/roleCatalog"; // registers the designation narrowing that canAs relies on
import { createExamLedgerService, type LedgerDb } from "@/lib/modules/exams/ledger";
import { fakeDb } from "../helpers/fake-db";
import { setHttpDb, adminClientMock } from "./http-harness";
import { createExamsService } from "@/lib/modules/exams/service";
import { TA, U, seedOrg, registerAndPublish, markRow, submitMarks, type Exec, type Fx } from "./m9fixture";

/**
 * Marks maker-checker. Whoever enters, changes or corrects a mark can never verify or reject it; only the principal or the exam controller decide;
 * a rejection needs a reason and sends the mark back to correction; every step is recorded. Exercised at the SQL layer, against a direct write
 * that skips the workflow, and through the service that the HTTP routes call. Synthetic data only.
 */
let db: PGlite;
let f: Fx;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const rpc = (): Rpc => pgliteRpc(db);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(rpc(), fn, args);
const x: Exec = { q, R };
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } return "ok"; };

const MAT = () => f.sched.mat;
const markId = async (student: string, sched = MAT()) => (await one<{ id: string }>(`select id from public.exam_marks where exam_schedule_id=$1 and student_id=$2`, [sched, student])).id;
const statusOf = async (id: string) => one<{ verification_status: string; rejection_reason: string | null; rejected_by_user_id: string | null; verified_by_user_id: string | null }>(
  `select verification_status, rejection_reason, rejected_by_user_id, verified_by_user_id from public.exam_marks where id=$1`, [id]);
const decide = (actor: string, ids: string[], decision: "verify" | "reject" = "verify", reason: string | null = null, sched = MAT()) =>
  R<{ count: number }>("verify_exam_marks", { p_tenant_id: TA, p_schedule_id: sched, p_actor_user_id: actor, p_decision: decision, p_reason: reason, p_mark_ids: ids });
const enter = async (actor: string, student: string, theory: number, key: string, extra: Record<string, unknown> = {}, sched = MAT()) =>
  submitMarks(x, f, sched, key, [markRow(student, f.sec, theory, 5, extra)], actor);

beforeAll(async () => {
  db = await createDb();
  f = await seedOrg(x);
  expect((await registerAndPublish(x, f, 6)).status).toBe("published");
}, 240_000);

describe("database: the person who made or changed a mark cannot check it", () => {
  it("blocks the entrant, allows a different person, and records both steps", async () => {
    const s = f.stu[0]!;
    expect((await enter(U.t1, s, 20, "mc-entry-0001")).status).toBe("applied");
    const id = await markId(s);
    expect(await fc(decide(U.t1, [id]))).toBe("42501");
    expect((await statusOf(id)).verification_status).toBe("entered");
    expect(await fc(decide(U.principal, [id]))).toBe("ok");
    expect((await statusOf(id)).verified_by_user_id).toBe(U.principal);
    const trail = await q<{ change_kind: string; changed_by_user_id: string }>(`select change_kind, changed_by_user_id from public.exam_marks_history where exam_mark_id=$1 order by version`, [id]);
    expect(trail.map((t) => [t.change_kind, t.changed_by_user_id])).toEqual([["entry", U.t1], ["verification", U.principal]]);
    expect((await q(`select 1 from public.dpdp_audit_logs where action='exams.marks.verify' and actor_user_id=$1`, [U.principal])).length).toBeGreaterThan(0);
  });

  it("cannot be laundered: A enters, B changes the score, then neither A nor B can verify", async () => {
    const s = f.stu[1]!;
    await enter(U.t1, s, 12, "mc-launder-01");
    await enter(U.t2, s, 13, "mc-launder-02");
    const id = await markId(s);
    expect(await fc(decide(U.t1, [id]))).toBe("42501");
    expect(await fc(decide(U.t2, [id]))).toBe("42501");
    expect((await statusOf(id)).verification_status).toBe("entered");
    expect(await fc(decide(U.principal, [id]))).toBe("ok");
  });

  it("a principal who entered a mark cannot verify it, and a mixed batch fails as a whole", async () => {
    const own = f.stu[2]!, other = f.stu[3]!;
    await enter(U.principal, own, 30, "mc-own-p-0001");
    await enter(U.t1, other, 31, "mc-own-p-0002");
    const [idOwn, idOther] = [await markId(own), await markId(other)];
    expect(await fc(decide(U.principal, [idOwn, idOther]))).toBe("42501");
    expect((await statusOf(idOther)).verification_status).toBe("entered"); // nothing was decided
    expect(await fc(decide(U.principal, [idOther]))).toBe("ok");
    expect((await statusOf(idOwn)).verification_status).toBe("entered");
    expect(await fc(decide(U.principal2, [idOwn]))).toBe("ok"); // a second principal-level user can
  });

  it("a mark whose author is not recorded fails closed", async () => {
    const s = f.stu[4]!;
    await db.query(`insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id, theory_marks, internal_marks, attendance_flag) values ($1,$2,$3,$4,10,5,'present')`, [TA, MAT(), f.sec, s]);
    await db.query(`update public.exam_marks set entered_by_user_id = null where exam_schedule_id=$1 and student_id=$2`, [MAT(), s]);
    const id = await markId(s);
    expect(await fc(decide(U.principal, [id]))).toBe("42501");
    expect((await statusOf(id)).verification_status).toBe("entered");
  });
});

describe("database: rejection goes back to correction with a reason", () => {
  it("needs a reason, stores who and why, blocks verifying until corrected with a note, then a different person verifies", async () => {
    const s = f.stu[5]!;
    await enter(U.t1, s, 8, "mc-reject-001");
    const id = await markId(s);
    expect(await fc(decide(U.principal, [id], "reject", null))).toBe("22023");
    expect(await fc(decide(U.principal, [id], "reject", "abc"))).toBe("22023");
    expect(await fc(decide(U.t1, [id], "reject", "rejecting my own marks"))).toBe("42501"); // the entrant cannot reject their own mark either
    expect((await statusOf(id)).verification_status).toBe("entered");
    expect(await fc(decide(U.principal, [id], "reject", "Theory total does not match the script"))).toBe("ok");
    const rejected = await statusOf(id);
    expect(rejected).toMatchObject({ verification_status: "rejected", rejection_reason: "Theory total does not match the script", rejected_by_user_id: U.principal });
    // a rejected mark is not in the checker's queue: a second decision decides nothing until it has been corrected
    expect(((await decide(U.principal2, [id])) as { count: number }).count).toBe(0);
    expect((await statusOf(id)).verification_status).toBe("rejected");
    // re-entering without a reason is refused, with a reason it returns to the checker's queue
    const bare = await enter(U.t1, s, 9, "mc-reject-002", { correction_note: undefined });
    expect(bare.status).toBe("rejected");
    expect(bare.errors?.map((e) => e.code)).toEqual(["correction_note_required"]);
    expect((await enter(U.t1, s, 9, "mc-reject-003", { correction_note: "Totalling error fixed against the script" })).status).toBe("applied");
    const fixed = await statusOf(id);
    expect(fixed).toMatchObject({ verification_status: "entered", rejection_reason: null, rejected_by_user_id: null });
    // the corrector is barred; the person who only rejected may verify the corrected version
    expect(await fc(decide(U.t1, [id]))).toBe("42501");
    expect(await fc(decide(U.principal, [id]))).toBe("ok");
    const kinds = (await q<{ change_kind: string }>(`select change_kind from public.exam_marks_history where exam_mark_id=$1 order by version`, [id])).map((r) => r.change_kind);
    expect(kinds).toEqual(["entry", "verification", "entry", "verification"]); // entry, rejection, correction, approval
    const reasons = (await q<{ change_reason: string | null }>(`select change_reason from public.exam_marks_history where exam_mark_id=$1 order by version`, [id])).map((r) => r.change_reason);
    expect(reasons[1]).toBe("Theory total does not match the script");
    expect(reasons[2]).toBe("Totalling error fixed against the script");
  });
});

describe("database: a direct write cannot skip the workflow", () => {
  it("refuses to mark a row verified without a verification, or by the person who entered it", async () => {
    await enter(U.t2, f.stu[0]!, 22, "mc-direct-001", {}, f.sched.sci);
    const id = await markId(f.stu[0]!, f.sched.sci);
    const attempt = async (setting: string | null, verifier: string | null) => {
      try {
        await db.transaction(async (tx) => {
          if (setting) await tx.query(`select set_config('exam.change_kind', $1, true)`, [setting]);
          await tx.query(`update public.exam_marks set verification_status='verified', verified_by_user_id=$2 where id=$1`, [id, verifier]);
        });
      } catch (e) { return (e as { code?: string }).code ?? "error"; }
      return "ok";
    };
    expect(await attempt(null, U.principal)).toBe("42501"); // no verification step recorded
    expect(await attempt("verification", null)).toBe("42501"); // nobody named as the checker
    expect(await attempt("verification", U.t2)).toBe("42501"); // the entrant named as the checker
    expect((await statusOf(id)).verification_status).toBe("entered");
  });
});

describe("database: the verifier of a verified mark cannot be swapped", () => {
  it("refuses to change who verified a mark, and a sent-back mark that is corrected carries no old verifier", async () => {
    await enter(U.t2, f.stu[3]!, 19, "mc-swap-0001", {}, f.sched.sci);
    const id = await markId(f.stu[3]!, f.sched.sci);
    expect((await decide(U.principal, [id], "verify", null, f.sched.sci)).count).toBe(1);
    const attempt = async (setting: string | null, verifier: string) => {
      try {
        await db.transaction(async (tx) => {
          if (setting) await tx.query(`select set_config('exam.change_kind', $1, true)`, [setting]);
          await tx.query(`update public.exam_marks set verified_by_user_id=$2 where id=$1`, [id, verifier]);
        });
      } catch (e) { return (e as { code?: string }).code ?? "error"; }
      return "ok";
    };
    expect(await attempt(null, U.principal2)).toBe("42501"); // not through the verification workflow
    expect(await attempt("verification", U.t2)).toBe("42501"); // the entrant named as the verifier
    expect((await statusOf(id)).verified_by_user_id).toBe(U.principal);
  });

  it("a short note on a verify decision is accepted, a short reason on a rejection is not", async () => {
    await enter(U.t2, f.stu[4]!, 14, "mc-note-0001", {}, f.sched.sci);
    const id = await markId(f.stu[4]!, f.sched.sci);
    const actor = { tenantId: TA, userId: U.principal, role: "principal", designation: null };
    const svc = createExamLedgerService({ rpc: rpc().rpc, from: () => ({ insert: async () => ({ error: null }) }) } as unknown as LedgerDb);
    await expect(svc.verifyMarks(actor, f.sched.sci, { decision: "reject", reason: "abc", mark_ids: [id] })).rejects.toThrow();
    expect((await statusOf(id)).verification_status).toBe("entered");
    await expect(svc.verifyMarks(actor, f.sched.sci, { decision: "verify", reason: "ok", mark_ids: [id] })).resolves.toBeDefined();
    expect((await statusOf(id)).verification_status).toBe("verified");
  });
});

describe("database: people who shaped a mark without writing it are makers too", () => {
  const uid = () => crypto.randomUUID();
  // The evidence rows are written with triggers and foreign keys off: only the link between the person and the mark matters here.
  const seed = async (sql: string, params: unknown[]) => {
    await db.transaction(async (tx) => { await tx.query(`set local session_replication_role = replica`); await tx.query(sql, params); });
  };

  it("a rubric evaluator cannot verify the mark their evaluation produced", async () => {
    await enter(U.t2, f.stu[1]!, 17, "mc-rubric-0001", {}, f.sched.sci);
    const id = await markId(f.stu[1]!, f.sched.sci);
    await seed(`insert into public.exam_rubric_evaluations (tenant_id, exam_schedule_id, student_id, rubric_version_id, scores, total, evaluator_id) values ($1,$2,$3,$4,'{}'::jsonb,17,$5)`,
      [TA, f.sched.sci, f.stu[1]!, uid(), U.principal2]);
    expect(await fc(decide(U.principal2, [id], "verify", null, f.sched.sci))).toBe("42501");
    expect((await decide(U.principal, [id], "verify", null, f.sched.sci)).count).toBe(1);
  });

  it("whoever ingested or scored an OMR batch for the student cannot verify that student's mark", async () => {
    await enter(U.t2, f.stu[2]!, 15, "mc-omr-0001", {}, f.sched.sci);
    const id = await markId(f.stu[2]!, f.sched.sci);
    const batch = uid();
    await seed(`insert into public.exam_omr_batches (id, tenant_id, exam_schedule_id, paper_revision_id, template_id, idempotency_key, source_sha256, sheet_count, flagged_count, created_by, scored_by)
                values ($1,$2,$3,$4,$5,$6,'x',1,0,$7,$8)`, [batch, TA, f.sched.sci, uid(), uid(), `mc-omr-${batch}`, U.principal2, U.admin2]);
    await seed(`insert into public.exam_omr_sheets (tenant_id, batch_id, seq, student_id, responses) values ($1,$2,1,$3,'[]'::jsonb)`, [TA, batch, f.stu[2]!]);
    expect(await fc(decide(U.principal2, [id], "verify", null, f.sched.sci))).toBe("42501"); // ingested the batch
    expect(await fc(decide(U.admin2, [id], "verify", null, f.sched.sci))).toBe("42501"); // scored it
    expect((await decide(U.principal, [id], "verify", null, f.sched.sci)).count).toBe(1);
  });
});

describe("service: who may call verification through the API", () => {
  const audit: Record<string, unknown>[] = [];
  const actor = (role: string, userId: string, designation: string | null = null) => ({ tenantId: TA, userId, role, designation });
  const svc = () => {
    const lookups = fakeDb({
      exam_schedules: [{ id: f.sched.sci, tenant_id: TA, exam_term_id: f.term }],
      exam_terms: [{ id: f.term, tenant_id: TA, academic_session_id: f.session }],
      staff_profiles: [{ id: f.staff, tenant_id: TA, user_id: U.t1 }],
      teacher_assignments: [{ tenant_id: TA, staff_id: f.staff, academic_session_id: f.session, section_id: f.sec }],
    }).db;
    const from = (t: string) => t === "dpdp_audit_logs" ? ({ insert: async (row: Record<string, unknown>) => { audit.push(row); return { error: null }; } }) : lookups.from(t);
    return createExamLedgerService({ rpc: rpc().rpc, from } as unknown as LedgerDb);
  };
  const status = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; throw e; } return "ok"; };
  const SCI = () => f.sched.sci;
  const uuidv = () => crypto.randomUUID();

  it("only the principal and the exam controller hold the right; everyone else is refused and the refusal is logged", async () => {
    for (const a of [actor("teacher", U.t1), actor("teacher", U.t3), actor("admin_staff", U.admin), actor("admin_staff", U.admin, "librarian"), actor("super_admin", U.admin),
      actor("accountant", U.admin), actor("trustee", U.admin), actor("parent", U.parent0), actor("student", U.stu0)]) {
      expect(await status(svc().verifyMarks(a, SCI(), { decision: "verify" })), `${a.role}:${a.designation}`).toMatch(/^403:/);
    }
    expect(audit.filter((r) => r.action === "exams.marks.verify_denied").length).toBeGreaterThanOrEqual(3);
    expect((await statusOf(await markId(f.stu[0]!, SCI()))).verification_status).toBe("entered");
  });

  it("the entrant is refused at the API even as principal, and the attempt is audit-logged with the marks named", async () => {
    await enter(U.principal, f.stu[1]!, 14, "mc-svc-own-001", {}, SCI());
    const id = await markId(f.stu[1]!, SCI());
    audit.length = 0;
    expect(await status(svc().verifyMarks(actor("principal", U.principal), SCI(), { decision: "verify", mark_ids: [id] }))).toBe("403:forbidden");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "exams.marks.verify_denied", actor_user_id: U.principal, resource_id: SCI() });
    expect((audit[0]!.metadata as { mark_ids: string[] }).mark_ids).toEqual([id]);
  });

  it("a rejection without a reason is a 422, with one the mark comes back to correction", async () => {
    await enter(U.t2, f.stu[2]!, 16, "mc-svc-rej-0001", {}, SCI());
    const id = await markId(f.stu[2]!, SCI());
    expect(await status(svc().verifyMarks(actor("principal", U.principal), SCI(), { decision: "reject", mark_ids: [id] }))).toBe("422:invalid_value");
    await expect(svc().verifyMarks(actor("principal", U.principal), SCI(), { decision: "reject", reason: "abc", mark_ids: [id] })).rejects.toThrow(); // schema: 5+ characters
    expect(await status(svc().verifyMarks(actor("principal", U.principal), SCI(), { decision: "reject", reason: "Internal marks missing from the register", mark_ids: [id] }))).toBe("ok");
    expect((await statusOf(id)).verification_status).toBe("rejected");
  });

  it("approving or rejecting a moderation is refused for office staff, and a rejection needs a reason", async () => {
    const modId = uuidv();
    await expect(svc().decideModeration(actor("admin_staff", U.admin), modId, { decision: "approve" })).rejects.toMatchObject({ status: 403 });
    await expect(svc().decideModeration(actor("principal", U.principal), modId, { decision: "reject", reason: "abc" })).rejects.toMatchObject({ status: 422 });
  });

  it("the exam controller (office staff with that designation) can verify marks entered by someone else", async () => {
    await enter(U.t1, f.stu[3]!, 18, "mc-svc-ctrl-001", {}, SCI());
    const id = await markId(f.stu[3]!, SCI());
    const r = (await svc().verifyMarks(actor("admin_staff", U.admin2, "exam_controller"), SCI(), { decision: "verify", mark_ids: [id] })) as { count: number };
    expect(r.count).toBe(1);
    expect((await statusOf(id)).verified_by_user_id).toBe(U.admin2);
  });

  it("the review queue tells each viewer which marks they may not decide, and shows rejection reasons", async () => {
    await enter(U.t1, f.stu[4]!, 19, "mc-svc-rev-0001", {}, SCI());
    const idOwn = await markId(f.stu[4]!, SCI());
    await decide(U.principal, [idOwn], "reject", "Please re-check the internal component", SCI());
    const asEntrant = await svc().reviewMarks(actor("teacher", U.t1), SCI());
    const mine = (asEntrant.items as { id: string; touched_by_me: boolean; rejection_reason: string | null; verification_status: string }[]).find((r) => r.id === idOwn)!;
    expect(mine).toMatchObject({ touched_by_me: true, verification_status: "rejected", rejection_reason: "Please re-check the internal component" });
    expect(asEntrant.can_verify).toBe(false);
    const asPrincipal = await svc().reviewMarks(actor("principal", U.principal), SCI());
    expect(asPrincipal.can_verify).toBe(true);
    const seen = (asPrincipal.items as { id: string; touched_by_me: boolean }[]).find((r) => r.id === idOwn)!;
    expect(seen.touched_by_me).toBe(false); // rejecting is not authoring
  });
});

describe("permissions", () => {
  it("teachers cannot hold the verify right; the exam controller designation carries it and other office designations do not", () => {
    expect(can("teacher", "exams:marks_verify")).toBe(false);
    expect(canAs({ role: "teacher", designation: "hod" }, "exams:marks_verify")).toBe(false);
    expect(canAs({ role: "admin_staff", designation: "exam_controller" }, "exams:marks_verify")).toBe(true);
    expect(canAs({ role: "admin_staff", designation: "librarian" }, "exams:marks_verify")).toBe(false);
    expect(canAs({ role: "admin_staff", designation: "receptionist" }, "exams:marks_verify")).toBe(false);
    expect(canAs({ role: "principal", designation: null }, "exams:marks_verify")).toBe(true);
  });
});

describe("the older marks entry endpoint follows the same rule", () => {
  // The shared test client has no multi-row upsert; run that one call as real SQL (triggers included) and leave every other call to it.
  const legacy = () => {
    setHttpDb(db);
    const base = adminClientMock().createAdminClient();
    const client = {
      ...base,
      from: (t: string) => t !== "exam_marks" ? base.from(t) : Object.assign(base.from(t), {
        upsert: (rows: Record<string, unknown>[]) => ({
          select: async () => {
            try {
              for (const r of rows) {
                const cols = Object.keys(r); const sets = cols.filter((c) => !["tenant_id", "exam_schedule_id", "student_id"].includes(c)).map((c) => `${c} = excluded.${c}`).join(", ");
                await db.query(`insert into public.exam_marks (${cols.join(",")}) values (${cols.map((_, i) => `$${i + 1}`).join(",")}) on conflict (tenant_id, exam_schedule_id, student_id) do update set ${sets}`, cols.map((c) => r[c]));
              }
              return { data: rows, error: null };
            } catch (e) { return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } }; }
          },
        }),
      }),
    };
    return createExamsService(client as never);
  };
  const asPrincipal = { tenantId: TA, userId: U.principal, role: "principal" };
  const status = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; throw e; } return "ok"; };

  it("records who entered the marks, so the entrant cannot verify them", async () => {
    const s = f.stu[0]!;
    await legacy().enterMarks(asPrincipal, f.sched.mat2, { marks: [{ student_id: s, section_id: f.sec, theory_marks: 21, internal_marks: 4 }] });
    const id = await markId(s, f.sched.mat2);
    expect((await one<{ entered_by_user_id: string | null }>(`select entered_by_user_id from public.exam_marks where id=$1`, [id])).entered_by_user_id).toBe(U.principal);
    expect(await fc(decide(U.principal, [id], "verify", null, f.sched.mat2))).toBe("42501");
    expect(await fc(decide(U.principal2, [id], "verify", null, f.sched.mat2))).toBe("ok");
  });

  it("refuses to overwrite marks that were verified or sent back, pointing to the ledger that records a reason", async () => {
    const s = f.stu[0]!; // verified above
    const again = legacy().enterMarks(asPrincipal, f.sched.mat2, { marks: [{ student_id: s, section_id: f.sec, theory_marks: 40, internal_marks: 4 }] });
    expect(await status(again)).toBe("409:conflict");
    const id = await markId(s, f.sched.mat2);
    expect((await one<{ theory_marks: string }>(`select theory_marks from public.exam_marks where id=$1`, [id])).theory_marks).toBe("21.00");
    expect((await statusOf(id)).verification_status).toBe("verified");
  });
});
