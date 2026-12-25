import type { Permission } from "@/lib/auth/rbac";
import { allows, heldPermissions, type Principal } from "@/lib/authz/engine";
import { KIND, kindsForDepartment, type DepartmentKind, type Kind } from "@/lib/modules/workflows/kinds";

/**
 * Portal families (docs/architecture/authz-v2.md §2.4). No dashboard per role: a family is one shell, and what a person
 * sees in it (navigation, inbox, workflows) is resolved from their permissions and scopes when the page loads.
 * Links point only at screens that exist; each of those screens checks its own permission again on the server.
 */
export interface PortalModule { key: string; label: string; href: string; needs: readonly Permission[]; blurb: string }
export interface DepartmentDef { key: DepartmentKind; label: string; blurb: string; entry: readonly Permission[]; modules: readonly PortalModule[] }

export const DEPARTMENTS: readonly DepartmentDef[] = [
  { key: "examinations", label: "Examinations", blurb: "Exams, marks, results and promotions", entry: ["exams:manage", "exams:publish", "promotion:request", "promotion:execute"], modules: [] },
  { key: "admissions", label: "Admissions", blurb: "Enquiries, enrolment, transfers and guardian checks", entry: ["admissions:manage", "admissions:enroll", "transfers:request", "transfers:approve"], modules: [
    { key: "crm", label: "Admissions pipeline", href: "/dashboard/admissions", needs: ["console:crm.view"], blurb: "Enquiries to enrolment" },
    { key: "people", label: "Students and staff", href: "/dashboard/people", needs: ["console:people.view"], blurb: "Records and student details forms" },
  ] },
  { key: "finance", label: "Finance", blurb: "Fees, payroll approval and the books", entry: ["console:fees.view", "finance:journal_post", "payroll:manage", "payroll:approve"], modules: [
    { key: "fees", label: "Fees and Tally", href: "/dashboard/fees", needs: ["console:fees.view"], blurb: "Collect fees, keep TallyPrime in sync" },
    { key: "billing", label: "Plan and billing", href: "/dashboard/billing", needs: ["console:integrations.view"], blurb: "Your DronaIQ plan and wallet" },
  ] },
  { key: "hr", label: "HR", blurb: "Staff, leave, substitutes and payroll inputs", entry: ["hr:office", "staff:manage", "leave:approve", "substitutes:assign"], modules: [
    { key: "people", label: "Staff records", href: "/dashboard/people", needs: ["console:people.view"], blurb: "Staff, invitations and roles" },
    { key: "ops", label: "Campus operations", href: "/portal/principal/operations", needs: ["ops:read"], blurb: "Leave, attendance and operations" },
  ] },
  { key: "library", label: "Library", blurb: "Books, issues and returns", entry: ["campus_life:record"], modules: [] },
  { key: "transport", label: "Transport", blurb: "Routes, trips and drivers", entry: ["transport:manage"], modules: [
    { key: "fleet", label: "Fleet and routes", href: "/portal/principal/transport", needs: ["transport:read"], blurb: "Buses, routes, stops and live trips" },
    { key: "driver", label: "Driver screen", href: "/portal/driver", needs: ["transport:manage"], blurb: "Start and run a trip" },
  ] },
  { key: "reception", label: "Reception", blurb: "Visitors, the front desk and guardian checks", entry: ["campus_ops:gate", "desk:manage", "guardians:verify_request"], modules: [
    { key: "desk", label: "Feedback and complaints", href: "/portal/desk", needs: ["desk:manage"], blurb: "The office desk" },
    { key: "gate", label: "Gate", href: "/portal/gate", needs: ["credentials:scan"], blurb: "Scan ID cards at the gate" },
  ] },
  { key: "medical", label: "Medical room", blurb: "Health visits and records the nurse keeps", entry: ["campus_life:record"], modules: [] },
];

/** Designations that belong to a department: they open that portal first. Anyone else qualifies by permission. */
export const DESIGNATION_DEPARTMENT: Readonly<Record<string, DepartmentKind>> = {
  exam_controller: "examinations", admissions_officer: "admissions", accountant: "finance", fee_manager: "finance", cashier: "finance", hr_manager: "hr",
  librarian: "library", transport_manager: "transport", driver: "transport", conductor: "transport", receptionist: "reception", security_guard: "reception", nurse: "medical",
};

export const departmentDef = (key: string) => DEPARTMENTS.find((d) => d.key === key);

export interface ResolvedDepartment {
  key: DepartmentKind; label: string; blurb: string;
  modules: PortalModule[];
  /** Kinds whose requests this person may raise here, and kinds they may decide here. */
  canRaise: Kind[];
  canDecide: Kind[];
}

/**
 * Library and medical portals are opened by their designation (or an extra role or grant naming the department),
 * not by the generic campus_life permission, which teachers also hold.
 */
const ROLE_ONLY: ReadonlySet<DepartmentKind> = new Set(["library", "medical"]);

export function resolveDepartment(p: Principal, key: string, designations: readonly string[] = p.designations ?? []): ResolvedDepartment | null {
  const d = departmentDef(key);
  if (!d) return null;
  const named = designations.some((x) => DESIGNATION_DEPARTMENT[x] === d.key);
  const byPermission = d.entry.some((perm) => allows(p, perm));
  const manages = allows(p, "campus_life:manage"); // school management opens the role-only portals too
  if (!(named || (byPermission && (!ROLE_ONLY.has(d.key) || manages)))) return null;
  const kinds = kindsForDepartment(d.key);
  return {
    key: d.key, label: d.label, blurb: d.blurb,
    modules: d.modules.filter((m) => m.needs.some((perm) => allows(p, perm))),
    canRaise: kinds.filter((k) => allows(p, KIND[k].raise)),
    canDecide: kinds.filter((k) => allows(p, KIND[k].decide)),
  };
}

export interface PortalLink { key: string; label: string; href: string; blurb: string }

/** Every portal this person can open in this school, from all their roles at once (one account, many hats). */
export function portalsFor(p: Principal, designations: readonly string[] = p.designations ?? []): PortalLink[] {
  const held = heldPermissions(p);
  const out: PortalLink[] = [];
  if ([...held].some((x) => x.startsWith("console:") && x !== "console:attendance.view") || held.has("console:attendance.view") && held.has("staff:read")) out.push({ key: "console", label: "School console", href: "/dashboard", blurb: "Run the school" });
  if (held.has("approvals:read") || held.has("approvals:decide") || held.has("workflows:request")) out.push({ key: "approvals", label: "Requests and approvals", href: "/portal/workspace#approvals", blurb: "Raise requests and decide others'" });
  for (const d of DEPARTMENTS) if (resolveDepartment(p, d.key, designations)) out.push({ key: `dept:${d.key}`, label: d.label, href: `/portal/dept/${d.key}`, blurb: d.blurb });
  // role portals follow the roles a person really holds (a principal is not offered the teacher portal)
  const bases = new Set(p.bases ?? []);
  if (bases.has("teacher")) out.push({ key: "teacher", label: "Teacher", href: "/portal/teacher", blurb: "Classes, attendance and marks" });
  if (bases.has("parent") && held.has("sis:read_own_children")) out.push({ key: "parent", label: "Parent", href: "/portal/parent", blurb: "Your children" });
  if (bases.has("student") && held.has("sis:read_self")) out.push({ key: "student", label: "Student", href: "/portal/student", blurb: "Your school day" });
  return out;
}
