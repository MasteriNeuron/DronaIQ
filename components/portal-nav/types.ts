export type PortalWorkspaceKey = "principal" | "teacher" | "student" | "parent";

export interface PortalWorkspaceMeta {
  key: PortalWorkspaceKey;
  label: string;
  shortLabel: string;
  description: string;
  href: `/portal/${PortalWorkspaceKey}`;
  allowedRoles: readonly string[];
}

export const PORTAL_WORKSPACES: readonly PortalWorkspaceMeta[] = [
  {
    key: "principal",
    label: "Principal Command Centre",
    shortLabel: "Principal",
    description: "Institutional KPIs, approvals, MIS & governance",
    href: "/portal/principal",
    allowedRoles: ["principal", "super_admin", "admin_staff"],
  },
  {
    key: "teacher",
    label: "Teacher Workspace",
    shortLabel: "Teacher",
    description: "Daily timetable, classes, homework & parent notes",
    href: "/portal/teacher",
    allowedRoles: ["teacher"],
  },
  {
    key: "student",
    label: "Student Learning Workspace",
    shortLabel: "Student",
    description: "Classes, homework tasks, attendance & results",
    href: "/portal/student",
    allowedRoles: ["student"],
  },
  {
    key: "parent",
    label: "Parent Portal",
    shortLabel: "Parent",
    description: "Child attendance, fees, report cards & circulars",
    href: "/portal/parent",
    allowedRoles: ["parent"],
  },
] as const;

/**
 * Resolves only the role portals the caller is strictly authorized to access.
 * Never returns unauthorized workspaces.
 */
export function resolveAuthorizedWorkspaces(opts: {
  role?: string | null;
  authorizedWorkspaces?: readonly PortalWorkspaceKey[];
}): PortalWorkspaceMeta[] {
  const normalizedRole = opts.role?.trim().toLowerCase() ?? "";
  if (!normalizedRole) return [];
  // The caller's verified role always bounds the list; an explicit allow-list can only narrow it, never add a workspace.
  const byRole = PORTAL_WORKSPACES.filter((w) => w.allowedRoles.includes(normalizedRole));
  if (opts.authorizedWorkspaces && opts.authorizedWorkspaces.length > 0) {
    const allowedSet = new Set(opts.authorizedWorkspaces);
    return byRole.filter((w) => allowedSet.has(w.key));
  }
  return byRole;
}
