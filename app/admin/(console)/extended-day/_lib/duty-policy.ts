export type ExtDutyRole =
  | "coordinator"
  | "programme_manager"
  | "instructor"
  | "supervisor"
  | "finance_viewer";

export interface ExtDutyEntry {
  id: string;
  role: ExtDutyRole | string;
  campus_id: string | null;
}

export interface ExtAccessSnapshot {
  membership_role: string | null;
  is_admin?: boolean;
  duties: ExtDutyEntry[];
}

export const EXT_PAGE_DUTIES = {
  "/admin/extended-day": [
    "coordinator",
    "programme_manager",
    "instructor",
    "supervisor",
    "finance_viewer",
  ],
  "/admin/extended-day/programmes": ["coordinator", "programme_manager"],
  "/admin/extended-day/clubs": ["coordinator", "programme_manager"],
  "/admin/extended-day/enrolments": ["coordinator", "programme_manager"],
  "/admin/extended-day/waitlist": ["coordinator", "programme_manager"],
  "/admin/extended-day/sessions": ["coordinator", "programme_manager", "instructor", "supervisor"],
  "/admin/extended-day/staff": ["coordinator", "programme_manager"],
  "/admin/extended-day/attendance": ["coordinator", "programme_manager", "instructor", "supervisor"],
  "/admin/extended-day/check-in-out": ["coordinator", "programme_manager", "instructor", "supervisor"],
  "/admin/extended-day/pickups": ["coordinator", "programme_manager", "supervisor"],
  "/admin/extended-day/billing": ["coordinator", "finance_viewer"],
  "/admin/extended-day/reports": ["coordinator", "programme_manager", "finance_viewer"],
} as const satisfies Record<string, readonly ExtDutyRole[]>;

/**
 * Pure M35 duty authorization predicate.
 * Never grants implicit access based solely on school membership role (principal, admin_staff, teacher).
 * Access requires an explicit active M35 duty matching the page's required duty set.
 */
export function hasRequiredExtDuty(
  access: ExtAccessSnapshot | null | undefined,
  requiredDuties: readonly ExtDutyRole[],
): boolean {
  if (!access || !Array.isArray(access.duties) || access.duties.length === 0) {
    return false;
  }
  const required = new Set<string>(requiredDuties);
  return access.duties.some((d) => required.has(d.role));
}
