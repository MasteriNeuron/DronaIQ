import { z } from "zod";
import { email, isoDate, phone, uuid } from "../common";
import { INVITABLE_ROLES } from "@/lib/auth/rbac";

const base = {
  employee_code: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9/_-]*$/, "letters, digits, / - _ only"),
  full_name: z.string().trim().min(1).max(120),
  email: email.nullable().default(null),
  phone: phone.nullable().default(null),
  designation: z.string().trim().max(80).nullable().default(null),
  department: z.string().trim().max(80).nullable().default(null),
  staff_category: z.enum(["teaching", "non_teaching", "admin"]).default("teaching"),
  joining_date: isoDate.nullable().default(null),
  status: z.enum(["active", "on_leave", "exited"]).default("active"),
};

export const staffCreate = z.object(base).strict();
export const staffPatch = z.object({ ...base, email: email.nullable(), phone: phone.nullable(), designation: z.string().trim().max(80).nullable(),
  department: z.string().trim().max(80).nullable(), staff_category: base.staff_category.unwrap(), joining_date: isoDate.nullable(), status: base.status.unwrap() }).partial().strict();

export const staffFilters = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(["active", "on_leave", "exited"]).optional(),
  staff_category: z.enum(["teaching", "non_teaching", "admin"]).optional(),
});

export const assignmentInput = z.object({
  academic_session_id: uuid, section_id: uuid, subject_id: uuid.nullable().default(null), is_class_teacher: z.boolean().default(false),
}).strict().refine((a) => !a.is_class_teacher || a.subject_id === null, { message: "a class-teacher assignment has no subject", path: ["subject_id"] });

export const invitationCreate = z.object({
  email: email.optional(),
  phone: phone.optional(),
  role: z.enum(INVITABLE_ROLES),
  target_entity_type: z.enum(["staff", "guardian", "student"]).nullable().default(null),
  target_entity_id: uuid.nullable().default(null),
  expires_in_days: z.number().int().min(1).max(30).default(7),
  /** Campus-scoped invitations (staff only); empty = school-wide. The database checks the inviter may grant them. */
  campus_ids: z.array(uuid).max(10).default([]),
}).strict()
  .refine((i) => i.email || i.phone, { message: "an email or phone is required", path: ["email"] })
  .refine((i) => (i.target_entity_type === null) === (i.target_entity_id === null), { message: "target type and id go together", path: ["target_entity_id"] })
  .refine((i) => i.target_entity_type === null
    || (i.target_entity_type === "guardian" && i.role === "parent")
    || (i.target_entity_type === "student" && i.role === "student")
    || (i.target_entity_type === "staff" && ["principal", "admin_staff", "accountant", "teacher"].includes(i.role)),
    { message: "role does not match the invited record", path: ["role"] });

export const invitationAccept = z.object({ token: z.string().min(20).max(200) }).strict();
export const invitationFilters = z.object({ status: z.enum(["pending", "accepted", "revoked", "expired"]).optional() });
