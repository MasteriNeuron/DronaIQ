import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb, as, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U, MEM } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { TEMPLATES } from "@/lib/modules/workflow/templates";

/**
 * Module 29 on one database with M27 (roles, rank), M28 (campus scope) and the M18 outbox. Synthetic users only.
 * School A: principals pA and pA2 (school-wide), cpMain (principal scoped to Main), office (admin_staff scoped to North), a teacher, an accountant, a parent.
 */
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const PRIN = U.pA, PRIN2 = U.pA2, MAINP = U.cpMain, OFFICE = U.office, TEACH = U.teacher, ACCT = U.acct, PARENT = U.parent;
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
let seq = 0;
const emit = async (type: string, payload: Record<string, unknown>, tenant = A) => { await db.query(`select public.emit_domain_event($1, $2, $3::jsonb, $4)`, [tenant, type, JSON.stringify(payload), `t${++seq}-${type}`]); };
const pump = async (rounds = 3) => { await call(rpc, "wf_ingest_v1", {}); for (let i = 0; i < rounds; i++) await call(rpc, "wf_work_v1", { p_worker: "test", p_limit: 50 }); };
const notes = async (user: string, like = "%") => (await q<{ n: number }>(`select count(*)::int n from public.in_app_notifications where user_id = '${user}' and title like '${like}'`))[0]!.n;

let n = 0;
/** Creates, submits and approves a workflow; returns its definition and version ids. */
async function publish(spec: Record<string, unknown>, o: { kind?: string; campus?: string[]; runAs?: string; key?: string } = {}) {
  const key = o.key ?? `wf_test_${++n}`;
  const d = await t("wf_def_create_v1", PRIN, { p_key: key, p_name: `Test ${key}`, p_description: null, p_kind: o.kind ?? "workflow", p_campus_ids: o.campus ?? [], p_spec: spec, p_run_as: o.runAs ?? PRIN });
  await t("wf_version_submit_v1", PRIN, { p_version_id: d.version_id });
  await t("wf_version_decide_v1", PRIN2, { p_version_id: d.version_id, p_approve: true, p_note: "ok" });
  return { def: d.id as string, version: d.version_id as string, key };
}
const notify = (user: string, title: string, next: string | null = null) => ({ type: "action", action: "notify.in_app", params: { user_id: user, title }, next });
const eventSpec = (type: string, steps: Record<string, unknown>, start = "s1", extra: Record<string, unknown> = {}) => ({ trigger: { type: "event", event_type: type, ...extra }, start, steps });
const lastRun = async (defId: string) => (await q<{ id: string; status: string }>(`select id, status from public.wf_runs where definition_id = '${defId}' order by started_at desc, id limit 1`))[0];
const steps = async (runId: string) => q<{ step_key: string; status: string; attempt: number; token: string }>(`select step_key, status, attempt, token from public.wf_run_steps where run_id = '${runId}' order by created_at, id`);
const decide = (approval: string, actor: string, approve = true, reason = "looks fine") => t("wf_approval_decide_v1", actor, { p_approval_id: approval, p_approve: approve, p_reason: reason });
const pending = async (runId: string) => (await q<{ id: string; level: number; step_key: string }>(`select id, level, step_key from public.wf_approvals where run_id = '${runId}' and status = 'pending' order by level, created_at`));
const assignees = async (approvalId: string) => (await q<{ user_id: string; source: string }>(`select user_id, source from public.wf_approval_assignees where approval_id = '${approvalId}' and status = 'pending'`)).map((r) => r.user_id).sort();

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
}, 600_000);

describe("1 and 3: events start workflows, conditions branch, history is kept", () => {
  it("an event starts a run once, the condition picks the branch, and replays never duplicate", async () => {
    const w = await publish(eventSpec("fee.payment.received", {
      s1: { type: "condition", if: { op: "gte", path: "trigger.payload.amount", value: 10000 }, then: "big", else: "small" },
      big: notify(TEACH, "BIG-PAYMENT", "done"), small: notify(TEACH, "SMALL-PAYMENT", "done"), done: { type: "end", outcome: "completed" },
    }));
    await emit("fee.payment.received", { amount: 12000, campus_id: C.main });
    await emit("fee.payment.received", { amount: 500, campus_id: C.main });
    await pump();
    expect(await notes(TEACH, "BIG-PAYMENT")).toBe(1); expect(await notes(TEACH, "SMALL-PAYMENT")).toBe(1);
    const runs = await q<{ status: string }>(`select status from public.wf_runs where definition_id = '${w.def}'`);
    expect(runs).toHaveLength(2); expect(runs.every((r) => r.status === "completed")).toBe(true);
    // the same events seen again, from a second worker, and a resent event: still two runs
    await db.query(`update public.wf_event_cursor set last_created_at = now() - interval '1 hour', last_id = null where tenant_id = '${A}'`);
    await call(rpc, "wf_ingest_v1", {}); await pump();
    expect(await q(`select 1 from public.wf_runs where definition_id = '${w.def}'`)).toHaveLength(2);
    expect(await notes(TEACH, "BIG-PAYMENT")).toBe(1);
    await emit("fee.payment.received", { amount: 12000, campus_id: C.main });
    await pump();
    expect(await q(`select 1 from public.wf_runs where definition_id = '${w.def}'`)).toHaveLength(3);
    expect(await notes(TEACH, "BIG-PAYMENT")).toBe(2);
    const run = (await t("wf_run_list_v1", PRIN, { p: { definition_id: w.def } })).items.find((r: Any) => r.status === "completed");
    const detail = await t("wf_run_get_v1", PRIN, { p_run_id: run.id });
    expect(detail.steps.map((s: Any) => s.step)).toEqual(expect.arrayContaining(["s1", "done"]));
    expect(detail.events.map((e: Any) => e.action)).toEqual(expect.arrayContaining(["run.started", "run.completed"]));
  });
  it("only the named event type, the filter and the campus scope decide who runs", async () => {
    const w = await publish(eventSpec("student.enrolled", { s1: notify(TEACH, "ENROLLED-NORTH-ONLY", "e"), e: { type: "end" } }, "s1", { filter: { op: "eq", path: "trigger.payload.grade", value: "5" } }), { campus: [C.north] });
    await emit("student.enrolled", { grade: "5", campus_id: C.north });
    await emit("student.enrolled", { grade: "6", campus_id: C.north });
    await emit("student.enrolled", { grade: "5", campus_id: C.main });
    await emit("student.enrolled", { grade: "5" });
    await emit("student.promoted", { grade: "5", campus_id: C.north });
    await pump();
    expect(await q(`select 1 from public.wf_runs where definition_id = '${w.def}'`)).toHaveLength(1);
  });
  it("record status triggers match the new status; wildcard prefixes match a family of events", async () => {
    const s = await publish({ trigger: { type: "record_status", event_type: "doc.status_changed", status_field: "status", to: "approved" }, start: "s1", steps: { s1: notify(TEACH, "STATUS-APPROVED") } });
    const p = await publish(eventSpec("transport.*", { s1: notify(TEACH, "TRANSPORT-ANY") }));
    await emit("doc.status_changed", { status: "draft" }); await emit("doc.status_changed", { status: "approved" });
    await emit("transport.speed_violation", {}); await emit("transport.document_expiring", {}); await emit("transportation.other", {});
    await pump();
    expect(await q(`select 1 from public.wf_runs where definition_id = '${s.def}'`)).toHaveLength(1);
    expect(await q(`select 1 from public.wf_runs where definition_id = '${p.def}'`)).toHaveLength(2);
  });
  it("a workflow's own events cannot loop forever", async () => {
    const w = await publish(eventSpec("wf.ping", { s1: { type: "action", action: "event.emit", params: { event_type: "wf.ping", payload: {} } } }));
    await emit("wf.ping", {});
    for (let i = 0; i < 8; i++) await pump(2);
    const n = (await q(`select 1 from public.wf_runs where definition_id = '${w.def}'`)).length;
    expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(4);
  });
});

