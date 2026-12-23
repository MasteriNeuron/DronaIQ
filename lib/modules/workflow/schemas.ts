import { z } from "zod";

const uuid = z.string().uuid();
const reason = z.string().trim().min(3).max(300);
const note = z.string().trim().max(300).nullish();
const key = z.string().regex(/^[a-z][a-z0-9_]{2,59}$/, "lowercase letters, digits and underscores");
const stepKey = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
/** The shape of a definition is checked by the database (fixed step types, allowlisted actions, no code); here it only has to be a bounded object. */
const spec = z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 100_000, "definition too large");

export const STAFF_ROLES = ["super_admin", "principal", "trustee", "admin_staff", "accountant", "teacher"] as const;
export const KINDS = ["workflow", "rule"] as const;

export const defCreate = z.object({
  key, name: z.string().trim().min(3).max(120), description: z.string().trim().max(500).nullish(), kind: z.enum(KINDS).default("workflow"),
  campus_ids: z.array(uuid).max(20).default([]), spec, run_as: uuid.optional(),
}).strict();
export const defQuery = z.object({ kind: z.enum(KINDS).optional(), status: z.enum(["active", "suspended", "archived"]).optional(), q: z.string().trim().max(80).optional() }).strict();
export const defStatus = z.object({ action: z.enum(["suspend", "resume", "archive"]), reason }).strict();
export const versionCreate = z.object({ spec: spec.nullish(), run_as: uuid.optional(), from_version: uuid.optional() }).strict()
  .refine((v) => Boolean(v.spec) !== Boolean(v.from_version), "send either spec or from_version (a rollback copy)");
export const versionUpdate = z.object({ spec, run_as: uuid.optional() }).strict();
export const versionDecision = z.object({ approve: z.boolean(), note }).strict();
export const componentSet = z.object({ key, name: z.string().trim().min(3).max(120), entry: stepKey, steps: z.record(stepKey, z.unknown()).refine((v) => Object.keys(v).length >= 1 && Object.keys(v).length <= 30) }).strict();

export const runStart = z.object({ definition_id: uuid, payload: z.record(z.string(), z.unknown()).default({}), campus_id: uuid.nullish(), idempotency_key: z.string().trim().min(8).max(100).optional() }).strict();
export const runQuery = z.object({
  definition_id: uuid.optional(), status: z.enum(["pending", "waiting", "completed", "failed", "cancelled", "dead"]).optional(),
  from: z.string().datetime().optional(), to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(), offset: z.coerce.number().int().min(0).max(100000).optional(),
}).strict();
export const reasonBody = z.object({ reason }).strict();

export const approvalQuery = z.object({ scope: z.enum(["mine", "all"]).optional(), status: z.enum(["pending", "approved", "rejected", "expired", "cancelled"]).optional(), run_id: uuid.optional() }).strict();
export const approvalDecision = z.object({ approve: z.boolean(), reason: z.string().trim().max(500).nullish() }).strict()
  .refine((v) => v.approve || (v.reason?.length ?? 0) >= 3, { message: "a reason of at least 3 characters is needed to reject", path: ["reason"] });

export const delegationCreate = z.object({ delegate_id: uuid, ends_at: z.string().datetime(), campus_id: uuid.nullish(), reason }).strict();
export const scopeQuery = z.object({ scope: z.enum(["mine", "all"]).optional() }).strict();

export const taskCreate = z.object({
  title: z.string().trim().min(3).max(200), description: z.string().trim().max(2000).optional(), assignee_user_id: uuid.optional(),
  assignee_role: z.enum(STAFF_ROLES).optional(), campus_id: uuid.optional(), priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  due_minutes: z.number().int().min(5).max(525_600).optional(), sla: key.optional(),
}).strict();
export const taskQuery = z.object({ scope: z.enum(["mine", "all"]).optional(), status: z.enum(["open", "in_progress", "done", "cancelled"]).optional(), run_id: uuid.optional(), overdue: z.enum(["true", "false"]).optional() }).strict();
export const taskAction = z.object({ action: z.enum(["start", "complete", "cancel"]), note }).strict();
export const taskReassign = z.object({ user_id: uuid.nullish(), role: z.enum(STAFF_ROLES).nullish(), reason }).strict()
  .refine((v) => Boolean(v.user_id) || Boolean(v.role), "name a person or a role");

export const slaSet = z.object({
  key, name: z.string().trim().min(3).max(120), applies_to: z.enum(["approval", "task"]), due_minutes: z.number().int().min(5).max(525_600),
  remind_before: z.number().int().min(0).max(43_200).default(60), escalate_after: z.array(z.number().int().min(0).max(43_200)).min(1).max(3),
  escalate_to: z.array(z.enum(STAFF_ROLES)).min(1).max(3), active: z.boolean().default(true),
}).strict();

export const policyBody = z.object({
  require_change_approval: z.boolean().optional(), retention_days: z.number().int().min(90).max(3650).optional(),
  max_attempts: z.number().int().min(1).max(10).optional(), expected_version: z.number().int().optional(),
}).strict();
export const eventsQuery = z.object({
  category: z.string().max(30).optional(), action: z.string().max(60).optional(), definition_id: uuid.optional(), run_id: uuid.optional(),
  actor_user_id: uuid.optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(500).optional(),
}).strict();
export const metricsQuery = z.object({ days: z.coerce.number().int().min(1).max(365).optional() }).strict();
export const reportQuery = z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional() }).strict();
