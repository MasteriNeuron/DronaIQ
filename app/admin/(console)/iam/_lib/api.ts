/**
 * Module 27 — Identity & Access Management Frontend API Client
 * Maps all 20 verified backend routes under /api/v1/iam/**.
 * Never invents permissions, never exposes secrets/tokens/passwords, and always treats
 * the backend response as authoritative.
 */

export const MANAGED_ROLES = [
  "principal",
  "admin_staff",
  "accountant",
  "teacher",
  "parent",
  "student",
] as const;
export type ManagedRole = (typeof MANAGED_ROLES)[number];

export const EXTRA_ROLES = ["teacher", "parent", "student"] as const;
export type ExtraRole = (typeof EXTRA_ROLES)[number];

export const MEMBER_STATUSES = ["invited", "active", "suspended"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const STATUS_ACTIONS = ["suspend", "reactivate", "terminate", "reinstate"] as const;
export type StatusAction = (typeof STATUS_ACTIONS)[number];

export const REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled", "expired"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export interface IamCampusScope {
  mode?: "school_wide" | "scoped" | "self_only" | string;
  campus_ids?: string[];
}

export interface IamCampusEntry {
  campus_id: string;
  campus_name?: string | null;
  designation?: string | null;
}

export interface IamExtraRoleRow {
  role: string;
  ends_at?: string | null;
  granted_at?: string | null;
}

export interface IamTrustMembership {
  trust_id: string;
  trust_name?: string | null;
  role: string;
  status: string;
}

export interface IamMeResponse {
  current: {
    membership_id?: string;
    user_id?: string;
    role: string;
    designation?: string | null;
    status?: string;
    extra_roles?: string[];
    grants?: string[];
    mfa_required?: boolean;
    campus_scope?: IamCampusScope;
  } | null;
  trusts?: IamTrustMembership[];
}

export interface IamMemberSummary {
  membership_id: string;
  user_id: string;
  role: string;
  designation?: string | null;
  status: string;
  terminated_at?: string | null;
  last_active_at?: string | null;
  created_at?: string | null;
  person?: {
    type: string;
    name: string;
    code?: string | null;
  } | null;
  campuses?: IamCampusEntry[];
  extra_roles?: IamExtraRoleRow[];
  active_grants?: number;
}

export interface IamMemberListResponse {
  total: number;
  items: IamMemberSummary[];
}

export interface IamEventRow {
  id?: string;
  category?: string;
  action: string;
  actor_user_id?: string | null;
  actor_role?: string | null;
  target_user_id?: string | null;
  campus_id?: string | null;
  reason?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
  created_at?: string;
}

export interface IamMemberDetailResponse {
  membership_id: string;
  user_id: string;
  role: string;
  designation?: string | null;
  status: string;
  terminated_at?: string | null;
  last_active_at?: string | null;
  person?: { type: string; name: string; code?: string | null } | null;
  campuses?: IamCampusEntry[];
  extra_roles?: IamExtraRoleRow[];
  grants?: IamGrantRow[];
  history?: IamEventRow[];
}

export interface IamEffectiveResponse {
  current: {
    membership_id?: string;
    user_id?: string;
    role: string;
    designation?: string | null;
    status: string;
    mfa_required?: boolean;
    campus_scope?: IamCampusScope;
    extra_roles?: string[];
    grants?: string[];
  };
  trusts?: IamTrustMembership[];
  explain?: string[];
}

export interface IamAccessRequestRow {
  id: string;
  kind: "extra_role" | "campus_scope" | "permission";
  status: RequestStatus;
  requester_user_id?: string;
  subject_membership_id?: string;
  payload?: Record<string, unknown>;
  reason?: string;
  decision_note?: string | null;
  decided_by?: string | null;
  decided_at?: string | null;
  expires_at?: string | null;
  created_at?: string;
}

export interface IamGrantRow {
  id: string;
  membership_id: string;
  user_id?: string;
  permission: string;
  reason?: string;
  expires_at?: string;
  revoked_at?: string | null;
  created_at?: string;
  granted_by?: string | null;
}

export interface IamPolicy {
  version: number;
  mfa_required_roles: string[];
  inactive_days: number;
  max_grant_days: number;
  review_interval_days: number;
  updated_at?: string | null;
}

