/* Module 29 — Workflow Automation & Governance API client, types & pure validators */

export type StaffRole = "super_admin" | "principal" | "trustee" | "admin_staff" | "accountant" | "teacher";
export type WorkflowKind = "workflow" | "rule";
export type DefinitionStatus = "active" | "suspended" | "archived";
export type VersionState = "draft" | "submitted" | "published" | "retired" | "rejected";
export type RunStatus = "pending" | "waiting" | "completed" | "failed" | "cancelled" | "dead";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "cancelled";
export type TaskStatus = "open" | "in_progress" | "done" | "cancelled";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type SlaState = "ok" | "at_risk" | "breached";
export type TriggerType = "event" | "record_status" | "schedule" | "manual";
export type StepType = "action" | "condition" | "approval" | "parallel" | "task" | "wait" | "end" | "noop" | "use";
export type ConditionOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in" | "contains" | "exists";

export interface WorkflowActionMeta {
  module: string;
  owner_function?: string;
  as: "run_as" | "last_approver" | string;
  params: Record<string, string>;
}

export interface WorkflowCatalog {
  trigger_types: Array<{ type: TriggerType; fields: string[] }>;
  step_types: StepType[];
  operators: string[];
  actions: Record<string, WorkflowActionMeta>;
  approver_roles: StaffRole[];
  known_event_types: string[];
  limits: {
    steps: number;
    approval_levels: number;
    parallel_branches: number;
    max_attempts: number;
    wait_minutes: number;
    delegation_days: number;
    event_chain_depth: number;
  };
}

export interface WorkflowTemplate {
  key: string;
  name: string;
  description: string;
  kind: WorkflowKind;
  module: string;
  spec: WorkflowSpec;
}

export interface WorkflowTrigger {
  type: TriggerType;
  event_type?: string;
  status_field?: string;
  to?: string;
  filter?: Record<string, unknown>;
  kind?: "interval" | "daily" | "weekly";
  every_minutes?: number;
  at?: string;
  weekday?: number;
  roles?: StaffRole[];
}

export interface WorkflowApprovalLevel {
  approvers: { roles?: StaffRole[]; users?: string[] };
  mode?: "any" | "all";
  due_minutes?: number;
  sla?: string;
}

export interface WorkflowStep {
  type: StepType;
  next?: string | null;
  // action
  action?: string;
  params?: Record<string, unknown>;
  max_attempts?: number;
  on_error?: "fail" | "continue";
  // condition
  if?: Record<string, unknown>;
  then?: string | null;
  else?: string | null;
  // approval
  title?: string;
  subject?: Record<string, unknown>;
  chain?: WorkflowApprovalLevel[];
  on_approved?: string | null;
  on_rejected?: string | null;
  // parallel
  branches?: string[];
  join?: string | null;
  wait?: "all" | "any";
  // task
  description?: string;
  assignee?: { role?: StaffRole; user_id?: string };
  priority?: TaskPriority;
  due_minutes?: number;
  sla?: string;
  // wait
  minutes?: number;
  // end
  outcome?: "completed" | "rejected" | "failed";
  // use (reusable component)
  component?: string;
}

export interface WorkflowSpec {
  trigger: WorkflowTrigger;
  start: string;
  steps: Record<string, WorkflowStep>;
}

export interface WorkflowDefinition {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  kind: WorkflowKind;
  status: DefinitionStatus;
  campus_ids: string[];
  current_version_id?: string | null;
  current_version?: number | null;
  open_version?: { id: string; version: number; state: VersionState } | null;
  trigger?: WorkflowTrigger | null;
  runs_30d?: number;
  failed_30d?: number;
  created_by?: string;
  created_at: string;
  updated_at?: string;
  version_id?: string;
}

export interface WorkflowVersionSummary {
  id: string;
  version: number;
  state: VersionState;
  author: string;
  run_as_user: string;
  spec_hash?: string;
  submitted_at?: string | null;
  decided_by?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
  published_at?: string | null;
  created_at: string;
}

export interface WorkflowVersionDetail extends WorkflowVersionSummary {
  definition_id: string;
  spec: WorkflowSpec;
}

