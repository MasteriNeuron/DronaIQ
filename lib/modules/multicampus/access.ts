import { ApiError } from "@/lib/api/errors";
import { call, type Rpc } from "@/lib/db/rpc";
import { canAs, type Permission, type TenantContext } from "@/lib/auth/rbac";
import type { CampusAccess } from "./contract";

/**
 * Reusable campus-scope authorization. Other modules call these instead of re-deriving who may see which campus.
 *
 * Rules (the same ones the database enforces in `private.campus_scope_state`):
 *  - the answer is read from the database on EVERY call. Never cache it across requests: a revoked scope or a suspended
 *    membership must stop working on the very next call;
 *  - school_wide may touch any campus of the school (and unattributed data, campusId = null); scoped only its own campuses;
 *  - unresolved, none and self_only touch nothing;
 *  - a suspended campus is readable by its staff but never writable.
 */
export async function getCampusAccess(db: Rpc, tenantId: string, userId: string): Promise<CampusAccess> {
  const a = await call<CampusAccess>(db, "campus_access_v1", { p_tenant: tenantId, p_user: userId });
  return { mode: a.mode, role: a.role, reason: a.reason, campus_ids: a.campus_ids ?? [], suspended_ids: a.suspended_ids ?? [], designations: a.designations ?? {} };
}

/** True when the access reaches every campus. */
export const isSchoolWide = (a: CampusAccess) => a.mode === "school_wide";

/** May this access read data of that campus? `null` = data with no campus attached, which only school-wide staff may read. */
export function canReadCampus(a: CampusAccess, campusId: string | null): boolean {
  if (a.mode === "school_wide") return true;
  if (a.mode === "scoped") return campusId !== null && a.campus_ids.includes(campusId);
  return false;
}

/** Writing additionally needs the campus not to be suspended. */
export function canWriteCampus(a: CampusAccess, campusId: string | null): boolean {
  return canReadCampus(a, campusId) && (campusId === null || !a.suspended_ids.includes(campusId));
}

export function assertCampusRead(a: CampusAccess, campusId: string | null): void {
  if (!canReadCampus(a, campusId)) throw new ApiError(403, "forbidden");
}
export function assertCampusWrite(a: CampusAccess, campusId: string | null): void {
  if (!canReadCampus(a, campusId)) throw new ApiError(403, "forbidden");
  if (campusId !== null && a.suspended_ids.includes(campusId)) throw new ApiError(409, "campus_suspended");
}

/**
 * The campus ids a list query must be restricted to: `null` = no restriction (school-wide), `[]` = nothing, otherwise the ids.
 * Use as: `const f = campusFilter(a); if (f) q = q.in("campus_id", f)`, and treat an empty array as "return nothing".
 */
export function campusFilter(a: CampusAccess): string[] | null {
  if (a.mode === "school_wide") return null;
  if (a.mode === "scoped") return [...a.campus_ids];
  return [];
}

/**
 * RBAC v2 at a campus: the base role's grant AND the membership designation, narrowed by a campus-specific designation when one is
 * set for that campus, AND the campus scope itself. A campus designation can only narrow (canAs enforces that for any designation).
 */
export function canAtCampus(ctx: Pick<TenantContext, "role" | "designation">, a: CampusAccess, permission: Permission, campusId: string | null): boolean {
  if (!canReadCampus(a, campusId)) return false;
  const campusDesignation = campusId ? a.designations?.[campusId] : undefined;
  if (!canAs(ctx, permission)) return false;
  return campusDesignation ? canAs({ role: ctx.role, designation: campusDesignation }, permission) : true;
}
