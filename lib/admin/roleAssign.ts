import { designationsFor, roleDef } from "@/lib/auth/roleCatalog";
import { isRole, type Role } from "@/lib/auth/rbac";

/**
 * The rules for handing out a designation in a school (the "Roles and access" screen). Pure, so every rule is tested
 * (tests/roles-access.test.ts); the server action adds the database checks (same school, active membership).
 */
export interface AssignInput {
  actorUserId: string;
  target: { userId: string; role: string; status: string };
  /** "" clears the designation: the person keeps the full rights of their base role. */
  designation: string;
}
export type AssignDecision = { ok: true; value: string | null } | { ok: false; message: string };

/** Base roles whose people a school may give a designation to. super_admin and trustee are set up by DronaIQ. */
export const SCHOOL_MANAGED_BASES: readonly Role[] = ["principal", "admin_staff", "accountant", "teacher", "parent", "student"];

export function decideDesignation(i: AssignInput): AssignDecision {
  if (i.target.userId === i.actorUserId) return { ok: false, message: "You cannot change your own role. Ask another principal or DronaIQ support." };
  if (i.target.status !== "active") return { ok: false, message: "This person's account is not active." };
  if (!isRole(i.target.role) || !SCHOOL_MANAGED_BASES.includes(i.target.role)) return { ok: false, message: "This account is managed by DronaIQ." };
  if (i.designation === "") return { ok: true, value: null };
  const d = roleDef(i.designation);
  if (!d || !designationsFor(i.target.role).some((x) => x.key === d.key)) return { ok: false, message: "That role does not fit this account." };
  return { ok: true, value: d.key };
}
