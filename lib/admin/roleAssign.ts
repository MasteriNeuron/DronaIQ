import { designationsFor, roleDef } from "@/lib/auth/roleCatalog";
import { isRole, type Role } from "@/lib/auth/rbac";
import { isDelegable } from "@/lib/authz/engine";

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

// ─────────────── Extra roles and temporary access (migration 061) ───────────────

export interface ExtraRoleInput {
  actorUserId: string;
  target: { userId: string; role: string; status: string; designation: string | null };
  base: string;
  designation: string;
  endsOn: string; // "" = no end date; otherwise YYYY-MM-DD, in the future
  today: string;  // YYYY-MM-DD
}
export type ExtraRoleDecision = { ok: true; base: Role; designation: string | null; endsAt: string | null } | { ok: false; message: string };

/** Another role for the same person in the same school (a teacher who is also a parent): one account, never two. */
export function decideExtraRole(i: ExtraRoleInput): ExtraRoleDecision {
  if (i.target.userId === i.actorUserId) return { ok: false, message: "You cannot give yourself a role. Ask another principal." };
  if (i.target.status !== "active") return { ok: false, message: "This person's account is not active." };
  if (!isRole(i.base) || !SCHOOL_MANAGED_BASES.includes(i.base)) return { ok: false, message: "Choose a role the school manages." };
  const designation = i.designation === "" ? null : i.designation;
  if (designation && !designationsFor(i.base).some((d) => d.key === designation)) return { ok: false, message: "That role does not fit." };
  if (i.base === i.target.role && designation === i.target.designation) return { ok: false, message: "That is already their main role." };
  if (i.endsOn !== "" && !(/^\d{4}-\d{2}-\d{2}$/.test(i.endsOn) && i.endsOn > i.today)) return { ok: false, message: "The end date must be in the future." };
  return { ok: true, base: i.base, designation, endsAt: i.endsOn ? `${i.endsOn}T23:59:59+05:30` : null };
}

export interface GrantInput { actorUserId: string; target: { userId: string; status: string }; permission: string; days: number; reason: string }
export type GrantDecision = { ok: true } | { ok: false; message: string };

/** Direct temporary access by someone who may grant it (lib/authz mayGrant checks the actor holds it school-wide). */
export function decideGrant(i: GrantInput, actorMayGrant: (permission: string) => boolean): GrantDecision {
  if (i.target.userId === i.actorUserId) return { ok: false, message: "You cannot give yourself access." };
  if (i.target.status !== "active") return { ok: false, message: "This person's account is not active." };
  if (!Number.isInteger(i.days) || i.days < 1 || i.days > 90) return { ok: false, message: "Choose between 1 and 90 days." };
  if (i.reason.trim().length < 5) return { ok: false, message: "Say why (at least a few words): it goes in the audit log." };
  if (!isDelegable(i.permission)) return { ok: false, message: "That permission cannot be given as temporary access." };
  if (!actorMayGrant(i.permission)) return { ok: false, message: "You can only give access you hold yourself, across the whole school." };
  return { ok: true };
}
