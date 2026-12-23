import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";

/**
 * Module 29 over the database functions. The database is the authority: who may build, who may approve (never the maker), campus
 * cover, the action allowlist, immutability. This layer validates shapes, takes the school and the person from the session (never
 * from a body) and turns a refused decision into HTTP 403. It never runs a step itself; the engine lives in the database.
 */
export interface WorkflowActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
const str = (v: unknown) => (v === undefined ? undefined : String(v));
/** A decision the database refused on purpose (self approval, not an approver, not eligible) is returned as data so its security log survives: it is a 403 here. */
const allowed = <T>(r: T): T => {
  if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", String((r as J).denied));
  return r;
};

export function createWorkflowService(db: Rpc) {
  const a = (x: WorkflowActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  const r = <T = J>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);
  const api = {
    catalog: (x: WorkflowActor) => r("wf_catalog_v1", a(x)),
    // definitions and versions
    createDefinition: (x: WorkflowActor, b: unknown) => { const v = parse(s.defCreate, b); return r("wf_def_create_v1", { ...a(x), p_key: v.key, p_name: v.name, p_description: v.description ?? null, p_kind: v.kind, p_campus_ids: v.campus_ids, p_spec: v.spec, p_run_as: v.run_as ?? null }); },
    definitions: (x: WorkflowActor, q: unknown) => r("wf_def_list_v1", { ...a(x), p: parse(s.defQuery, q) }),
    definition: (x: WorkflowActor, id: string) => r("wf_def_get_v1", { ...a(x), p_def_id: id }),
    setDefinitionStatus: (x: WorkflowActor, id: string, b: unknown) => { const v = parse(s.defStatus, b); return r("wf_def_status_v1", { ...a(x), p_def_id: id, p_action: v.action, p_reason: v.reason }); },
    createVersion: (x: WorkflowActor, id: string, b: unknown) => { const v = parse(s.versionCreate, b); return r("wf_version_create_v1", { ...a(x), p_def_id: id, p_spec: v.spec ?? null, p_run_as: v.run_as ?? null, p_from_version: v.from_version ?? null }); },
    version: (x: WorkflowActor, id: string) => r("wf_version_get_v1", { ...a(x), p_version_id: id }),
    updateVersion: (x: WorkflowActor, id: string, b: unknown) => { const v = parse(s.versionUpdate, b); return r("wf_version_update_v1", { ...a(x), p_version_id: id, p_spec: v.spec, p_run_as: v.run_as ?? null }); },
    submitVersion: (x: WorkflowActor, id: string) => r("wf_version_submit_v1", { ...a(x), p_version_id: id }),
    decideVersion: async (x: WorkflowActor, id: string, b: unknown) => { const v = parse(s.versionDecision, b); return allowed(await r("wf_version_decide_v1", { ...a(x), p_version_id: id, p_approve: v.approve, p_note: v.note ?? null })); },
    components: (x: WorkflowActor) => r("wf_component_list_v1", a(x)),
    setComponent: (x: WorkflowActor, b: unknown) => { const v = parse(s.componentSet, b); return r("wf_component_set_v1", { ...a(x), p_key: v.key, p_name: v.name, p_entry: v.entry, p_steps: v.steps }); },
    deleteComponent: (x: WorkflowActor, key: string) => r("wf_component_delete_v1", { ...a(x), p_key: key }),
    // runs and monitoring
    startRun: (x: WorkflowActor, b: unknown) => { const v = parse(s.runStart, b); return r("wf_run_start_v1", { ...a(x), p_def_id: v.definition_id, p_payload: v.payload, p_campus_id: v.campus_id ?? null, p_idempotency_key: v.idempotency_key ?? null }); },
    runs: (x: WorkflowActor, q: unknown) => r("wf_run_list_v1", { ...a(x), p: parse(s.runQuery, q) }),
    run: (x: WorkflowActor, id: string) => r("wf_run_get_v1", { ...a(x), p_run_id: id }),
    cancelRun: (x: WorkflowActor, id: string, b: unknown) => r("wf_run_cancel_v1", { ...a(x), p_run_id: id, p_reason: parse(s.reasonBody, b).reason }),
    retryRun: (x: WorkflowActor, id: string, b: unknown) => r("wf_run_retry_v1", { ...a(x), p_run_id: id, p_reason: parse(s.reasonBody, b).reason }),
    discardDeadRun: (x: WorkflowActor, id: string, b: unknown) => r("wf_dead_discard_v1", { ...a(x), p_run_id: id, p_reason: parse(s.reasonBody, b).reason }),
    dashboard: (x: WorkflowActor) => r("wf_dashboard_v1", a(x)),
    metrics: (x: WorkflowActor, q: unknown) => r("wf_metrics_v1", { ...a(x), p_days: parse(s.metricsQuery, q).days ?? 30 }),
    events: (x: WorkflowActor, q: unknown) => r("wf_events_list_v1", { ...a(x), p: parse(s.eventsQuery, q) }),
    governanceReport: (x: WorkflowActor, q: unknown) => r("wf_governance_report_v1", { ...a(x), p: parse(s.reportQuery, q) }),
    // approvals and delegation
    approvals: (x: WorkflowActor, q: unknown) => r("wf_approval_list_v1", { ...a(x), p: parse(s.approvalQuery, q) }),
    decideApproval: async (x: WorkflowActor, id: string, b: unknown) => { const v = parse(s.approvalDecision, b); return allowed(await r("wf_approval_decide_v1", { ...a(x), p_approval_id: id, p_approve: v.approve, p_reason: v.reason ?? null })); },
    createDelegation: (x: WorkflowActor, b: unknown) => { const v = parse(s.delegationCreate, b); return r("wf_delegation_create_v1", { ...a(x), p_delegate_id: v.delegate_id, p_ends_at: v.ends_at, p_campus_id: v.campus_id ?? null, p_reason: v.reason }); },
    delegations: (x: WorkflowActor, q: unknown) => r("wf_delegation_list_v1", { ...a(x), p: parse(s.scopeQuery, q) }),
    revokeDelegation: (x: WorkflowActor, id: string) => r("wf_delegation_revoke_v1", { ...a(x), p_delegation_id: id }),
    // tasks and SLA
    createTask: (x: WorkflowActor, b: unknown) => r("wf_task_create_v1", { ...a(x), p: parse(s.taskCreate, b) }),
    tasks: (x: WorkflowActor, q: unknown) => r("wf_task_list_v1", { ...a(x), p: parse(s.taskQuery, q) }),
    updateTask: (x: WorkflowActor, id: string, b: unknown) => { const v = parse(s.taskAction, b); return r("wf_task_update_v1", { ...a(x), p_task_id: id, p_action: v.action, p_note: v.note ?? null }); },
    reassignTask: (x: WorkflowActor, id: string, b: unknown) => { const v = parse(s.taskReassign, b); return r("wf_task_reassign_v1", { ...a(x), p_task_id: id, p_user_id: v.user_id ?? null, p_role: v.role ?? null, p_reason: v.reason }); },
    setSla: (x: WorkflowActor, b: unknown) => { const v = parse(s.slaSet, b); return r("wf_sla_set_v1", { ...a(x), p_key: v.key, p_name: v.name, p_applies_to: v.applies_to, p_due_minutes: v.due_minutes, p_remind_before: v.remind_before, p_escalate_after: v.escalate_after, p_escalate_to: v.escalate_to, p_active: v.active }); },
    slaPolicies: (x: WorkflowActor) => r("wf_sla_list_v1", a(x)),
    // governance policy
    policy: (x: WorkflowActor) => r("wf_policy_get_v1", a(x)),
    setPolicy: (x: WorkflowActor, b: unknown) => { const { expected_version, ...p } = parse(s.policyBody, b); return r("wf_policy_set_v1", { ...a(x), p, p_expected_version: expected_version ?? null }); },
    // the engine, called only by the scheduler with the service role (no person, no browser input)
    ingest: (limit = 500) => r("wf_ingest_v1", { p_limit: limit }),
    work: (worker: string, limit = 50) => r("wf_work_v1", { p_worker: str(worker) ?? "cron", p_limit: limit }),
    tick: () => r("wf_tick_v1", {}),
  };
  // validation errors must surface as a rejected promise like every other failure, never as a synchronous throw
  return Object.fromEntries(Object.entries(api).map(([k, f]) => [k, async (...x: unknown[]) => (f as (...a: unknown[]) => unknown)(...x)])) as unknown as { [K in keyof typeof api]: (...a: Parameters<(typeof api)[K]>) => Promise<Awaited<ReturnType<(typeof api)[K]>>> };
}
export type WorkflowService = ReturnType<typeof createWorkflowService>;