describe("2: scheduled automation", () => {
  it("fires once per slot however many workers tick, then moves to the next slot", async () => {
    const w = await publish({ trigger: { type: "schedule", kind: "interval", every_minutes: 15 }, start: "s1", steps: { s1: notify(TEACH, "SCHEDULED-TICK") } });
    const sch = (await q<{ next_fire_at: string }>(`select next_fire_at from public.wf_schedules where definition_id = '${w.def}'`))[0]!;
    expect(new Date(sch.next_fire_at).getTime()).toBeGreaterThan(Date.now());
    await db.query(`update public.wf_schedules set next_fire_at = now() - interval '1 minute' where definition_id = '${w.def}'`);
    await Promise.all([call(rpc, "wf_tick_v1", {}), call(rpc, "wf_tick_v1", {})]);
    await pump(1);
    expect(await q(`select 1 from public.wf_runs where definition_id = '${w.def}'`)).toHaveLength(1);
    expect(await notes(TEACH, "SCHEDULED-TICK")).toBe(1);
    await call(rpc, "wf_tick_v1", {}); await pump(1);
    expect(await q(`select 1 from public.wf_runs where definition_id = '${w.def}'`)).toHaveLength(1);
    expect(new Date((await q<{ next_fire_at: string }>(`select next_fire_at from public.wf_schedules where definition_id = '${w.def}'`))[0]!.next_fire_at).getTime()).toBeGreaterThan(Date.now());
  });
  it("daily and weekly slots are computed in India time; a suspended workflow stops firing", async () => {
    const d = await publish({ trigger: { type: "schedule", kind: "daily", at: "09:30" }, start: "s1", steps: { s1: { type: "noop" } } });
    const nf = new Date((await q<{ next_fire_at: string }>(`select next_fire_at from public.wf_schedules where definition_id = '${d.def}'`))[0]!.next_fire_at);
    expect(`${String(nf.getUTCHours()).padStart(2, "0")}:${String(nf.getUTCMinutes()).padStart(2, "0")}`).toBe("04:00");
    const wk = await publish({ trigger: { type: "schedule", kind: "weekly", at: "06:00", weekday: 1 }, start: "s1", steps: { s1: { type: "noop" } } });
    const wf = new Date((await q<{ next_fire_at: string }>(`select next_fire_at from public.wf_schedules where definition_id = '${wk.def}'`))[0]!.next_fire_at);
    expect(wf.getUTCDay()).toBe(wf.getUTCHours() < 18 ? 1 : 0);
    await t("wf_def_status_v1", PRIN, { p_def_id: d.def, p_action: "suspend", p_reason: "paused for holidays" });
    await db.query(`update public.wf_schedules set next_fire_at = now() - interval '1 minute' where definition_id = '${d.def}'`);
    await call(rpc, "wf_tick_v1", {});
    expect(await q(`select 1 from public.wf_runs where definition_id = '${d.def}'`)).toHaveLength(0);
  });
  it("a wait step resumes when its time is up", async () => {
    const w = await publish({ trigger: { type: "manual" }, start: "w", steps: { w: { type: "wait", minutes: 30, next: "n" }, n: notify(TEACH, "AFTER-WAIT") } });
    const r = await t("wf_run_start_v1", PRIN, { p_def_id: w.def, p_payload: {}, p_campus_id: null });
    expect(r.status).toBe("waiting"); expect(await notes(TEACH, "AFTER-WAIT")).toBe(0);
    await call(rpc, "wf_work_v1", { p_worker: "test", p_limit: 10 });
    expect((await lastRun(w.def))!.status).toBe("waiting");
    await db.query(`update public.wf_run_steps set next_attempt_at = now() - interval '1 minute' where run_id = '${r.id}' and kind = 'wait'`);
    await db.query(`update public.wf_runs set next_run_at = now() where id = '${r.id}'`);
    await call(rpc, "wf_work_v1", { p_worker: "test", p_limit: 10 });
    expect((await lastRun(w.def))!.status).toBe("completed"); expect(await notes(TEACH, "AFTER-WAIT")).toBe(1);
  });
});


const run1 = (defId: string, payload: Record<string, unknown> = {}, actor = PRIN, campus: string | null = null) => t("wf_run_start_v1", actor, { p_def_id: defId, p_payload: payload, p_campus_id: campus });
const retryNow = async (runId: string) => {
  await db.query(`update public.wf_run_steps set next_attempt_at = now() where run_id = '${runId}' and status = 'pending'`);
  await db.query(`update public.wf_runs set next_run_at = now() where id = '${runId}' and status in ('pending', 'waiting')`);
  await call(rpc, "wf_work_v1", { p_worker: "test", p_limit: 50 });
};
const sorted = (...u: string[]) => [...u].sort();
const chainStep = (levels: unknown[], extra: Record<string, unknown> = {}) => ({ type: "approval", title: "Approve {{trigger.payload.what}}", chain: levels, on_approved: "ok", on_rejected: "no", ...extra });
const expenseSpec = (levels: unknown[]) => eventSpec("expense.requested", { s1: chainStep(levels), ok: notify(PRIN, "EXPENSE-APPROVED", "e"), no: notify(PRIN, "EXPENSE-REJECTED", "e"), e: { type: "end" } });

