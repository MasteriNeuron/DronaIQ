import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Rpc } from "@/lib/db/rpc";

vi.mock("server-only", () => ({}));
import { createWorkflowService } from "@/lib/modules/workflow/service";
import * as s from "@/lib/modules/workflow/schemas";
import { TEMPLATES } from "@/lib/modules/workflow/templates";

const U1 = "11111111-1111-4111-8111-111111111111", U2 = "22222222-2222-4222-8222-222222222222", T = "33333333-3333-4333-8333-333333333333", D = "44444444-4444-4444-8444-444444444444";
const actor = { tenantId: T, userId: U1 };
const calls: { fn: string; args: Record<string, unknown> }[] = [];
let reply: unknown = { ok: true };
const svc = () => createWorkflowService({ async rpc(fn, args) { calls.push({ fn, args: args ?? {} }); return { data: reply, error: null }; } } as Rpc);
const spec = { trigger: { type: "manual" }, start: "s1", steps: { s1: { type: "noop" } } };

beforeEach(() => { calls.length = 0; reply = { ok: true }; });

describe("M29 service: shapes in, database functions out", () => {
  it("takes the school and the person from the session, never from the body", async () => {
    await svc().createDefinition(actor, { key: "fee_alert", name: "Fee alert", spec });
    expect(calls[0]).toMatchObject({ fn: "wf_def_create_v1", args: { p_tenant_id: T, p_actor_id: U1, p_key: "fee_alert", p_run_as: null, p_kind: "workflow" } });
    await expect(svc().createDefinition(actor, { key: "fee_alert", name: "Fee alert", spec, tenant_id: D })).rejects.toThrow();
    await expect(svc().createDefinition(actor, { key: "fee_alert", name: "Fee alert", spec, actor_id: U2 })).rejects.toThrow();
    await expect(svc().startRun(actor, { definition_id: D, payload: {}, user_id: U2 })).rejects.toThrow();
  });
  it("rejects malformed definitions, keys, versions and decisions before the database", async () => {
    await expect(svc().createDefinition(actor, { key: "Bad Key", name: "Fee alert", spec })).rejects.toThrow();
    await expect(svc().createDefinition(actor, { key: "fee_alert", name: "x", spec })).rejects.toThrow();
    await expect(svc().createDefinition(actor, { key: "fee_alert", name: "Fee alert", spec: "select 1" })).rejects.toThrow();
    await expect(svc().createVersion(actor, D, {})).rejects.toThrow();
    await expect(svc().createVersion(actor, D, { spec, from_version: D })).rejects.toThrow();
    await svc().createVersion(actor, D, { from_version: D });
    expect(calls[0]!.args).toMatchObject({ p_from_version: D, p_spec: null });
    await expect(svc().decideApproval(actor, D, { approve: false })).rejects.toThrow();
    await expect(svc().decideApproval(actor, D, { approve: false, reason: "no" })).rejects.toThrow();
    await svc().decideApproval(actor, D, { approve: false, reason: "over budget" });
    expect(calls.at(-1)!.args).toMatchObject({ p_approve: false, p_reason: "over budget" });
    await expect(svc().setDefinitionStatus(actor, D, { action: "delete", reason: "gone" })).rejects.toThrow();
  });
  it("a decision the database refused on purpose becomes a 403, not a success", async () => {
    reply = { denied: "self_approval" };
    await expect(svc().decideApproval(actor, D, { approve: true })).rejects.toMatchObject({ status: 403 });
    await expect(svc().decideVersion(actor, D, { approve: true })).rejects.toMatchObject({ status: 403 });
    reply = { id: D, status: "approved" };
    await expect(svc().decideApproval(actor, D, { approve: true })).resolves.toMatchObject({ status: "approved" });
  });
  it("tasks, delegations, SLA and policy pass only valid values", async () => {
    await expect(svc().reassignTask(actor, D, { reason: "cover" })).rejects.toThrow();
    await expect(svc().reassignTask(actor, D, { role: "parent", reason: "cover" })).rejects.toThrow();
    await svc().reassignTask(actor, D, { user_id: U2, reason: "cover" });
    expect(calls[0]!.args).toMatchObject({ p_user_id: U2, p_role: null });
    await expect(svc().createDelegation(actor, { delegate_id: U2, ends_at: "next week", reason: "leave" })).rejects.toThrow();
    await expect(svc().setSla(actor, { key: "q", name: "Quick", applies_to: "task", due_minutes: 30, escalate_after: [], escalate_to: ["principal"] })).rejects.toThrow();
    await expect(svc().setPolicy(actor, { retention_days: 10 })).rejects.toThrow();
    await svc().setPolicy(actor, { retention_days: 400, expected_version: 2 });
    expect(calls.at(-1)).toMatchObject({ fn: "wf_policy_set_v1", args: { p: { retention_days: 400 }, p_expected_version: 2 } });
  });
  it("the engine entry points take no person and no school", async () => {
    await svc().ingest(); await svc().work("cron-x"); await svc().tick();
    expect(calls.map((c) => c.fn)).toEqual(["wf_ingest_v1", "wf_work_v1", "wf_tick_v1"]);
    for (const c of calls) expect(Object.keys(c.args).every((k) => !["p_tenant_id", "p_actor_id"].includes(k))).toBe(true);
  });
  it("query strings are validated and unknown filters are refused", () => {
    expect(s.runQuery.parse({ status: "dead", limit: "20" })).toEqual({ status: "dead", limit: 20 });
    expect(() => s.runQuery.parse({ status: "dead", tenant_id: T })).toThrow();
    expect(() => s.taskQuery.parse({ scope: "everyone" })).toThrow();
  });
  it("templates are unique, named, and carry no actions outside the allowlist", () => {
    const keys = TEMPLATES.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    const allowed = new Set(["notify.in_app", "comms.enqueue", "task.create", "event.emit", "facility.request_decide", "reception.visit_decide", "family.leave_decide", "procurement.indent_decide", "inventory.adjustment_decide"]);
    for (const t of TEMPLATES) {
      expect(s.defCreate.safeParse({ key: t.key, name: t.name, kind: t.kind, spec: t.spec }).success).toBe(true);
      for (const st of Object.values((t.spec as { steps: Record<string, { action?: string }> }).steps)) if (st.action) expect(allowed.has(st.action)).toBe(true);
    }
  });
});
