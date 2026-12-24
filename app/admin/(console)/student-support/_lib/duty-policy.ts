import type { DutyRole, MyDuty } from "./api";

export const M34_PAGE_DUTIES = {
  "/admin/student-support": [
    "support_coordinator",
    "special_educator",
    "counsellor",
    "support_auditor",
  ],
  "/admin/student-support/profiles": [
    "support_coordinator",
    "special_educator",
    "counsellor",
    "support_auditor",
  ],
  "/admin/student-support/plans": [
    "support_coordinator",
    "special_educator",
    "counsellor",
    "support_auditor",
  ],
  "/admin/student-support/accommodations": [
    "support_coordinator",
    "special_educator",
    "counsellor",
    "support_auditor",
  ],
  "/admin/student-support/referrals": [
    "support_coordinator",
    "special_educator",
    "counsellor",
    "support_auditor",
  ],
  "/admin/student-support/reports": [
    "support_coordinator",
    "support_auditor",
  ],
  "/admin/student-support/governance": [
    "support_coordinator",
    "safeguarding_lead",
    "support_auditor",
    "safeguarding_auditor",
  ],
  "/admin/safeguarding": [
    "safeguarding_lead",
    "safeguarding_officer",
    "safeguarding_auditor",
  ],
  "/admin/safeguarding/cases": [
    "safeguarding_lead",
    "safeguarding_officer",
    "safeguarding_auditor",
  ],
  "/admin/safeguarding/break-glass": [
    "safeguarding_lead",
    "safeguarding_officer",
    "safeguarding_auditor",
  ],
  "/admin/safeguarding/reports": [
    "safeguarding_lead",
    "safeguarding_auditor",
  ],
} as const satisfies Record<string, readonly DutyRole[]>;

export type M34AdminRoute = keyof typeof M34_PAGE_DUTIES;

/**
 * Pure M34 duty predicate.
 * Never grants implicit access from school roles (principal, admin, teacher, owner).
 * Access requires an explicit active duty row in sp_duties matching the route's permitted duties.
 */
export function hasRequiredM34Duty(
  duties: readonly Pick<MyDuty, "role">[] | null | undefined,
  requiredDuties: readonly DutyRole[],
): boolean {
  if (!duties || duties.length === 0) return false;
  const assigned = new Set<string>(duties.map((d) => d.role));
  return requiredDuties.some((role) => assigned.has(role));
}
