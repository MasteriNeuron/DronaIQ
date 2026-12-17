import { z } from "zod";
import type { Permission } from "@/lib/auth/rbac";

/**
 * The approval workflows (step 6). Each kind says who may raise it, who may decide it, which department's portal shows
 * it, and the shape of what is raised. The database (`approval_decide`) applies the effect in the same transaction and
 * refuses the requester and the subject; the engine checks the decide permission within scope first.
 */
export type DepartmentKind = "examinations" | "admissions" | "finance" | "hr" | "library" | "transport" | "reception" | "medical";

export const KINDS = ["guardian_verification", "student_transfer", "promotion", "substitution", "access_grant", "leave", "payroll"] as const;
export type Kind = (typeof KINDS)[number];
/** Kinds stored in approval_requests. Leave and payroll keep their own tables and statuses (their decisions are guarded by triggers). */
export const REQUEST_KINDS = ["guardian_verification", "student_transfer", "promotion", "substitution", "access_grant"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export interface KindDef {
  label: string;
  raise: Permission;
  decide: Permission;
  departments: readonly DepartmentKind[];
  note: string;
}

export const KIND: Readonly<Record<Kind, KindDef>> = {
  guardian_verification: { label: "Guardian verification", raise: "guardians:verify_request", decide: "guardians:verify", departments: ["reception", "admissions"], note: "Confirms a parent or guardian really is the student's, before they see records or collect the child." },
  student_transfer: { label: "Student transfer", raise: "transfers:request", decide: "transfers:approve", departments: ["admissions"], note: "Section change, campus change or leaving the school." },
  promotion: { label: "Promotion of a section", raise: "promotion:request", decide: "promotion:execute", departments: ["examinations"], note: "Results are checked before the section moves up; the principal then runs the promotion." },
  substitution: { label: "Substitute teacher", raise: "workflows:request", decide: "substitutes:assign", departments: ["hr"], note: "Covers an absent teacher's period. A teacher never assigns themselves." },
  access_grant: { label: "Temporary access", raise: "workflows:request", decide: "access:grant", departments: [], note: "One permission, for up to 90 days, then it stops by itself." },
  leave: { label: "Staff leave", raise: "hr:staff", decide: "leave:approve", departments: ["hr"], note: "Nobody decides their own leave." },
  payroll: { label: "Payroll approval", raise: "payroll:manage", decide: "payroll:approve", departments: ["finance"], note: "Whoever prepared a payroll cannot approve it." },
};

const uuid = z.uuid();
const reason = z.string().trim().min(3).max(1000);

/** What each request kind needs when it is raised. Unknown keys are dropped. */
export const RAISE_SCHEMA = {
  guardian_verification: z.object({ studentGuardianId: uuid, method: z.enum(["document", "in_person", "phone_call", "school_record"]), evidenceNote: reason }),
  student_transfer: z.discriminatedUnion("transferKind", [
    z.object({ transferKind: z.literal("section_change"), studentId: uuid, toSectionId: uuid, reason, effectiveOn: z.iso.date() }),
    z.object({ transferKind: z.literal("campus_change"), studentId: uuid, toCampusId: uuid, reason, effectiveOn: z.iso.date() }),
    z.object({ transferKind: z.literal("outgoing"), studentId: uuid, destinationSchool: z.string().trim().min(2).max(200), reason, effectiveOn: z.iso.date() }),
  ]),
  promotion: z.object({ fromSectionId: uuid, toSessionId: uuid, reason }),
  substitution: z.object({ timetableSlotId: uuid, substitutionDate: z.iso.date(), absentStaffId: uuid, substituteStaffId: uuid, reason }),
  access_grant: z.object({ membershipId: uuid, permission: z.string().regex(/^[a-z_]+:[a-z_.]+$/), days: z.number().int().min(1).max(90), scopeKind: z.enum(["school", "campus", "department", "class", "section", "subject", "student"]).default("school"), scopeRef: uuid.nullable().default(null), reason }),
} as const;
export type RaiseInput<K extends RequestKind> = z.infer<(typeof RAISE_SCHEMA)[K]>;

export const isRequestKind = (v: unknown): v is RequestKind => typeof v === "string" && (REQUEST_KINDS as readonly string[]).includes(v);
export const kindsForDepartment = (d: DepartmentKind) => KINDS.filter((k) => KIND[k].departments.includes(d));

/** Turns a database error from approval_decide into a message a person can act on (never the raw text). */
export function decisionError(code: string | undefined): { status: number; message: string } {
  switch (code) {
    case "42501": return { status: 403, message: "You cannot decide this request (you raised it, it is about you, or your role does not allow it)." };
    case "P0404": return { status: 404, message: "That request was not found in your school." };
    case "P0409": return { status: 409, message: "That request was already decided or has expired." };
    default: return { status: 500, message: "The decision could not be saved. Please try again." };
  }
}