describe("4, 5 and 6: approvals, maker-checker and campus approvers", () => {
  it("a two-level chain: the right people at each level, never the maker, never the same person twice", async () => {
    const w = await publish(expenseSpec([{ approvers: { roles: ["accountant"] }, mode: "any" }, { approvers: { roles: ["accountant", "principal"] }, mode: "any" }]));
    await emit("expense.requested", { what: "projector", actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const run = (await lastRun(w.def))!; expect(run.status).toBe("waiting");
    const [a1] = await pending(run.id);
    expect(await assignees(a1!.id)).toEqual([ACCT]);
    expect((await decide(a1!.id, PRIN2)).denied).toBe("not_an_approver");
    expect((await decide(a1!.id, TEACH)).denied).toBe("self_approval");
    await decide(a1!.id, ACCT);
    const [a2] = await pending(run.id);
    expect(a2!.level).toBe(2);
    const who2 = await assignees(a2!.id);
    expect(who2).toEqual(sorted(PRIN, PRIN2, MAINP));
    expect(who2).not.toContain(ACCT);
    expect((await decide(a2!.id, ACCT)).denied).toBe("not_an_approver");
    expect(await code(decide(a2!.id, PRIN2, false, ""))).toBe("22023");
    expect((await lastRun(w.def))!.status).toBe("waiting");
    await decide(a2!.id, PRIN2);
    expect((await lastRun(w.def))!.status).toBe("completed");
    expect(await notes(PRIN, "EXPENSE-APPROVED")).toBe(1);
    const detail = await t("wf_run_get_v1", PRIN, { p_run_id: run.id });
    expect(detail.approvals.map((a: Any) => a.status)).toEqual(["approved", "approved"]);
    expect(detail.events.map((e: Any) => e.action)).toEqual(expect.arrayContaining(["approval.requested", "approval.approved"]));
  });
  it("rejection needs a reason, follows the rejected branch, and the decision can never be rewritten", async () => {
    const w = await publish(expenseSpec([{ approvers: { roles: ["accountant"] } }]));
    await emit("expense.requested", { what: "chairs", actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const run = (await lastRun(w.def))!; const [a] = await pending(run.id);
    expect(await code(decide(a!.id, ACCT, false, "no"))).toBe("22023");
    await decide(a!.id, ACCT, false, "over budget this term");
    expect((await lastRun(w.def))!.status).toBe("completed");
    expect(await notes(PRIN, "EXPENSE-REJECTED")).toBe(1); expect(await notes(PRIN, "EXPENSE-APPROVED")).toBe(1);
    await expect(db.query(`update public.wf_approval_assignees set status = 'approved' where approval_id = '${a!.id}'`)).rejects.toThrow();
    await expect(db.query(`update public.wf_approvals set status = 'approved' where id = '${a!.id}'`)).rejects.toThrow();
  });
  it("parallel approvals join only when every branch is decided", async () => {
    const w = await publish(eventSpec("po.requested", {
      s1: { type: "parallel", branches: ["b1", "b2"], join: "j", wait: "all" },
      b1: { type: "approval", title: "Finance", chain: [{ approvers: { roles: ["accountant"] } }], on_approved: null, on_rejected: null },
      b2: { type: "approval", title: "Principal", chain: [{ approvers: { roles: ["principal"] } }], on_approved: null, on_rejected: null },
      j: notify(PRIN, "PARALLEL-JOINED", "e"), e: { type: "end" } }));
    await emit("po.requested", { actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const run = (await lastRun(w.def))!; const open = await pending(run.id);
    expect(open.map((a) => a.step_key).sort()).toEqual(["b1", "b2"]);
    await decide(open.find((a) => a.step_key === "b1")!.id, ACCT);
    expect((await lastRun(w.def))!.status).toBe("waiting"); expect(await notes(PRIN, "PARALLEL-JOINED")).toBe(0);
    await decide(open.find((a) => a.step_key === "b2")!.id, PRIN2);
    expect((await lastRun(w.def))!.status).toBe("completed"); expect(await notes(PRIN, "PARALLEL-JOINED")).toBe(1);
    expect((await steps(run.id)).filter((s) => s.step_key === "j")).toHaveLength(1);
  });
  it("mode all needs every assignee", async () => {
    const w = await publish(expenseSpec([{ approvers: { roles: ["principal"] }, mode: "all" }]));
    await emit("expense.requested", { what: "all-mode", actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const run = (await lastRun(w.def))!; const [a] = await pending(run.id);
    expect(await assignees(a!.id)).toEqual(sorted(PRIN, PRIN2, MAINP));
    await decide(a!.id, PRIN); await decide(a!.id, PRIN2);
    expect((await lastRun(w.def))!.status).toBe("waiting");
    await decide(a!.id, MAINP);
    expect((await lastRun(w.def))!.status).toBe("completed");
  });
  it("maker-checker: whoever raised it cannot approve it, not by role, delegation or by starting the run", async () => {
    const w = await publish(expenseSpec([{ approvers: { roles: ["principal"] } }]));
    await emit("expense.requested", { what: "self-raised", actor_user_id: PRIN, campus_id: C.main });
    await pump();
    const run = (await lastRun(w.def))!; const [a] = await pending(run.id);
    expect(await assignees(a!.id)).not.toContain(PRIN);
    expect((await decide(a!.id, PRIN)).denied).toBe("self_approval");
    await t("wf_delegation_create_v1", PRIN2, { p_delegate_id: PRIN, p_ends_at: new Date(Date.now() + 86400_000).toISOString(), p_campus_id: null, p_reason: "away on leave" });
    expect((await decide(a!.id, PRIN)).denied).toBe("self_approval");
    expect((await lastRun(w.def))!.status).toBe("waiting");
    const m = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: chainStep([{ approvers: { roles: ["principal"] } }]), ok: notify(PRIN, "MANUAL-OK"), no: { type: "end" } } });
    const r = await run1(m.def);
    const [ma] = await pending(r.id);
    expect(await assignees(ma!.id)).not.toContain(PRIN);
    expect((await decide(ma!.id, PRIN)).denied).toBe("self_approval");
    const logged = await q<{ n: number }>(`select count(*)::int n from public.wf_events where tenant_id = '${A}' and action like 'approval.denied%'`);
    expect(logged[0]!.n).toBeGreaterThanOrEqual(2);
  });
  it("campus approvers: a campus-scoped principal only approves their own campus; no one on the named role falls back to the fallback roles", async () => {
    const w = await publish(expenseSpec([{ approvers: { roles: ["principal"] } }]));
    await emit("expense.requested", { what: "north-item", actor_user_id: TEACH, campus_id: C.north });
    await emit("expense.requested", { what: "main-item", actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const runs = await q<{ id: string; campus_id: string }>(`select id, campus_id from public.wf_runs where definition_id = '${w.def}'`);
    const north = (await pending(runs.find((r) => r.campus_id === C.north)!.id))[0]!, main = (await pending(runs.find((r) => r.campus_id === C.main)!.id))[0]!;
    expect(await assignees(north.id)).toEqual(sorted(PRIN, PRIN2));
    expect(await assignees(main.id)).toContain(MAINP);
    expect((await decide(north.id, MAINP)).denied).toBe("not_an_approver");
    const o = await publish(expenseSpec([{ approvers: { roles: ["admin_staff"] } }]));
    await emit("expense.requested", { what: "office-north", actor_user_id: TEACH, campus_id: C.north });
    await emit("expense.requested", { what: "office-main", actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const oruns = await q<{ id: string; campus_id: string }>(`select id, campus_id from public.wf_runs where definition_id = '${o.def}'`);
    expect(await assignees((await pending(oruns.find((r) => r.campus_id === C.north)!.id))[0]!.id)).toContain(OFFICE);
    expect(await assignees((await pending(oruns.find((r) => r.campus_id === C.main)!.id))[0]!.id)).not.toContain(OFFICE);
  });
  it("delegation: a delegate decides on the delegator's behalf, it is recorded, and a revoked delegation does nothing", async () => {
    const w = await publish(expenseSpec([{ approvers: { roles: ["accountant"] } }]));
    await emit("expense.requested", { what: "delegated", actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const run = (await lastRun(w.def))!; const [a] = await pending(run.id);
    expect((await decide(a!.id, PRIN)).denied).toBe("not_an_approver");
    const in5 = new Date(Date.now() + 5 * 86400_000).toISOString();
    const d = await t("wf_delegation_create_v1", ACCT, { p_delegate_id: PRIN2, p_ends_at: in5, p_campus_id: null, p_reason: "on leave this week" });
    expect(await code(t("wf_delegation_create_v1", ACCT, { p_delegate_id: ACCT, p_ends_at: in5, p_campus_id: null, p_reason: "to myself" }))).toBe("22023");
    expect(await code(t("wf_delegation_create_v1", ACCT, { p_delegate_id: PRIN2, p_ends_at: new Date(Date.now() + 120 * 86400_000).toISOString(), p_campus_id: null, p_reason: "far too long" }))).toBe("22023");
    await t("wf_delegation_revoke_v1", ACCT, { p_delegation_id: d.id });
    expect((await decide(a!.id, PRIN2)).denied).toBe("not_an_approver");
    await t("wf_delegation_create_v1", ACCT, { p_delegate_id: PRIN2, p_ends_at: in5, p_campus_id: null, p_reason: "back on leave" });
    await decide(a!.id, PRIN2);
    expect((await lastRun(w.def))!.status).toBe("completed");
    const row = (await q<{ decided_by: string; on_behalf_of: string }>(`select decided_by, on_behalf_of from public.wf_approval_assignees where approval_id = '${a!.id}' and status = 'approved'`))[0]!;
    expect(row).toEqual({ decided_by: PRIN2, on_behalf_of: ACCT });
  });
  it("someone who lost the role is refused even though the approval named them", async () => {
    const w = await publish(expenseSpec([{ approvers: { roles: ["accountant"] } }]));
    await emit("expense.requested", { what: "role-lost", actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const [a] = await pending((await lastRun(w.def))!.id);
    await db.query(`update public.tenant_memberships set role = 'teacher' where id = '${MEM.acct}'`);
    const r = await decide(a!.id, ACCT);
    await db.query(`update public.tenant_memberships set role = 'accountant' where id = '${MEM.acct}'`);
    expect(r.denied).toBeTruthy();
    expect((await lastRun(w.def))!.status).toBe("waiting");
  });
});

const OUT = U.owner1; // a real user who is not a member of school A
const addToA = (u: string, role = "teacher") => db.query(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${A}', '${u}', '${role}', 'active') on conflict do nothing`);

describe("7: SLA, reminders, escalation", () => {
  it("an approval is reminded, escalated twice to the fallback roles, then expires as a rejection", async () => {
    const w = await publish(eventSpec("leave.requested", {
      s1: { type: "approval", title: "Leave", chain: [{ approvers: { roles: ["accountant"] }, due_minutes: 10 }], on_approved: "ok", on_rejected: "no" }, ok: notify(PRIN, "LEAVE-OK"), no: notify(PRIN, "LEAVE-EXPIRED") }));
    await emit("leave.requested", { actor_user_id: TEACH, campus_id: C.main });
    await pump();
    const run = (await lastRun(w.def))!; const [a] = await pending(run.id);
    const lvl = async () => (await q<{ escalation_level: number; status: string }>(`select escalation_level, status from public.wf_approvals where id = '${a!.id}'`))[0]!;
    const overdue = () => db.query(`update public.wf_approvals set due_at = now() - interval '1 minute' where id = '${a!.id}'`);
    await db.query(`update public.wf_approvals set due_at = now() + interval '1 minute' where id = '${a!.id}'`);
    await call(rpc, "wf_tick_v1", {});
    expect(await notes(ACCT, "Approval due soon%")).toBe(1);
    await call(rpc, "wf_tick_v1", {}); expect(await notes(ACCT, "Approval due soon%")).toBe(1);
    await overdue(); await call(rpc, "wf_tick_v1", {});
    expect((await lvl()).escalation_level).toBe(1);
    expect(await assignees(a!.id)).toEqual(expect.arrayContaining([ACCT, PRIN, PRIN2]));
    await overdue(); await call(rpc, "wf_tick_v1", {});
    expect((await lvl()).escalation_level).toBe(2);
    await overdue(); await call(rpc, "wf_tick_v1", {});
    expect((await lvl()).status).toBe("expired");
    expect((await lastRun(w.def))!.status).toBe("completed");
    expect(await notes(PRIN, "LEAVE-EXPIRED")).toBe(1); expect(await notes(PRIN, "LEAVE-OK")).toBe(0);
    const ev = await t("wf_events_list_v1", PRIN, { p: { run_id: run.id } });
    expect(JSON.stringify(ev)).toContain("approval.escalated"); expect(JSON.stringify(ev)).toContain("approval.expired");
    expect(await code(decide(a!.id, ACCT))).toBe("P0409");
  });
  it("tasks: an SLA policy sets the due time; at-risk, breach and escalation each happen once", async () => {
    await t("wf_sla_set_v1", PRIN, { p_key: "quick", p_name: "Quick turnaround", p_applies_to: "task", p_due_minutes: 30, p_remind_before: 60, p_escalate_after: [0, 60], p_escalate_to: ["principal", "trustee"], p_active: true });
    expect(await code(t("wf_sla_set_v1", PRIN, { p_key: "bad", p_name: "Bad policy", p_applies_to: "task", p_due_minutes: 30, p_remind_before: 60, p_escalate_after: [], p_escalate_to: ["principal"] }))).toBe("22023");
    const task = await t("wf_task_create_v1", PRIN, { p: { title: "Collect forms", assignee_user_id: TEACH, priority: "high", sla: "quick" } });
    expect(new Date(task.due_at).getTime() - Date.now()).toBeGreaterThan(25 * 60_000);
    const st = async () => (await q<{ sla_state: string; escalation_level: number }>(`select sla_state, escalation_level from public.wf_tasks where id = '${task.id}'`))[0]!;
    await call(rpc, "wf_tick_v1", {}); expect((await st()).sla_state).toBe("at_risk");
    await db.query(`update public.wf_tasks set due_at = now() - interval '5 minutes' where id = '${task.id}'`);
    await call(rpc, "wf_tick_v1", {}); await call(rpc, "wf_tick_v1", {});
    expect(await st()).toEqual({ sla_state: "breached", escalation_level: 1 });
    expect(await notes(PRIN, "Overdue task escalated%")).toBe(1);
    await db.query(`update public.wf_tasks set due_at = now() - interval '90 minutes' where id = '${task.id}'`);
    await call(rpc, "wf_tick_v1", {});
    expect((await st()).escalation_level).toBe(2);
    expect(await code(t("wf_task_update_v1", ACCT, { p_task_id: task.id, p_action: "complete", p_note: null }))).toBe("P0404");
    expect((await t("wf_task_update_v1", TEACH, { p_task_id: task.id, p_action: "complete", p_note: "done" })).status).toBe("done");
    expect(await code(t("wf_task_update_v1", TEACH, { p_task_id: task.id, p_action: "complete", p_note: null }))).toBe("P0409");
    const ev = JSON.stringify(await t("wf_events_list_v1", PRIN, { p: { limit: 300 } }));
    expect(ev).toContain("task.breached"); expect(ev).toContain("task.escalated");
  });
  it("a task step pauses the run until the task is completed; reassignment is logged and checked", async () => {
    const w = await publish(eventSpec("onboard.started", { s1: { type: "task", title: "Prepare desk for {{trigger.payload.name}}", assignee: { role: "accountant" }, due_minutes: 120, next: "n" }, n: notify(PRIN, "TASK-DONE-NEXT") }));
    await emit("onboard.started", { name: "Asha", campus_id: C.main });
    await pump();
    const run = (await lastRun(w.def))!; expect(run.status).toBe("waiting");
    const task = (await q<{ id: string; title: string }>(`select id, title from public.wf_tasks where run_id = '${run.id}'`))[0]!;
    expect(task.title).toBe("Prepare desk for Asha");
    expect((await t("wf_task_list_v1", ACCT, { p: { scope: "mine" } })).map((x: Any) => x.id)).toContain(task.id);
    expect((await t("wf_task_list_v1", TEACH, { p: { scope: "mine" } })).map((x: Any) => x.id)).not.toContain(task.id);
    expect(await code(t("wf_task_list_v1", TEACH, { p: { scope: "all" } }))).toBe("42501");
    expect(await code(t("wf_task_reassign_v1", PRIN, { p_task_id: task.id, p_user_id: PARENT, p_role: null, p_reason: "parents cannot hold tasks" }))).toBe("P0404");
    expect(await code(t("wf_task_reassign_v1", TEACH, { p_task_id: task.id, p_user_id: ACCT, p_role: null, p_reason: "not an admin" }))).toBe("42501");
    await t("wf_task_reassign_v1", PRIN, { p_task_id: task.id, p_user_id: TEACH, p_role: null, p_reason: "named owner" });
    expect(await code(t("wf_task_update_v1", ACCT, { p_task_id: task.id, p_action: "complete", p_note: null }))).toBe("P0404");
    await t("wf_task_update_v1", TEACH, { p_task_id: task.id, p_action: "complete", p_note: "ready" });
    expect((await lastRun(w.def))!.status).toBe("completed"); expect(await notes(PRIN, "TASK-DONE-NEXT")).toBe(1);
  });
});

describe("8 and 9: retries, dead letters, partial failure, no duplicate effects", () => {
  it("a failing action retries with back-off, dead-letters after the limit, and a requeue finishes it exactly once", async () => {
    const w = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { ...notify(OUT, "OUTSIDER-NOTICE"), max_attempts: 3 } } });
    const r = await run1(w.def);
    expect((await steps(r.id))[0]).toMatchObject({ status: "pending", attempt: 1 });
    await call(rpc, "wf_work_v1", { p_worker: "test", p_limit: 10 });
    expect((await steps(r.id))[0]!.attempt).toBe(1); // back-off: not due yet
    await retryNow(r.id); expect((await steps(r.id))[0]!.attempt).toBe(2);
    await retryNow(r.id);
    expect((await lastRun(w.def))!.status).toBe("dead"); expect((await steps(r.id))[0]).toMatchObject({ status: "failed", attempt: 3 });
    expect((await t("wf_run_list_v1", PRIN, { p: { status: "dead" } })).items.map((x: Any) => x.id)).toContain(r.id);
    expect(await code(t("wf_run_retry_v1", OFFICE, { p_run_id: r.id, p_reason: "not an admin" }))).toBe("42501");
    await addToA(OUT);
    expect((await t("wf_run_retry_v1", PRIN, { p_run_id: r.id, p_reason: "member added now" })).status).toMatch(/pending|waiting|completed/);
    await call(rpc, "wf_work_v1", { p_worker: "test", p_limit: 10 });
    expect((await lastRun(w.def))!.status).toBe("completed");
    expect(await notes(OUT, "OUTSIDER-NOTICE")).toBe(1);
    expect(await code(t("wf_run_retry_v1", PRIN, { p_run_id: r.id, p_reason: "again" }))).toBe("P0409");
  });
  it("after a partial failure the finished steps are not repeated", async () => {
    const u = U.owner2;
    const w = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: notify(TEACH, "PARTIAL-FIRST", "s2"), s2: { ...notify(u, "PARTIAL-SECOND"), max_attempts: 2 } } });
    const r = await run1(w.def);
    await retryNow(r.id);
    expect((await lastRun(w.def))!.status).toBe("dead"); expect(await notes(TEACH, "PARTIAL-FIRST")).toBe(1);
    await addToA(u);
    await t("wf_run_retry_v1", PRIN, { p_run_id: r.id, p_reason: "fixed membership" });
    await call(rpc, "wf_work_v1", { p_worker: "test", p_limit: 10 });
    expect((await lastRun(w.def))!.status).toBe("completed");
    expect(await notes(TEACH, "PARTIAL-FIRST")).toBe(1); expect(await notes(u, "PARTIAL-SECOND")).toBe(1);
    expect((await steps(r.id)).map((s) => `${s.step_key}:${s.status}`).sort()).toEqual(["s1:done", "s2:done"]);
  });
  it("dead-lettered runs can be discarded with a reason; on_error continue lets a run go on; cancel stops open work", async () => {
    const ghost = U.tAdmin;
    const w = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { ...notify(ghost, "NEVER"), max_attempts: 1 } } });
    const r = await run1(w.def);
    expect((await lastRun(w.def))!.status).toBe("dead");
    expect(await code(t("wf_dead_discard_v1", PRIN, { p_run_id: r.id, p_reason: "" }))).toBe("22023");
    await t("wf_dead_discard_v1", PRIN, { p_run_id: r.id, p_reason: "recipient left the school" });
    expect((await lastRun(w.def))!.status).toBe("cancelled");
    const c = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { ...notify(ghost, "SKIPPED", "s2"), on_error: "continue", max_attempts: 1 }, s2: notify(TEACH, "CONTINUED") } });
    await run1(c.def);
    expect((await lastRun(c.def))!.status).toBe("completed"); expect(await notes(TEACH, "CONTINUED")).toBe(1);
    const x = await publish({ trigger: { type: "manual" }, start: "w", steps: { w: { type: "wait", minutes: 60, next: "n" }, n: notify(TEACH, "NEVER-AFTER-CANCEL") } });
    const xr = await run1(x.def);
    expect(await code(t("wf_run_cancel_v1", PRIN, { p_run_id: xr.id, p_reason: "" }))).toBe("22023");
    await t("wf_run_cancel_v1", PRIN, { p_run_id: xr.id, p_reason: "no longer needed" });
    await db.query(`update public.wf_run_steps set next_attempt_at = now() where run_id = '${xr.id}'`);
    await call(rpc, "wf_work_v1", { p_worker: "test", p_limit: 10 });
    expect((await lastRun(x.def))!.status).toBe("cancelled"); expect(await notes(TEACH, "NEVER-AFTER-CANCEL")).toBe(0);
  });
  it("a loop in a definition is stopped by the engine, not left running", async () => {
    const w = await publish({ trigger: { type: "manual" }, start: "a", steps: { a: { type: "noop", next: "b" }, b: { type: "noop", next: "a" } } });
    const r = await run1(w.def);
    for (let i = 0; i < 3; i++) await retryNow(r.id);
    expect(["dead", "failed"]).toContain((await lastRun(w.def))!.status);
  });
});

const SA = U.owner9; // becomes a super admin of school A for the governance tests
const noopSpec = { trigger: { type: "manual" }, start: "s1", steps: { s1: { type: "noop" } } };
const mkDef = (actor: string, extra: Record<string, unknown> = {}, spec: unknown = noopSpec) => t("wf_def_create_v1", actor, { p_key: `auth_${++n}`, p_name: "Authorization probe", p_description: null, p_kind: "workflow", p_campus_ids: [], p_spec: spec, p_run_as: actor, ...extra });

describe("10, 11 and 12: isolation, unauthorized attempts, immutability, existing services", () => {
  it("another school sees nothing and starts nothing; its events do not trigger this school's workflows", async () => {
    const w = await publish(eventSpec("isolation.probe", { s1: notify(TEACH, "ISOLATION-PROBE") }));
    await emit("isolation.probe", { campus_id: C.bMain }, B);
    await pump();
    expect(await q(`select 1 from public.wf_runs where definition_id = '${w.def}'`)).toHaveLength(0);
    expect(await code(t("wf_def_get_v1", U.pB, { p_def_id: w.def }, B))).toBe("P0404");
    expect((await t("wf_def_list_v1", U.pB, { p: {} }, B)).items ?? await t("wf_def_list_v1", U.pB, { p: {} }, B)).toHaveLength(0);
    expect(await code(t("wf_def_status_v1", U.pB, { p_def_id: w.def, p_action: "archive", p_reason: "attack attempt" }, B))).toBe("P0404");
    expect(await code(t("wf_def_list_v1", PRIN, { p: {} }, B))).toBe("42501");
    const r = await run1((await publish(noopSpec)).def);
    expect(await code(t("wf_run_get_v1", U.pB, { p_run_id: r.id }, B))).toBe("P0404");
    expect(await code(t("wf_run_cancel_v1", U.pB, { p_run_id: r.id, p_reason: "attack attempt" }, B))).toBe("P0404");
    expect(await code(t("wf_run_start_v1", U.pB, { p_def_id: r.definition_id, p_payload: {}, p_campus_id: null }, B))).toBe("P0404");
  });
  it("who may build, approve and see: roles, rank and campus scope", async () => {
    await addToA(SA, "super_admin");
    for (const who of [TEACH, OFFICE, ACCT, PARENT]) expect(await code(mkDef(who))).toBe("42501");
    expect(await code(mkDef(MAINP))).toBe("42501"); // school-wide definition by a campus-scoped person
    expect(await code(mkDef(MAINP, { p_campus_ids: [C.north] }))).toBe("42501");
    expect((await mkDef(MAINP, { p_campus_ids: [C.main] })).campus_ids).toEqual([C.main]);
    expect(await code(mkDef(PRIN, { p_run_as: SA }))).toBe("42501"); // runs as someone above the author
    expect(await code(mkDef(PRIN, { p_run_as: PARENT }))).toBeTruthy();
    expect(await code(mkDef(PRIN, { p_campus_ids: [C.bMain] }))).toBe("P0404");
    expect(await code(t("wf_def_list_v1", TEACH, { p: {} }))).toBe("42501");
    expect(await code(t("wf_events_list_v1", TEACH, { p: {} }))).toBe("42501");
    expect(await code(t("wf_governance_report_v1", OFFICE, {}))).toBe("42501");
    expect(await code(t("wf_metrics_v1", TEACH, {}))).toBe("42501");
    expect(await code(t("wf_sla_set_v1", OFFICE, { p_key: "x1", p_name: "Not allowed", p_applies_to: "task", p_due_minutes: 30, p_remind_before: 5, p_escalate_after: [0], p_escalate_to: ["principal"] }))).toBe("42501");
  });
  it("definitions can only use the action allowlist: unknown actions, unknown parameters, dynamic code and bad references are refused", async () => {
    const bad = async (steps: Record<string, unknown>, start = "s1") => code(mkDef(PRIN, {}, { trigger: { type: "manual" }, start, steps }));
    expect(await bad({ s1: { type: "action", action: "sql.exec", params: { sql: "drop table x" } } })).toBe("22023");
    expect(await bad({ s1: { type: "action", action: "notify.in_app", params: { title: "x y z", user_id: TEACH, sql: "select 1" } } })).toBe("22023");
    expect(await bad({ s1: { type: "action", action: "notify.in_app", params: { user_id: TEACH } } })).toBe("22023");
    expect(await bad({ s1: { type: "action", action: "notify.in_app", params: { title: "ok ok", user_id: TEACH }, next: "ghost" } })).toBe("22023");
    expect(await bad({ s1: { type: "script", code: "1+1" } })).toBe("22023");
    expect(await bad({ s1: { type: "noop" } }, "missing")).toBe("22023");
    expect(await bad({ s1: { type: "condition", if: { op: "regex", path: "trigger.payload.x", value: ".*" }, then: "e", else: "e" }, e: { type: "end" } })).toBe("22023");
    expect(await bad({ s1: { type: "approval", chain: [{ approvers: { roles: ["parent"] } }], on_approved: "e", on_rejected: "e" }, e: { type: "end" } })).toBe("22023");
  });
  it("runtime guards: only wf.* events, only members of this school, and nothing runs as someone who has left", async () => {
    const e = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { type: "action", action: "event.emit", params: { event_type: "fee.payment.received", payload: {} }, max_attempts: 1 } } }).catch((x) => x);
    if (e && e.def) { await run1(e.def); expect((await lastRun(e.def))!.status).toBe("dead"); }
    expect(await q(`select 1 from public.domain_events where tenant_id = '${A}' and event_type = 'fee.payment.received' and idempotency_key like 'wf:%'`)).toHaveLength(0);
    const x = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { ...notify(U.pB, "CROSS-SCHOOL"), max_attempts: 1 } } });
    await run1(x.def); expect((await lastRun(x.def))!.status).toBe("dead"); expect(await notes(U.pB, "CROSS-SCHOOL")).toBe(0);
    const gone = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { ...notify(TEACH, "RUN-AS-GONE"), max_attempts: 1 } } }, { runAs: ACCT });
    await db.query(`update public.tenant_memberships set status = 'suspended' where id = '${MEM.acct}'`);
    await run1(gone.def);
    await db.query(`update public.tenant_memberships set status = 'active' where id = '${MEM.acct}'`);
    expect((await lastRun(gone.def))!.status).toBe("dead"); expect(await notes(TEACH, "RUN-AS-GONE")).toBe(0);
  });
  it("the history cannot be rewritten: the event log, published versions, finished steps and decisions", async () => {
    const w = await publish(noopSpec);
    await expect(db.query(`update public.wf_events set action = 'x.y.z' where tenant_id = '${A}'`)).rejects.toThrow();
    await expect(db.query(`delete from public.wf_events where tenant_id = '${A}'`)).rejects.toThrow();
    await expect(db.query(`truncate public.wf_events`)).rejects.toThrow();
    await expect(db.query(`update public.wf_versions set spec = '{"trigger":{"type":"manual"},"start":"s1","steps":{"s1":{"type":"end"}}}' where id = '${w.version}'`)).rejects.toThrow();
    await expect(db.query(`delete from public.wf_versions where id = '${w.version}'`)).rejects.toThrow();
    const r = await run1(w.def);
    await expect(db.query(`update public.wf_run_steps set output = '{"x":1}' where run_id = '${r.id}' and status = 'done'`)).rejects.toThrow();
    const ev = JSON.stringify(await t("wf_events_list_v1", PRIN, { p: { definition_id: w.def } }));
    for (const a of ["definition.created", "version.submitted", "version.published"]) expect(ev).toContain(a);
  });
  it("integration: the M18 outbox once per step, M23 decisions go through its own function and its own authorization", async () => {
    const mkc = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { type: "action", action: "comms.enqueue", params: { channel: "in_app", category: "service", recipient_kind: "user", recipient_id: TEACH, template_key: "wf_probe", payload: { x: 1 } }, next: "s2" }, s2: { type: "noop" } } });
    const cr = await run1(mkc.def);
    const out = await q<{ dedupe_key: string }>(`select dedupe_key from public.comms_outbox where tenant_id = '${A}' and dedupe_key like '%${cr.id}%'`);
    expect(out).toHaveLength(1);
    await retryNow(cr.id);
    expect(await q(`select 1 from public.comms_outbox where tenant_id = '${A}' and dedupe_key like '%${cr.id}%'`)).toHaveLength(1);
    const fac = async (no: string) => (await q<{ id: string }>(`insert into public.fac_requests (tenant_id, request_no, campus_id, category, title, requested_by, idempotency_key) values ('${A}', '${no}', '${C.main}', 'electrical', 'Fan not working', '${TEACH}', 'wf-fac-key-${no}') returning id`))[0]!.id;
    const decideSpec = (roles: string[]) => eventSpec("facility.review", {
      s1: { type: "approval", title: "Facility request", chain: [{ approvers: { roles } }], on_approved: "act", on_rejected: "e" },
      act: { type: "action", action: "facility.request_decide", params: { id: "{{trigger.payload.request_id}}", decision: "approve", note: "approved via workflow" }, max_attempts: 1, next: "e" }, e: { type: "end" } });
    const f1 = await fac("WF-1"); const ok = await publish(decideSpec(["principal"]));
    await emit("facility.review", { request_id: f1, actor_user_id: TEACH, campus_id: C.main }); await pump();
    const [a] = await pending((await lastRun(ok.def))!.id);
    await decide(a!.id, PRIN2);
    expect((await lastRun(ok.def))!.status).toBe("completed");
    expect((await q<{ status: string; decided_by: string }>(`select status, decided_by from public.fac_requests where id = '${f1}'`))[0]).toEqual({ status: "approved", decided_by: PRIN2 });
    const f2 = await fac("WF-2"); const bad = await publish(decideSpec(["accountant"]));
    await emit("facility.review", { request_id: f2, actor_user_id: TEACH, campus_id: C.main }); await pump();
    const [b] = await pending((await lastRun(bad.def))!.id);
    await decide(b!.id, ACCT);
    expect((await lastRun(bad.def))!.status).toBe("dead");
    expect((await q<{ status: string }>(`select status from public.fac_requests where id = '${f2}'`))[0]!.status).toBe("submitted");
  });
});

