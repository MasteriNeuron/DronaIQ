import { call, type Rpc } from "@/lib/db/rpc";
import { PERMISSIONS } from "@/lib/auth/rbac";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";

/**
 * Module 27 over the database functions. The database is the authority (rank, campus cover, self-change, separation of duties, last
 * administrator); this layer only validates shapes, rejects permission names that are not in the catalogue, and maps names.
 * It never sees or returns credentials, tokens or sessions: the sign-in provider keeps those.
 */
export interface IamActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
const known = (p: string) => { if (!(PERMISSIONS as readonly string[]).includes(p)) throw new ApiError(422, "invalid_value"); };

export function createIamService(db: Rpc) {
  const a = (x: IamActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  const r = <T = J>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);
  const api = {
    me: (x: IamActor) => r("iam_me_v1", { p_tenant_id: x.tenantId, p_user_id: x.userId }),
    members: (x: IamActor, q: unknown) => r("iam_member_list_v1", { ...a(x), p: parse(s.memberQuery, q) }),
    member: (x: IamActor, id: string) => r("iam_member_get_v1", { ...a(x), p_membership_id: id }),
    effective: (x: IamActor, id: string) => r("iam_effective_v1", { ...a(x), p_membership_id: id }),
    setStatus: (x: IamActor, id: string, b: unknown) => { const v = parse(s.statusBody, b); return r("iam_member_status_v1", { ...a(x), p_membership_id: id, p_action: v.action, p_reason: v.reason }); },
    setRole: (x: IamActor, id: string, b: unknown) => { const v = parse(s.roleBody, b); return r("iam_role_set_v1", { ...a(x), p_membership_id: id, p_role: v.role, p_designation: v.designation ?? null, p_reason: v.reason, p_expected_role: v.expected_role ?? null }); },
    addExtraRole: (x: IamActor, id: string, b: unknown) => { const v = parse(s.extraRoleBody, b); return r("iam_extra_role_add_v1", { ...a(x), p_membership_id: id, p_role: v.role, p_ends_at: v.ends_at ?? null, p_reason: v.reason }); },
    removeExtraRole: (x: IamActor, id: string, b: unknown) => { const v = parse(s.extraRoleRemove, b); return r("iam_extra_role_remove_v1", { ...a(x), p_membership_id: id, p_role: v.role, p_reason: v.reason }); },
    setScope: (x: IamActor, id: string, b: unknown) => { const v = parse(s.scopeSetBody, b); return r("iam_scope_set_v1", { ...a(x), p_membership_id: id, p_campus_id: v.campus_id, p_designation: v.designation ?? null, p_reason: v.reason }); },
    clearScope: (x: IamActor, id: string, b: unknown) => { const v = parse(s.scopeClearBody, b); return r("iam_scope_clear_v1", { ...a(x), p_membership_id: id, p_campus_id: v.campus_id, p_reason: v.reason }); },
    createRequest: (x: IamActor, b: unknown) => {
      const v = parse(s.requestCreate, b);
      if (v.kind === "permission") known(v.permission);
      const { kind, reason, ...payload } = v;
      return r("iam_request_create_v1", { ...a(x), p_kind: kind, p_payload: payload, p_reason: reason });
    },
    requests: (x: IamActor, q: unknown) => { const v = parse(s.requestQuery, q); return r("iam_request_list_v1", { ...a(x), p: { status: v.status, mine: v.mine === "true" } }); },
    cancelRequest: (x: IamActor, id: string) => r("iam_request_cancel_v1", { ...a(x), p_request_id: id }),
    decideRequest: (x: IamActor, id: string, b: unknown) => { const v = parse(s.decisionBody, b); return r("iam_request_decide_v1", { ...a(x), p_request_id: id, p_approve: v.approve, p_note: v.note ?? null }); },
    createGrant: (x: IamActor, b: unknown) => { const v = parse(s.grantCreate, b); known(v.permission); return r("iam_grant_create_v1", { ...a(x), p_membership_id: v.membership_id, p_permission: v.permission, p_days: v.days, p_reason: v.reason }); },
    revokeGrant: (x: IamActor, id: string, b: unknown) => r("iam_grant_revoke_v1", { ...a(x), p_grant_id: id, p_reason: parse(s.grantRevoke, b).reason }),
    grants: (x: IamActor, q: unknown) => r("iam_grant_list_v1", { ...a(x), p_membership_id: parse(s.grantQuery, q).membership_id ?? null }),
    policy: (x: IamActor) => r("iam_policy_get_v1", a(x)),
    setPolicy: (x: IamActor, b: unknown) => { const { expected_version, ...p } = parse(s.policyBody, b); return r("iam_policy_set_v1", { ...a(x), p, p_expected_version: expected_version ?? null }); },
    reviews: (x: IamActor) => r("iam_review_list_v1", a(x)),
    startReview: (x: IamActor, b: unknown) => r("iam_review_start_v1", { ...a(x), p_title: parse(s.reviewStart, b).title }),
    review: (x: IamActor, id: string) => r("iam_review_get_v1", { ...a(x), p_review_id: id }),
    decideReviewItem: (x: IamActor, itemId: string, b: unknown) => { const v = parse(s.reviewDecide, b); return r("iam_review_decide_v1", { ...a(x), p_item_id: itemId, p_decision: v.decision, p_note: v.note ?? null }); },
    closeReview: (x: IamActor, id: string) => r("iam_review_close_v1", { ...a(x), p_review_id: id }),
    inactive: (x: IamActor, q: unknown) => r("iam_inactive_v1", { ...a(x), p_days: parse(s.inactiveQuery, q).days ?? null }),
    events: (x: IamActor, q: unknown) => r("iam_events_list_v1", { ...a(x), p: parse(s.eventsQuery, q) }),
    /** Called by the app itself (never a browser-supplied identity) when it saw an access problem; secrets are dropped by the database. */
    recordSecurityEvent: (tenantId: string, userId: string, action: string, meta: Record<string, string> = {}) => r("iam_security_event_v1", { p_tenant_id: tenantId, p_user_id: userId, p_action: action, p_meta: meta }),
    touch: (tenantId: string, userId: string) => r("iam_touch_v1", { p_tenant_id: tenantId, p_user_id: userId }),
    context: (tenantId: string, userId: string) => r<{ role: string; extra_roles: string[]; grants: string[]; mfa_required: boolean } | null>("iam_access_context_v1", { p_tenant_id: tenantId, p_user_id: userId }),
    sweep: (tenantId: string) => r("iam_sweep_v1", { p_tenant_id: tenantId }),
  };
  // validation errors must surface as a rejected promise like every other failure, never as a synchronous throw
  return Object.fromEntries(Object.entries(api).map(([k, f]) => [k, async (...x: unknown[]) => (f as (...a: unknown[]) => unknown)(...x)])) as unknown as { [K in keyof typeof api]: (...a: Parameters<(typeof api)[K]>) => Promise<Awaited<ReturnType<(typeof api)[K]>>> };
}
export type IamService = ReturnType<typeof createIamService>;