export interface WorkflowSchedule {
  id: string;
  definition_id: string;
  version_id: string;
  kind: "interval" | "daily" | "weekly";
  every_minutes?: number | null;
  at_time?: string | null;
  weekday?: number | null;
  active: boolean;
  last_fired_at?: string | null;
  next_fire_at?: string | null;
}

export interface WorkflowDefinitionDetail extends WorkflowDefinition {
  versions: WorkflowVersionSummary[];
  schedule?: WorkflowSchedule | null;
}

export interface WorkflowComponent {
  id?: string;
  key: string;
  name: string;
  entry: string;
  steps: Record<string, WorkflowStep>;
  updated_by?: string;
  updated_at?: string;
}

export interface WorkflowRun {
  id: string;
  definition_id: string;
  definition: string;
  version?: number;
  status: RunStatus;
  trigger_type: TriggerType;
  trigger_ref?: string | null;
  campus_id?: string | null;
  maker_user_id?: string | null;
  started_by?: string | null;
  run_as_user?: string | null;
  requeues: number;
  error?: string | null;
  started_at: string;
  finished_at?: string | null;
  outcome?: string | null;
  replayed?: boolean;
}

export interface WorkflowRunStep {
  id: string;
  step: string;
  token?: string;
  kind: string;
  status: string;
  attempt: number;
  max_attempts: number;
  error?: string | null;
  output?: Record<string, unknown> | null;
  next_attempt_at?: string | null;
  created_at: string;
  finished_at?: string | null;
}

export interface WorkflowApprovalAssignee {
  user_id: string;
  source?: string;
  status: string;
  decided_by?: string | null;
  on_behalf_of?: string | null;
  reason?: string | null;
  decided_at?: string | null;
}

export interface WorkflowApproval {
  id: string;
  run_id: string;
  title?: string;
  subject?: Record<string, unknown> | null;
  step: string;
  level: number;
  of: number;
  mode: "any" | "all";
  status: ApprovalStatus;
  campus_id?: string | null;
  maker_user_id?: string | null;
  due_at?: string | null;
  overdue?: boolean;
  escalation_level: number;
  decided_at?: string | null;
  decision_reason?: string | null;
  created_at?: string;
  assignees?: WorkflowApprovalAssignee[];
  can_decide?: boolean;
}

export interface WorkflowDelegation {
  id: string;
  delegator_user_id: string;
  delegate_user_id: string;
  campus_id?: string | null;
  starts_at: string;
  ends_at: string;
  reason: string;
  revoked_at?: string | null;
  created_at: string;
  active?: boolean;
}

export interface WorkflowTask {
  id: string;
  run_id?: string | null;
  step_row_id?: string | null;
  title: string;
  description?: string | null;
  assignee_user_id?: string | null;
  assignee_role?: StaffRole | null;
  campus_id?: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  sla_state?: SlaState | null;
  escalation_level?: number;
  due_at?: string | null;
  overdue?: boolean;
  completed_by?: string | null;
  completed_at?: string | null;
  completion_note?: string | null;
  created_at: string;
}