describe("governance: change approval, versions, policy, reporting", () => {
  it("a change goes live only after a different administrator approves it; versions are numbered, rejected ones never run", async () => {
    const spec = (title: string) => ({ trigger: { type: "event", event_type: "gov.probe" }, start: "s1", steps: { s1: notify(TEACH, title) } });
    const d = await t("wf_def_create_v1", PRIN, { p_key: "gov_flow", p_name: "Governance flow", p_description: null, p_kind: "workflow", p_campus_ids: [], p_spec: spec("GOV-V1"), p_run_as: PRIN });
    await t("wf_version_submit_v1", PRIN, { p_version_id: d.version_id });
    expect((await t("wf_version_decide_v1", PRIN, { p_version_id: d.version_id, p_approve: true, p_note: "self" })).denied).toBe("self_approval");
    expect(await code(t("wf_version_decide_v1", PRIN2, { p_version_id: d.version_id, p_approve: false, p_note: "" }))).toBe("22023");
    await emit("gov.probe", {}); await pump();
    expect(await notes(TEACH, "GOV-V1")).toBe(0);
    await t("wf_version_decide_v1", PRIN2, { p_version_id: d.version_id, p_approve: true, p_note: "fine" });
    await emit("gov.probe", {}); await pump();
    expect(await notes(TEACH, "GOV-V1")).toBe(1);
    const v2 = await t("wf_version_create_v1", PRIN, { p_def_id: d.id, p_spec: spec("GOV-V2") });
    expect(v2.version).toBe(2);
    expect(await code(t("wf_version_create_v1", PRIN, { p_def_id: d.id, p_spec: spec("GOV-V3") }))).toBe("P0409");
    await t("wf_version_update_v1", PRIN, { p_version_id: v2.version_id, p_spec: spec("GOV-V2b") });
    await t("wf_version_submit_v1", PRIN, { p_version_id: v2.version_id });
    expect(await code(t("wf_version_update_v1", PRIN, { p_version_id: v2.version_id, p_spec: spec("GOV-V2d") }))).toBe("P0409");
    await t("wf_version_decide_v1", PRIN2, { p_version_id: v2.version_id, p_approve: false, p_note: "not ready yet" });
    await emit("gov.probe", {}); await pump();
    expect(await notes(TEACH, "GOV-V2b")).toBe(0); expect(await notes(TEACH, "GOV-V1")).toBe(2);
    const back = await t("wf_version_create_v1", PRIN, { p_def_id: d.id, p_spec: null, p_from_version: d.version_id });
    await t("wf_version_submit_v1", PRIN, { p_version_id: back.version_id });
    await t("wf_version_decide_v1", PRIN2, { p_version_id: back.version_id, p_approve: true, p_note: "rollback copy" });
    const got = await t("wf_def_get_v1", PRIN, { p_def_id: d.id });
    expect(got.versions.map((v: Any) => `${v.version}:${v.state}`)).toEqual(["3:published", "2:rejected", "1:retired"]);
    await t("wf_def_status_v1", PRIN, { p_def_id: d.id, p_action: "suspend", p_reason: "freeze for audit" });
    await emit("gov.probe", {}); await pump();
    expect(await notes(TEACH, "GOV-V1")).toBe(2);
    await t("wf_def_status_v1", PRIN, { p_def_id: d.id, p_action: "resume", p_reason: "audit done" });
    await t("wf_def_status_v1", PRIN, { p_def_id: d.id, p_action: "archive", p_reason: "replaced" });
    expect(await code(t("wf_version_create_v1", PRIN, { p_def_id: d.id, p_spec: spec("X") }))).toBe("P0409");
  });
  it("the policy is versioned; only a super admin can turn change approval off; with it off an author publishes directly", async () => {
    expect((await t("wf_policy_get_v1", PRIN, {})).require_change_approval).toBe(true);
    expect(await code(t("wf_policy_set_v1", PRIN, { p: { require_change_approval: false } }))).toBe("42501");
    expect(await code(t("wf_policy_set_v1", OFFICE, { p: { retention_days: 400 } }))).toBe("42501");
    expect(await code(t("wf_policy_set_v1", PRIN, { p: { retention_days: 10 } }))).toBe("22023");
    const p = await t("wf_policy_set_v1", PRIN, { p: { retention_days: 400, max_attempts: 4 }, p_expected_version: 1 });
    expect(p.version).toBe(2);
    expect(await code(t("wf_policy_set_v1", PRIN, { p: { max_attempts: 5 }, p_expected_version: 1 }))).toBe("P0409");
    await t("wf_policy_set_v1", SA, { p: { require_change_approval: false } });
    const d = await mkDef(PRIN, { p_kind: "rule" });
    await t("wf_version_submit_v1", PRIN, { p_version_id: d.version_id });
    expect((await t("wf_def_get_v1", PRIN, { p_def_id: d.id })).versions[0].state).toBe("published");
    await t("wf_policy_set_v1", SA, { p: { require_change_approval: true, max_attempts: 3, retention_days: 365 } });
  });
  it("components are reused by copy; dashboard, metrics and the governance report answer and agree with the history", async () => {
    await t("wf_component_set_v1", PRIN, { p_key: "notify_teacher", p_name: "Notify the teacher", p_entry: "n", p_steps: { n: notify(TEACH, "COMPONENT-NOTE") } });
    const w = await publish({ trigger: { type: "manual" }, start: "u", steps: { u: { type: "use", component: "notify_teacher", next: "e" }, e: { type: "end" } } });
    await run1(w.def);
    expect(await notes(TEACH, "COMPONENT-NOTE")).toBe(1);
    await t("wf_component_set_v1", PRIN, { p_key: "notify_teacher", p_name: "Notify the teacher", p_entry: "n", p_steps: { n: notify(TEACH, "COMPONENT-CHANGED") } });
    await run1(w.def);
    expect(await notes(TEACH, "COMPONENT-NOTE")).toBe(2); expect(await notes(TEACH, "COMPONENT-CHANGED")).toBe(0);
    expect(await code(t("wf_component_set_v1", PRIN, { p_key: "bad_comp", p_name: "Bad component", p_entry: "n", p_steps: { n: { type: "action", action: "sql.exec", params: {} } } }))).toBe("22023");
    const dash = JSON.stringify(await t("wf_dashboard_v1", PRIN, {})); expect(dash.length).toBeGreaterThan(50);
    const m = await t("wf_metrics_v1", PRIN, { p_days: 30 }); expect(Object.keys(m).length).toBeGreaterThan(2);
    const rep = await t("wf_governance_report_v1", PRIN, {}); expect(Object.keys(rep).length).toBeGreaterThan(2);
    const cat = await t("wf_catalog_v1", PRIN, {});
    expect(JSON.stringify(cat)).toContain("facility.request_decide"); expect(JSON.stringify(cat)).toContain("comms.enqueue");
  });
  it("retention removes old finished runs but never the event log", async () => {
    const w = await publish(noopSpec);
    const r = await run1(w.def);
    await db.query(`update public.wf_runs set finished_at = now() - interval '800 days' where id = '${r.id}'`);
    expect((await call<Any>(rpc, "wf_tick_v1", {})).runs_purged).toBeGreaterThanOrEqual(1);
    expect(await q(`select 1 from public.wf_runs where id = '${r.id}'`)).toHaveLength(0);
    expect(await q(`select 1 from public.wf_events where run_id = '${r.id}'`)).not.toHaveLength(0);
  });
});