export interface IamReviewItem {
  id: string;
  membership_id: string;
  user_id?: string;
  role?: string;
  status?: string;
  person_name?: string | null;
  decision: "keep" | "suspend" | null;
  note?: string | null;
  decided_at?: string | null;
}

export interface IamReviewSummary {
  id: string;
  title: string;
  status: "open" | "closed" | string;
  total_items?: number;
  decided_items?: number;
  created_at?: string;
  closed_at?: string | null;
  items?: IamReviewItem[];
}

export interface IamInactiveResponse {
  days: number;
  items: IamMemberSummary[];
}

export class IamApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "IamApiError";
    this.status = status;
    this.code = code;
  }
}

function friendlyError(status: number, code: string, fallback: string): string {
  if (code === "mfa_required") {
    return "Multi-factor authentication (AAL2) is required by school policy before performing this action.";
  }
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) {
    return "You are not authorized for this IAM action (backend enforces role rank, campus scope, and separation of duties).";
  }
  if (status === 404) return "Record not found within your authorized school or campus scope.";
  if (status === 409) {
    return "Conflict: this record was already modified or cannot transition to the requested state. Reload and try again.";
  }
  if (status === 422) return "Validation failed: check required fields, reason length (min 3 chars), and policy limits.";
  return fallback || "Unable to complete the IAM request.";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    credentials: "same-origin",
  });
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const code = typeof body?.error === "string" ? body.error : typeof body?.code === "string" ? body.code : `http_${res.status}`;
    const msg = typeof body?.message === "string" ? body.message : "";
    throw new IamApiError(res.status, code, friendlyError(res.status, code, msg));
  }
  return body as T;
}

function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Pure client-side self-action guard (backend remains authoritative). */
export function isSelfTarget(actorUserId: string | null | undefined, targetUserId: string | null | undefined): boolean {
  if (!actorUserId || !targetUserId) return false;
  return actorUserId === targetUserId;
}

/** Pure maker-checker predicate: requester can never approve/reject their own request. */
export function canDecideAccessRequest(
  actorUserId: string | null | undefined,
  req: Pick<IamAccessRequestRow, "requester_user_id" | "status">,
): boolean {
  if (req.status !== "pending") return false;
  if (!actorUserId || !req.requester_user_id) return true;
  return actorUserId !== req.requester_user_id;
}

/** Formula-safe CSV export helper for audit logs. */
export function toFormulaSafeCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined): string => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\r\n");
}