export interface WorkflowRunEvent {
  at: string;
  category: string;
  action: string;
  actor_user_id?: string | null;
  meta?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export interface WorkflowRunDetail extends WorkflowRun {
  context?: Record<string, unknown>;
  steps: WorkflowRunStep[];
  approvals: WorkflowApproval[];
  tasks: WorkflowTask[];
  events: WorkflowRunEvent[];
}

export interface WorkflowSlaPolicy {
  id?: string;
  key: string;
  name: string;
  applies_to: "approval" | "task";
  due_minutes: number;
  remind_before_minutes: number;
  escalate_after_minutes: number[];
  escalate_to_roles: StaffRole[];
  active: boolean;
  updated_at?: string;
}

export interface WorkflowPolicy {
  require_change_approval: boolean;
  retention_days: number;
  max_attempts: number;
  version: number;
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface WorkflowDashboard {
  runs_by_status: Partial<Record<RunStatus, number>>;
  active_workflows: number;
  pending_approvals: number;
  overdue_approvals: number;
  open_tasks: number;
  breached_tasks: number;
  dead_letters: number;
  recent_failures: WorkflowRun[];
}

export interface WorkflowMetrics {
  days: number;
  by_workflow: Array<{
    definition_id: string;
    key: string;
    runs: number;
    completed: number;
    failed: number;
    dead: number;
    avg_seconds: number | null;
    success_rate: number | null;
  }>;
  approvals: {
    total: number;
    approved: number;
    rejected: number;
    expired: number;
    pending: number;
    median_decision_minutes: number | null;
    escalated: number;
  };
  tasks: {
    created: number;
    completed: number;
    breached: number;
    open: number;
    median_completion_minutes: number | null;
  };
  steps: {
    total: number;
    failed: number;
    retried: number;
  };
}

export interface WorkflowEvent {
  id: string;
  at?: string;
  occurred_at?: string;
  category: string;
  action: string;
  actor_user_id?: string | null;
  actor_role?: string | null;
  definition_id?: string | null;
  version_id?: string | null;
  run_id?: string | null;
  ref_id?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
}

export interface WorkflowGovernanceReport {
  from: string;
  to: string;
  policy: WorkflowPolicy;
  definitions: Partial<Record<DefinitionStatus, number>>;
  changes: {
    published: number;
    rejected: number;
    submitted: number;
    self_approval_blocked: number;
  };
  approvals: {
    approved: number;
    rejected: number;
    expired: number;
    self_approval_blocked: number;
    not_eligible_blocked: number;
    delegated_decisions: number;
  };
  sla: {
    task_breaches: number;
    task_escalations: number;
    approval_escalations: number;
  };
  dead_letters: {
    entered: number;
    requeued: number;
    discarded: number;
  };
  admin_activity: Array<{
    actor_user_id: string;
    role: string | null;
    actions: number;
  }>;
  retention: {
    run_history_days: number;
    event_log: string;
  };
}

export class WorkflowApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: Array<{ path: string; message: string }>,
  ) {
    super(message);
    this.name = "WorkflowApiError";
  }
}

export function formatWorkflowError(err: unknown): string {
  if (err instanceof WorkflowApiError) {
    if (err.message === "self_approval") {
      return "Maker-checker restriction: you cannot approve or decide a workflow change or request that you authored or initiated.";
    }
    if (err.message === "not_an_approver") {
      return "You are not an assigned approver or active delegate for this approval step.";
    }
    if (err.message === "not_eligible") {
      return "Your current role, campus scope, or delegation eligibility no longer permits deciding this approval.";
    }
    if (err.status === 403) {
      return "Access restricted by school governance rules (M27 role or M28 campus scope).";
    }
    if (err.status === 404) {
      return "Record not found or outside your permitted campus scope.";
    }
    if (err.status === 409) {
      return "Conflict: this record was already closed, changed by another administrator, or has an open draft/version.";
    }
    if (err.issues && err.issues.length > 0) {
      return err.issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join("; ");
    }
    if (err.status === 422) {
      return "Validation failed: check step references, allowlisted action parameters, or required reason fields.";
    }
    return err.message || "Unable to complete workflow request.";
  }
  if (err instanceof Error) return err.message;
  return "Unexpected error communicating with the Workflow Governance service.";
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const code = typeof body?.error === "string" ? body.error : `http_${res.status}`;
    const msg = typeof body?.message === "string" ? body.message : code;
    const issues = Array.isArray(body?.issues)
      ? (body.issues as Array<{ path: string; message: string }>)
      : undefined;
    throw new WorkflowApiError(res.status, code, msg, issues);
  }
  return body as unknown as T;
}

const BASE = "/api/v1/workflow";