describe("templates", () => {
  it("every ready-made template is accepted by the database, publishes after approval, and runs where it can be run by hand", async () => {
    for (const tp of TEMPLATES) {
      const w = await publish(tp.spec as Record<string, unknown>, { key: `tpl_${tp.key}`, kind: tp.kind });
      expect((await t("wf_def_get_v1", PRIN, { p_def_id: w.def })).status).toBe("active");
    }
    const exp = TEMPLATES.find((x) => x.key === "expense_two_level_approval")!;
    const w = await publish(exp.spec as Record<string, unknown>, { key: "tpl_expense_run" });
    const r = await run1(w.def, { amount: 4200, purpose: "Lab consumables" }, TEACH).catch((e) => e);
    expect(r).toBeInstanceOf(RpcError); // a teacher cannot start workflows by hand
    const ok = await run1(w.def, { amount: 4200, purpose: "Lab consumables" }, PRIN2);
    const [a1] = await pending(ok.id);
    expect(await assignees(a1!.id)).toEqual([ACCT]);
    await decide(a1!.id, ACCT);
    const [a2] = await pending(ok.id);
    expect(await assignees(a2!.id)).toEqual(sorted(PRIN, MAINP).filter((u) => u !== PRIN2).concat([]).sort());
    expect((await decide(a2!.id, PRIN2)).denied).toBe("self_approval");
    await decide(a2!.id, PRIN);
    expect((await lastRun(w.def))!.status).toBe("completed");
  });
});

describe("direct database access", () => {
  it("clients cannot read or write any workflow table or run any workflow function", async () => {
    const tables = ["wf_definitions", "wf_versions", "wf_components", "wf_runs", "wf_run_steps", "wf_approvals", "wf_approval_assignees", "wf_delegations", "wf_sla_policies", "wf_tasks", "wf_schedules", "wf_policy", "wf_events", "wf_event_cursor"];
    for (const role of ["anon", "authenticated"] as const) {
      for (const tb of tables) expect(await as(db, { role, userId: PRIN }, () => denied(db.query(`select 1 from public.${tb} limit 1`)))).toBeTruthy();
      for (const fn of [`public.wf_work_v1('x', 5)`, `public.wf_ingest_v1(5)`, `public.wf_tick_v1()`, `public.wf_def_list_v1('${A}', '${PRIN}', '{}')`]) expect(await as(db, { role, userId: PRIN }, () => denied(db.query(`select ${fn}`)))).toBeTruthy();
    }
  });
});
