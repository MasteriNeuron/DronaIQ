import { z } from "zod";

const uuid = z.string().uuid();
const reason = z.string().trim().min(3).max(300);
const note = z.string().trim().max(300).nullish();
export const MANAGED_ROLES = ["principal", "admin_staff", "accountant", "teacher", "parent", "student"] as const;
export const EXTRA_ROLES = ["teacher", "parent", "student"] as const;

export const memberQuery = z.object({
  role: z.string().max(30).optional(), status: z.enum(["invited", "active", "suspended"]).optional(), campus_id: uuid.optional(),
  q: z.string().trim().max(80).optional(), inactive_days: z.coerce.number().int().min(1).max(730).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(), offset: z.coerce.number().int().min(0).max(100000).optional(),
}).strict();
export const statusBody = z.object({ action: z.enum(["suspend", "reactivate", "terminate", "reinstate"]), reason }).strict();
export const roleBody = z.object({ role: z.enum(MANAGED_ROLES), designation: z.string().regex(/^[a-z][a-z_]{1,39}$/).nullish(), reason, expected_role: z.string().max(30).optional() }).strict();
export const extraRoleBody = z.object({ role: z.enum(EXTRA_ROLES), ends_at: z.string().datetime().nullish(), reason }).strict();
export const extraRoleRemove = z.object({ role: z.enum(EXTRA_ROLES), reason }).strict();
export const scopeSetBody = z.object({ campus_id: uuid.nullable(), designation: z.string().max(60).nullish(), reason }).strict();
export const scopeClearBody = z.object({ campus_id: uuid, reason }).strict();
export const requestCreate = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("extra_role"), role: z.enum(EXTRA_ROLES), reason }).strict(),
  z.object({ kind: z.literal("campus_scope"), campus_id: uuid, reason }).strict(),
  z.object({ kind: z.literal("permission"), permission: z.string().min(3).max(60), days: z.number().int().min(1).max(90).default(7), reason }).strict(),
]);
export const requestQuery = z.object({ status: z.enum(["pending", "approved", "rejected", "cancelled", "expired"]).optional(), mine: z.enum(["true", "false"]).optional() }).strict();
export const decisionBody = z.object({ approve: z.boolean(), note }).strict();
export const grantCreate = z.object({ membership_id: uuid, permission: z.string().min(3).max(60), days: z.number().int().min(1).max(90), reason }).strict();
export const grantRevoke = z.object({ reason }).strict();
export const grantQuery = z.object({ membership_id: uuid.optional() }).strict();
export const policyBody = z.object({
  mfa_required_roles: z.array(z.string().max(30)).max(8).optional(), inactive_days: z.number().int().min(14).max(730).optional(),
  max_grant_days: z.number().int().min(1).max(90).optional(), review_interval_days: z.number().int().min(30).max(730).optional(), expected_version: z.number().int().optional(),
}).strict();
export const reviewStart = z.object({ title: z.string().trim().min(3).max(120) }).strict();
export const reviewDecide = z.object({ decision: z.enum(["keep", "suspend"]), note }).strict();
export const eventsQuery = z.object({
  category: z.string().max(30).optional(), action: z.string().max(60).optional(), target_user_id: uuid.optional(),
  from: z.string().datetime().optional(), to: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(500).optional(),
}).strict();
export const inactiveQuery = z.object({ days: z.coerce.number().int().min(1).max(730).optional() }).strict();
export const securityEvent = z.object({ action: z.enum(["security.mfa_required", "security.access_denied", "security.suspended_access_attempt", "security.sign_in_anomaly"]), meta: z.record(z.string(), z.string().max(120)).default({}) }).strict();
