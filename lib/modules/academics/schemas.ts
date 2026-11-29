import { z } from "zod";
import { isoDate, uuid } from "../common";

const name = z.string().trim().min(1).max(120);
const code = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/, "letters, digits, - and _ only");

const session = z.object({ name: z.string().trim().min(3).max(40), starts_on: isoDate, ends_on: isoDate }).strict()
  .refine((s) => s.ends_on > s.starts_on, { message: "ends_on must be after starts_on", path: ["ends_on"] });
const wing = z.object({ name, sort_order: z.number().int().min(0).max(999).default(0) }).strict();
const klass = z.object({ wing_id: uuid.nullable().default(null), name, code, sort_order: z.number().int().min(0).max(999).default(0) }).strict();
const section = z.object({ class_id: uuid, name: z.string().trim().min(1).max(20), capacity: z.number().int().min(1).max(200).nullable().default(null), room_label: z.string().trim().max(40).nullable().default(null) }).strict();
const subject = z.object({ name, code, subject_type: z.enum(["core", "elective", "language", "co_scholastic"]).default("core") }).strict();
const classSubject = z.object({ academic_session_id: uuid, class_id: uuid, subject_id: uuid, is_mandatory: z.boolean().default(true) }).strict();
const teacherAssignment = z.object({
  academic_session_id: uuid, staff_id: uuid, section_id: uuid, subject_id: uuid.nullable().default(null), is_class_teacher: z.boolean().default(false),
}).strict().refine((a) => !a.is_class_teacher || a.subject_id === null, { message: "a class-teacher assignment has no subject", path: ["subject_id"] });

/** One entry per academic entity: create schema, patch schema (immutable keys removed) and where it lives in the API. */
export const ACADEMIC_KINDS = {
  session: { create: session, patch: z.object({ name: z.string().trim().min(3).max(40), starts_on: isoDate, ends_on: isoDate }).partial().strict() },
  wing: { create: wing, patch: z.object({ name, sort_order: z.number().int().min(0).max(999) }).partial().strict() },
  class: { create: klass, patch: z.object({ wing_id: uuid.nullable(), name, code, sort_order: z.number().int().min(0).max(999) }).partial().strict() },
  section: { create: section, patch: z.object({ name: z.string().trim().min(1).max(20), capacity: z.number().int().min(1).max(200).nullable(), room_label: z.string().trim().max(40).nullable() }).partial().strict() },
  subject: { create: subject, patch: z.object({ name, code, subject_type: z.enum(["core", "elective", "language", "co_scholastic"]) }).partial().strict() },
  class_subject: { create: classSubject, patch: z.object({ is_mandatory: z.boolean() }).strict() },
  teacher_assignment: { create: teacherAssignment, patch: z.object({}).strict() },
} as const;

export type AcademicKind = keyof typeof ACADEMIC_KINDS;
export const isAcademicKind = (k: string): k is AcademicKind => Object.hasOwn(ACADEMIC_KINDS, k);

/** URL segment -> kind, e.g. /api/v1/academics/classes. */
export const KIND_BY_SEGMENT: Record<string, AcademicKind> = {
  sessions: "session", wings: "wing", classes: "class", sections: "section", subjects: "subject",
  "class-subjects": "class_subject", "teacher-assignments": "teacher_assignment",
};

export const listFilters = z.object({
  status: z.enum(["upcoming", "active", "archived"]).optional(),
  wing_id: uuid.optional(), class_id: uuid.optional(), academic_session_id: uuid.optional(),
  staff_id: uuid.optional(), section_id: uuid.optional(),
});

export const seedInput = z.object({
  session_name: z.string().trim().min(3).max(40).optional(),
  starts_on: isoDate.optional(), ends_on: isoDate.optional(),
}).strict();
