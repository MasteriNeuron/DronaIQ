import type { LeaveRequestStatus, LeaveType } from "./schemas";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Calculates total leave days between `startsOn` and `endsOn` (inclusive).
 * Half-day requests must span a single date and return `0.5`.
 */
export function calculateLeaveDays(
  startsOn: string,
  endsOn: string,
  isHalfDay = false,
): { ok: true; days: number } | { ok: false; reason: string } {
  const startMs = Date.parse(`${startsOn}T00:00:00Z`);
  const endMs = Date.parse(`${endsOn}T00:00:00Z`);

  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { ok: false, reason: "Invalid leave start or end date" };
  }
  if (endMs < startMs) {
    return { ok: false, reason: "ends_on must be on or after starts_on" };
  }
  if (isHalfDay) {
    if (startsOn !== endsOn) {
      return { ok: false, reason: "Half-day leave must have identical starts_on and ends_on" };
    }
    return { ok: true, days: 0.5 };
  }

  const diffDays = Math.floor((endMs - startMs) / MS_PER_DAY) + 1;
  return { ok: true, days: diffDays };
}

export interface LeaveDateRange {
  id?: string;
  starts_on: string;
  ends_on: string;
  status: LeaveRequestStatus | string;
}

/**
 * Detects whether `[candidate.starts_on, candidate.ends_on]` overlaps with any existing
 * request in `conflictStatuses` (defaults to `['approved']`).
 */
export function hasLeaveDateOverlap(
  candidate: { starts_on: string; ends_on: string },
  existing: readonly LeaveDateRange[],
  options: { excludeId?: string; conflictStatuses?: readonly string[] } = {},
): boolean {
  const conflictSet = new Set(options.conflictStatuses ?? ["approved"]);
  return existing.some((row) => {
    if (options.excludeId && row.id === options.excludeId) return false;
    if (!conflictSet.has(row.status)) return false;
    return row.starts_on <= candidate.ends_on && row.ends_on >= candidate.starts_on;
  });
}

/**
 * Checks whether a staff member has sufficient leave quota for a request.
 * `lwp` (Leave Without Pay) is always permitted without requiring allocated quota.
 */
export function checkLeaveBalanceSufficiency(params: {
  leaveType: LeaveType;
  requestedDays: number;
  allocatedDays: number;
  carriedForwardDays?: number;
  usedDays: number;
}): { ok: true; remainingBefore: number | null; remainingAfter: number | null } | { ok: false; reason: string } {
  if (params.requestedDays <= 0) {
    return { ok: false, reason: "Requested leave days must be positive" };
  }

  if (params.leaveType === "lwp") {
    return { ok: true, remainingBefore: null, remainingAfter: null };
  }

  const totalPool = params.allocatedDays + (params.carriedForwardDays ?? 0);
  const remainingBefore = Math.round((totalPool - params.usedDays) * 10) / 10;

  if (remainingBefore < params.requestedDays) {
    return {
      ok: false,
      reason: `Insufficient '${params.leaveType}' balance: remaining ${remainingBefore} days, requested ${params.requestedDays} days`,
    };
  }

  const remainingAfter = Math.round((remainingBefore - params.requestedDays) * 10) / 10;
  return { ok: true, remainingBefore, remainingAfter };
}

/**
 * Guards leave request cancellation:
 * - Rejected or already-cancelled requests cannot be cancelled.
 * - Staff owners can only cancel `pending` requests.
 * - Office/Principal (`super_admin`, `principal`, `admin_staff`) can cancel `pending` or `approved`.
 */
export function canCancelLeaveRequest(params: {
  status: LeaveRequestStatus | string;
  isOwner: boolean;
  actorRole: string;
}): { ok: true } | { ok: false; statusCode: 403 | 409; reason: string } {
  const isOffice =
    params.actorRole === "super_admin" ||
    params.actorRole === "principal" ||
    params.actorRole === "admin_staff";

  if (!isOffice && !params.isOwner) {
    return {
      ok: false,
      statusCode: 403,
      reason: "Only the applicant or HR office may cancel this leave request",
    };
  }

  if (params.status === "rejected" || params.status === "cancelled") {
    return {
      ok: false,
      statusCode: 409,
      reason: `Cannot cancel a leave request in '${params.status}' status`,
    };
  }

  if (params.status === "approved" && !isOffice) {
    return {
      ok: false,
      statusCode: 403,
      reason: "Approved leave can only be cancelled by principal or admin_staff",
    };
  }

  return { ok: true };
}
