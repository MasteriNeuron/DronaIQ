import type { PluginKey } from "@/lib/plugins/keys";
import { canAs, type Permission } from "@/lib/auth/rbac";
import "@/lib/auth/roleCatalog";

/** Roles allowed into the school admin. Parents and students use their own portals; a `super_admin` membership uses the principal portal. */
export const ADMIN_ROLES = ["trustee", "principal", "admin_staff", "accountant", "teacher"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
export const isAdminRole = (v: unknown): v is AdminRole => (ADMIN_ROLES as readonly unknown[]).includes(v);

export const ROLE_LABEL: Record<AdminRole, string> = { trustee: "Trustee", principal: "Principal", admin_staff: "Admin staff", accountant: "Accountant", teacher: "Teacher" };

export const CAPABILITIES = [
  "pulse.view", "attendance.view", "people.view",
  "fees.view", "fees.write",
  "crm.view", "crm.write",
  "cbse.view", "cbse.write",
  "dpdp.view", "dpdp.write", "dpdp.breach",
  "integrations.view", "integrations.manage", "transport.manage",
  "website.manage", "roles.manage", "support.use",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * One permission engine: console capabilities are the `console:*` permissions of lib/auth/rbac.ts, with the same
 * grants as before. A designation (lib/auth/roleCatalog.ts) can narrow them further.
 */
export const can = (role: AdminRole, cap: Capability, designation?: string | null): boolean => canAs({ role, designation }, `console:${cap}` as Permission);

export interface NavItem { href: string; label: string; icon: string; needs: Capability; plugins: readonly PluginKey[]; blurb: string }

/** `plugins` = any one of these unlocks the module; none active -> the "Available in Marketplace" state. */
export const NAV: readonly NavItem[] = [
  { href: "/admin", label: "Command Centre", icon: "◆", needs: "attendance.view", plugins: [], blurb: "Today at a glance" },
  { href: "/admin/people", label: "Students & Staff", icon: "☷", needs: "people.view", plugins: ["school_erp"], blurb: "Student records, staff and sign-in invitations" },
  { href: "/admin/fees", label: "Fees & Tally", icon: "₹", needs: "fees.view", plugins: ["fee_recovery"], blurb: "Collect fees and keep TallyPrime in sync" },
  { href: "/admin/admissions", label: "Admissions", icon: "✦", needs: "crm.view", plugins: ["admission_crm"], blurb: "Enquiry-to-enrolment pipeline" },
  { href: "/admin/compliance", label: "Compliance", icon: "✓", needs: "cbse.view", plugins: ["cbse_disclosure", "dpdp_vault"], blurb: "CBSE Appendix IX and DPDP vault" },
  { href: "/admin/billing", label: "Plan & Billing", icon: "▤", needs: "integrations.view", plugins: [], blurb: "Trial, add-ons and WhatsApp wallet" },
  { href: "/admin/support", label: "Help from DronaIQ", icon: "?", needs: "support.use", plugins: [], blurb: "Raise a ticket and follow the reply" },
  { href: "/admin/roles", label: "Roles and access", icon: "⚿", needs: "roles.manage", plugins: [], blurb: "Who does what in your school" },
  { href: "/admin/website/content", label: "Website content", icon: "✎", needs: "website.manage", plugins: [], blurb: "Photos, notices and the text of every section" },
  { href: "/admin/website/design", label: "Website design", icon: "◧", needs: "website.manage", plugins: [], blurb: "Layout, colours, nav bar, buttons and sections" },
  { href: "/admin/integrations", label: "Integrations", icon: "⚙", needs: "integrations.view", plugins: ["whatsapp_hub", "tally_connector", "attendance_adms", "transport_compliance"], blurb: "WhatsApp, TallyPrime, biometrics and transport" },
];

/** The role portal a console user can switch to (the portal re-checks access itself), or null when the role has none. */
export function portalLinkFor(role: AdminRole): { href: "/portal/principal" | "/portal/teacher"; label: string } | null {
  if (role === "principal" || role === "admin_staff") return { href: "/portal/principal", label: "Principal portal" };
  if (role === "teacher") return { href: "/portal/teacher", label: "Teacher workspace" };
  return null;
}

/** A module is visible in the nav when the role may view at least one of its areas (compliance has two). */
export function navFor(role: AdminRole, designation?: string | null): NavItem[] {
  return NAV.filter((n) => can(role, n.needs, designation) || (n.href === "/admin/compliance" && can(role, "dpdp.view", designation)));
}
export const MARKETPLACE_COPY: Record<PluginKey, string> = {
  website_core: "School website", cbse_disclosure: "CBSE Appendix IX disclosures", dpdp_vault: "DPDP consent vault", fee_recovery: "Fee recovery",
  whatsapp_hub: "WhatsApp Business hub", principal_pulse: "Principal Pulse", admission_crm: "Admission CRM", attendance_adms: "Biometric attendance (ADMS)",
  tally_connector: "TallyPrime connector", transport_compliance: "Transport compliance", parent_ai: "Parent AI", aira_assistant: "Aira school assistant",
  school_erp: "School ERP", ai_suite: "Institutional AI", ops_intelligence: "Campus early warnings", finance_intelligence: "Financial intelligence",
  academic_intelligence: "Academic intelligence",
};