/** Complete client mapping all 20 verified /api/v1/iam/** endpoints. */
export const iamApi = {
  // 1. GET /api/v1/iam/me
  me: () => request<IamMeResponse>("/api/v1/iam/me"),

  // 2. GET /api/v1/iam/members
  listMembers: (q: {
    role?: string;
    status?: string;
    campus_id?: string;
    q?: string;
    inactive_days?: number;
    limit?: number;
    offset?: number;
  } = {}) => request<IamMemberListResponse>(`/api/v1/iam/members${qs(q)}`),

  // 3. GET /api/v1/iam/members/[id]
  getMember: (id: string) => request<IamMemberDetailResponse>(`/api/v1/iam/members/${encodeURIComponent(id)}`),

  // 4. GET /api/v1/iam/members/[id]/effective
  getEffective: (id: string) => request<IamEffectiveResponse>(`/api/v1/iam/members/${encodeURIComponent(id)}/effective`),

  // 5. POST /api/v1/iam/members/[id]/status
  setStatus: (id: string, body: { action: StatusAction; reason: string }) =>
    request<{ status: string }>(`/api/v1/iam/members/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 6. PUT /api/v1/iam/members/[id]/role
  setRole: (
    id: string,
    body: { role: ManagedRole; designation?: string | null; reason: string; expected_role?: string },
  ) =>
    request<{ role: string }>(`/api/v1/iam/members/${encodeURIComponent(id)}/role`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  // 7. POST /api/v1/iam/members/[id]/extra-roles
  addExtraRole: (id: string, body: { role: ExtraRole; ends_at?: string | null; reason: string }) =>
    request<Record<string, unknown>>(`/api/v1/iam/members/${encodeURIComponent(id)}/extra-roles`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 7b. DELETE /api/v1/iam/members/[id]/extra-roles
  removeExtraRole: (id: string, body: { role: ExtraRole; reason: string }) =>
    request<Record<string, unknown>>(`/api/v1/iam/members/${encodeURIComponent(id)}/extra-roles`, {
      method: "DELETE",
      body: JSON.stringify(body),
    }),

  // 8. PUT /api/v1/iam/members/[id]/scopes
  setScope: (id: string, body: { campus_id: string | null; designation?: string | null; reason: string }) =>
    request<Record<string, unknown>>(`/api/v1/iam/members/${encodeURIComponent(id)}/scopes`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  // 8b. DELETE /api/v1/iam/members/[id]/scopes
  clearScope: (id: string, body: { campus_id: string; reason: string }) =>
    request<Record<string, unknown>>(`/api/v1/iam/members/${encodeURIComponent(id)}/scopes`, {
      method: "DELETE",
      body: JSON.stringify(body),
    }),

  // 9. GET /api/v1/iam/requests
  listRequests: (q: { status?: string; mine?: "true" | "false" } = {}) =>
    request<IamAccessRequestRow[]>(`/api/v1/iam/requests${qs(q)}`),

  // 9b. POST /api/v1/iam/requests
  createRequest: (
    body:
      | { kind: "extra_role"; role: ExtraRole; reason: string }
      | { kind: "campus_scope"; campus_id: string; reason: string }
      | { kind: "permission"; permission: string; days: number; reason: string },
  ) =>
    request<IamAccessRequestRow>("/api/v1/iam/requests", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 10. DELETE /api/v1/iam/requests/[id]
  cancelRequest: (id: string) =>
    request<{ status: string }>(`/api/v1/iam/requests/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // 11. POST /api/v1/iam/requests/[id]/decision
  decideRequest: (id: string, body: { approve: boolean; note?: string | null }) =>
    request<{ status: string }>(`/api/v1/iam/requests/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 12. GET /api/v1/iam/grants
  listGrants: (q: { membership_id?: string } = {}) =>
    request<IamGrantRow[]>(`/api/v1/iam/grants${qs(q)}`),

  // 12b. POST /api/v1/iam/grants
  createGrant: (body: { membership_id: string; permission: string; days: number; reason: string }) =>
    request<IamGrantRow>("/api/v1/iam/grants", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 13. DELETE /api/v1/iam/grants/[id]
  revokeGrant: (id: string, body: { reason: string }) =>
    request<Record<string, unknown>>(`/api/v1/iam/grants/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: JSON.stringify(body),
    }),

  // 14. GET /api/v1/iam/policy
  getPolicy: () => request<IamPolicy>("/api/v1/iam/policy"),

  // 14b. PUT /api/v1/iam/policy
  setPolicy: (body: {
    mfa_required_roles?: string[];
    inactive_days?: number;
    max_grant_days?: number;
    review_interval_days?: number;
    expected_version?: number;
  }) =>
    request<IamPolicy>("/api/v1/iam/policy", {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  // 15. GET /api/v1/iam/reviews
  listReviews: () => request<IamReviewSummary[]>("/api/v1/iam/reviews"),

  // 15b. POST /api/v1/iam/reviews
  startReview: (body: { title: string }) =>
    request<IamReviewSummary>("/api/v1/iam/reviews", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 16. GET /api/v1/iam/reviews/[id]
  getReview: (id: string) => request<IamReviewSummary>(`/api/v1/iam/reviews/${encodeURIComponent(id)}`),

  // 17. POST /api/v1/iam/reviews/[id]/items/[itemId]
  decideReviewItem: (reviewId: string, itemId: string, body: { decision: "keep" | "suspend"; note?: string | null }) =>
    request<{ decision: string }>(
      `/api/v1/iam/reviews/${encodeURIComponent(reviewId)}/items/${encodeURIComponent(itemId)}`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  // 18. POST /api/v1/iam/reviews/[id]/close
  closeReview: (id: string) =>
    request<{ status: string }>(`/api/v1/iam/reviews/${encodeURIComponent(id)}/close`, { method: "POST" }),

  // 19. GET /api/v1/iam/inactive
  listInactive: (q: { days?: number } = {}) => request<IamInactiveResponse>(`/api/v1/iam/inactive${qs(q)}`),

  // 20. GET /api/v1/iam/events
  listEvents: (q: {
    category?: string;
    action?: string;
    target_user_id?: string;
    from?: string;
    to?: string;
    limit?: number;
  } = {}) => request<IamEventRow[]>(`/api/v1/iam/events${qs(q)}`),
};