export const workflowApi = {
  // Catalog & templates
  getCatalog: () => req<WorkflowCatalog>(`${BASE}/catalog`),
  getTemplates: () => req<{ templates: WorkflowTemplate[] }>(`${BASE}/templates`),

  // Definitions & versions
  listDefinitions: (q?: { kind?: WorkflowKind; status?: DefinitionStatus; q?: string }) =>
    req<WorkflowDefinition[]>(`${BASE}/definitions${qs(q ?? {})}`),
  createDefinition: (body: {
    key: string;
    name: string;
    description?: string | null;
    kind: WorkflowKind;
    campus_ids: string[];
    spec: WorkflowSpec;
    run_as?: string;
  }) => req<WorkflowDefinition>(`${BASE}/definitions`, { method: "POST", body: JSON.stringify(body) }),
  getDefinition: (id: string) => req<WorkflowDefinitionDetail>(`${BASE}/definitions/${encodeURIComponent(id)}`),
  setDefinitionStatus: (id: string, body: { action: "suspend" | "resume" | "archive"; reason: string }) =>
    req<WorkflowDefinition>(`${BASE}/definitions/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  createVersion: (id: string, body: { spec?: WorkflowSpec; from_version?: string; run_as?: string }) =>
    req<{ version_id: string; version: number; state: VersionState }>(
      `${BASE}/definitions/${encodeURIComponent(id)}/versions`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  getVersion: (versionId: string) => req<WorkflowVersionDetail>(`${BASE}/versions/${encodeURIComponent(versionId)}`),
  updateVersion: (versionId: string, body: { spec: WorkflowSpec; run_as?: string }) =>
    req<{ version_id: string; version: number; state: VersionState; spec_hash: string }>(
      `${BASE}/versions/${encodeURIComponent(versionId)}`,
      { method: "PATCH", body: JSON.stringify(body) },
    ),
  submitVersion: (versionId: string) =>
    req<{ version_id: string; state: VersionState }>(`${BASE}/versions/${encodeURIComponent(versionId)}/submit`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  decideVersion: (versionId: string, body: { approve: boolean; note?: string | null }) =>
    req<{ version_id: string; state: VersionState }>(`${BASE}/versions/${encodeURIComponent(versionId)}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Reusable components
  listComponents: () => req<WorkflowComponent[]>(`${BASE}/components`),
  saveComponent: (body: { key: string; name: string; entry: string; steps: Record<string, WorkflowStep> }) =>
    req<WorkflowComponent>(`${BASE}/components`, { method: "POST", body: JSON.stringify(body) }),
  deleteComponent: (key: string) =>
    req<{ deleted: string }>(`${BASE}/components/${encodeURIComponent(key)}`, { method: "DELETE" }),

  // Runs & dead letters
  listRuns: (q?: {
    definition_id?: string;
    status?: RunStatus;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }) => req<{ items: WorkflowRun[]; total: number }>(`${BASE}/runs${qs(q ?? {})}`),
  startRun: (body: {
    definition_id: string;
    payload: Record<string, unknown>;
    campus_id?: string | null;
    idempotency_key?: string;
  }) => req<WorkflowRunDetail>(`${BASE}/runs`, { method: "POST", body: JSON.stringify(body) }),
  getRun: (id: string) => req<WorkflowRunDetail>(`${BASE}/runs/${encodeURIComponent(id)}`),
  cancelRun: (id: string, reason: string) =>
    req<WorkflowRun>(`${BASE}/runs/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  retryRun: (id: string, reason: string) =>
    req<WorkflowRun>(`${BASE}/runs/${encodeURIComponent(id)}/retry`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  discardRun: (id: string, reason: string) =>
    req<WorkflowRun>(`${BASE}/runs/${encodeURIComponent(id)}/discard`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  // Approvals & delegations
  listApprovals: (q?: { scope?: "mine" | "all"; status?: ApprovalStatus; run_id?: string }) =>
    req<WorkflowApproval[]>(`${BASE}/approvals${qs(q ?? {})}`),
  decideApproval: (id: string, body: { approve: boolean; reason?: string | null }) =>
    req<WorkflowApproval>(`${BASE}/approvals/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listDelegations: (q?: { scope?: "mine" | "all" }) =>
    req<WorkflowDelegation[]>(`${BASE}/delegations${qs(q ?? {})}`),
  createDelegation: (body: { delegate_id: string; ends_at: string; campus_id?: string | null; reason: string }) =>
    req<WorkflowDelegation>(`${BASE}/delegations`, { method: "POST", body: JSON.stringify(body) }),
  revokeDelegation: (id: string) =>
    req<WorkflowDelegation>(`${BASE}/delegations/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // Tasks & SLA
  listTasks: (q?: { scope?: "mine" | "all"; status?: TaskStatus; run_id?: string; overdue?: "true" | "false" }) =>
    req<WorkflowTask[]>(`${BASE}/tasks${qs(q ?? {})}`),
  createTask: (body: {
    title: string;
    description?: string;
    assignee_user_id?: string;
    assignee_role?: StaffRole;
    campus_id?: string;
    priority?: TaskPriority;
    due_minutes?: number;
    sla?: string;
  }) => req<WorkflowTask>(`${BASE}/tasks`, { method: "POST", body: JSON.stringify(body) }),
  updateTask: (id: string, body: { action: "start" | "complete" | "cancel"; note?: string | null }) =>
    req<WorkflowTask>(`${BASE}/tasks/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  reassignTask: (id: string, body: { user_id?: string | null; role?: StaffRole | null; reason: string }) =>
    req<WorkflowTask>(`${BASE}/tasks/${encodeURIComponent(id)}/reassign`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listSlaPolicies: () => req<WorkflowSlaPolicy[]>(`${BASE}/sla`),
  saveSlaPolicy: (body: {
    key: string;
    name: string;
    applies_to: "approval" | "task";
    due_minutes: number;
    remind_before: number;
    escalate_after: number[];
    escalate_to: StaffRole[];
    active: boolean;
  }) => req<WorkflowSlaPolicy>(`${BASE}/sla`, { method: "PUT", body: JSON.stringify(body) }),

  // Policy, dashboard, metrics, audit events, governance report
  getPolicy: () => req<WorkflowPolicy>(`${BASE}/policy`),
  updatePolicy: (body: {
    require_change_approval?: boolean;
    retention_days?: number;
    max_attempts?: number;
    expected_version?: number;
  }) => req<WorkflowPolicy>(`${BASE}/policy`, { method: "PUT", body: JSON.stringify(body) }),
  getDashboard: () => req<WorkflowDashboard>(`${BASE}/dashboard`),
  getMetrics: (days = 30) => req<WorkflowMetrics>(`${BASE}/metrics${qs({ days })}`),
  listEvents: (q?: {
    category?: string;
    action?: string;
    definition_id?: string;
    run_id?: string;
    actor_user_id?: string;
    from?: string;
    to?: string;
    limit?: number;
  }) => req<WorkflowEvent[]>(`${BASE}/events${qs(q ?? {})}`),
  getGovernanceReport: (q?: { from?: string; to?: string }) =>
    req<WorkflowGovernanceReport>(`${BASE}/governance-report${qs(q ?? {})}`),
};

/* ---------- Pure Client-Side Spec Validator (mirrors private.wf_spec_check) ---------- */

const STEP_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
const EVENT_TYPE_RE = /^[a-z][a-z_]*(\.[a-z_]+)*(\.\*)?$/;
const HHMM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const VALID_STEP_TYPES = new Set<StepType>([
  "action",
  "condition",
  "approval",
  "parallel",
  "task",
  "wait",
  "end",
  "noop",
  "use",
]);
const STAFF_ROLE_SET = new Set<string>(["super_admin", "principal", "trustee", "admin_staff", "accountant", "teacher"]);

export interface SpecValidationIssue {
  path: string;
  message: string;
}

export function validateWorkflowSpec(spec: WorkflowSpec, catalog?: WorkflowCatalog | null): SpecValidationIssue[] {
  const issues: SpecValidationIssue[] = [];
  if (!spec || typeof spec !== "object") {
    return [{ path: "spec", message: "Workflow specification must be a valid object." }];
  }

  const trigger = spec.trigger;
  if (!trigger || !["event", "record_status", "schedule", "manual"].includes(trigger.type)) {
    issues.push({ path: "trigger.type", message: "Trigger type must be event, record_status, schedule, or manual." });
  } else {
    if (trigger.type === "event" || trigger.type === "record_status") {
      if (!trigger.event_type || !EVENT_TYPE_RE.test(trigger.event_type)) {
        issues.push({
          path: "trigger.event_type",
          message: "Event type must look like fee.payment.received or fee.* (lowercase with dots).",
        });
      }
    }
    if (trigger.type === "record_status") {
      if (!trigger.status_field || !/^[a-z_]+$/.test(trigger.status_field)) {
        issues.push({ path: "trigger.status_field", message: "Status field must be lowercase letters/underscores." });
      }
      if (!trigger.to || String(trigger.to).trim().length === 0) {
        issues.push({ path: "trigger.to", message: "Target status value ('to') is required." });
      }
    }
    if (trigger.type === "schedule") {
      if (!trigger.kind || !["interval", "daily", "weekly"].includes(trigger.kind)) {
        issues.push({ path: "trigger.kind", message: "Schedule kind must be interval, daily, or weekly." });
      }
      if (trigger.kind === "interval") {
        const mins = Number(trigger.every_minutes ?? 0);
        if (!Number.isInteger(mins) || mins < 15 || mins > 43200) {
          issues.push({ path: "trigger.every_minutes", message: "Interval must be between 15 and 43,200 minutes." });
        }
      }
      if (trigger.kind === "daily" || trigger.kind === "weekly") {
        if (!trigger.at || !HHMM_RE.test(trigger.at)) {
          issues.push({ path: "trigger.at", message: "Schedule time must be HH:MM in 24-hour IST format." });
        }
      }
      if (trigger.kind === "weekly") {
        const wd = Number(trigger.weekday ?? 0);
        if (!Number.isInteger(wd) || wd < 1 || wd > 7) {
          issues.push({ path: "trigger.weekday", message: "Weekday must be 1 (Monday) through 7 (Sunday)." });
        }
      }
    }
  }

  const steps = spec.steps ?? {};
  const stepKeys = Object.keys(steps);
  const maxSteps = catalog?.limits.steps ?? 60;
  if (stepKeys.length < 1 || stepKeys.length > maxSteps) {
    issues.push({ path: "steps", message: `Workflow must have between 1 and ${maxSteps} steps.` });
  }
  if (!spec.start || !steps[spec.start]) {
    issues.push({ path: "start", message: "Start step must reference an existing step key." });
  }

  for (const [k, st] of Object.entries(steps)) {
    if (!STEP_KEY_RE.test(k)) {
      issues.push({
        path: `steps.${k}`,
        message: "Step key must start with a lowercase letter and use only lowercase letters, digits, or underscores.",
      });
    }
    if (!VALID_STEP_TYPES.has(st.type)) {
      issues.push({ path: `steps.${k}.type`, message: `Unsupported step type "${String(st.type)}".` });
      continue;
    }

    for (const refKey of ["next", "then", "else", "on_approved", "on_rejected", "join"] as const) {
      const target = st[refKey];
      if (typeof target === "string" && target.length > 0 && !steps[target]) {
        issues.push({ path: `steps.${k}.${refKey}`, message: `References missing step "${target}".` });
      }
    }

    if (st.type === "action") {
      if (!st.action) {
        issues.push({ path: `steps.${k}.action`, message: "Select an approved action from the backend catalogue." });
      } else if (catalog?.actions) {
        const meta = catalog.actions[st.action];
        if (!meta) {
          issues.push({ path: `steps.${k}.action`, message: `Action "${st.action}" is not on the backend allowlist.` });
        } else {
          const provided = st.params ?? {};
          for (const pName of Object.keys(provided)) {
            if (!(pName in meta.params)) {
              issues.push({ path: `steps.${k}.params.${pName}`, message: `Parameter "${pName}" is not allowed for ${st.action}.` });
            }
          }
          for (const [pName, pSpec] of Object.entries(meta.params)) {
            if (pSpec.endsWith("!") && (provided[pName] === undefined || provided[pName] === "")) {
              issues.push({ path: `steps.${k}.params.${pName}`, message: `Required parameter "${pName}" is missing.` });
            }
          }
        }
      }
      if (st.max_attempts !== undefined && (st.max_attempts < 1 || st.max_attempts > 10)) {
        issues.push({ path: `steps.${k}.max_attempts`, message: "max_attempts must be between 1 and 10." });
      }
    } else if (st.type === "condition") {
      if (!st.if || typeof st.if !== "object" || Object.keys(st.if).length === 0) {
        issues.push({ path: `steps.${k}.if`, message: "Condition step requires an 'if' rule." });
      }
      if (st.then === undefined || st.else === undefined) {
        issues.push({ path: `steps.${k}`, message: "Condition step must define both 'then' and 'else' targets (or null)." });
      }
    } else if (st.type === "approval") {
      const chain = st.chain ?? [];
      if (chain.length < 1 || chain.length > (catalog?.limits.approval_levels ?? 5)) {
        issues.push({ path: `steps.${k}.chain`, message: "Approval step requires 1 to 5 approval levels." });
      }
      chain.forEach((lvl, idx) => {
        const roleCount = lvl.approvers?.roles?.length ?? 0;
        const userCount = lvl.approvers?.users?.length ?? 0;
        if (roleCount + userCount === 0) {
          issues.push({ path: `steps.${k}.chain[${idx}]`, message: `Level ${idx + 1} needs at least one approver role or user.` });
        }
        for (const r of lvl.approvers?.roles ?? []) {
          if (!STAFF_ROLE_SET.has(r)) {
            issues.push({ path: `steps.${k}.chain[${idx}]`, message: `Role "${r}" cannot approve workflows.` });
          }
        }
        const due = lvl.due_minutes ?? 1440;
        if (due < 5 || due > 43200) {
          issues.push({ path: `steps.${k}.chain[${idx}].due_minutes`, message: "due_minutes must be 5 to 43,200." });
        }
      });
      if (st.on_approved === undefined || st.on_rejected === undefined) {
        issues.push({ path: `steps.${k}`, message: "Approval step must define 'on_approved' and 'on_rejected' targets." });
      }
    } else if (st.type === "parallel") {
      const branches = st.branches ?? [];
      if (branches.length < 2 || branches.length > (catalog?.limits.parallel_branches ?? 8)) {
        issues.push({ path: `steps.${k}.branches`, message: "Parallel step requires 2 to 8 branch steps." });
      }
      for (const b of branches) {
        if (!steps[b]) {
          issues.push({ path: `steps.${k}.branches`, message: `Branch step "${b}" does not exist.` });
        }
      }
      if (st.join === undefined) {
        issues.push({ path: `steps.${k}.join`, message: "Parallel step requires a 'join' target (or null)." });
      }
    } else if (st.type === "task") {
      if (!st.title || st.title.trim().length < 3) {
        issues.push({ path: `steps.${k}.title`, message: "Task title must be at least 3 characters." });
      }
      if (!st.assignee?.role && !st.assignee?.user_id) {
        issues.push({ path: `steps.${k}.assignee`, message: "Task step requires an assignee role or user UUID." });
      }
    } else if (st.type === "wait") {
      const m = Number(st.minutes ?? 0);
      if (!Number.isInteger(m) || m < 1 || m > 43200) {
        issues.push({ path: `steps.${k}.minutes`, message: "Wait step must be between 1 and 43,200 minutes." });
      }
    } else if (st.type === "use") {
      if (!st.component || st.component.trim().length < 3) {
        issues.push({ path: `steps.${k}.component`, message: "Component step requires a reusable component key." });
      }
    }
  }

  return issues;
}

/* ---------- Formatting & Safe Export Helpers ---------- */

export function formatIstDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function formatDurationMinutes(minutes?: number | null): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return "—";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hrs = minutes / 60;
  if (hrs < 48) return `${hrs.toFixed(1)}h`;
  return `${(hrs / 24).toFixed(1)}d`;
}

export function shortId(id?: string | null): string {
  if (!id) return "—";
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.map(escapeCsvCell).join(","))];
  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ADAPTER_VERIFICATION_STATUS: Record<string, { label: string; verified: boolean }> = {
  "notify.in_app": { label: "M18 In-App · Verified", verified: true },
  "comms.enqueue": { label: "M18 Outbox · Requires School Templates", verified: true },
  "task.create": { label: "M29 Tasks · Verified", verified: true },
  "event.emit": { label: "Domain Events (wf.*) · Verified", verified: true },
  "facility.request_decide": { label: "M23 Facilities · Verified E2E", verified: true },
  "reception.visit_decide": { label: "M21 Reception · Built (Unverified Seeded)", verified: false },
  "family.leave_decide": { label: "M4 Family · Built (Unverified Seeded)", verified: false },
  "procurement.indent_decide": { label: "M17 Procurement · Built (Unverified Seeded)", verified: false },
  "inventory.adjustment_decide": { label: "M17 Inventory · Built (Unverified Seeded)", verified: false },
};
