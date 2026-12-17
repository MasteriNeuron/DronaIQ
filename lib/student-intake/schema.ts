import { z } from "zod";
import { email, isoDate, phone } from "@/lib/modules/common";

/**
 * What a family fills on the student details form, and how it becomes a student record after two checks.
 * DPDP: only what the school needs to admit and look after the child. No Aadhaar number is asked for or stored
 * (the student schema rejects it too).
 */

const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());
const name = z.string().trim().min(2, "enter the full name").max(120);

const parent = z.object({
  name: opt(name),
  phone: opt(phone),
  email: opt(email),
  occupation: opt(z.string().trim().max(80)),
});

export const intakeData = z.object({
  student: z.object({
    full_name: name,
    dob: isoDate.refine((d) => { const y = Number(d.slice(0, 4)); return y >= 1995 && Date.parse(d) <= Date.now(); }, "enter the real date of birth"),
    gender: z.enum(["male", "female", "other"]),
    blood_group: opt(z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"])),
    category: opt(z.enum(["general", "obc", "sc", "st", "ews", "other"])),
    previous_school: opt(z.string().trim().max(160)),
    medical_notes: opt(z.string().trim().max(1000)),
  }).strict(),
  father: parent.default({}),
  mother: parent.default({}),
  guardian: parent.extend({ relationship: opt(z.string().trim().max(40)) }).default({}),
  /** whose phone the school should use first */
  primary: z.enum(["father", "mother", "guardian"]),
  address: z.object({
    line1: z.string().trim().min(3, "enter the house and street").max(200),
    area: opt(z.string().trim().max(120)),
    city: z.string().trim().min(2, "enter the city or town").max(80),
    state: opt(z.string().trim().max(60)),
    pin: z.string().trim().regex(/^[1-9]\d{5}$/, "enter the 6-digit PIN code"),
  }).strict(),
  consent: z.literal(true, { message: "please tick the consent box" }),
}).strict().superRefine((d, ctx) => {
  const p = d[d.primary];
  if (!p.name) ctx.addIssue({ code: "custom", path: [d.primary, "name"], message: "enter the name of the main contact" });
  if (!p.phone && !p.email) ctx.addIssue({ code: "custom", path: [d.primary, "phone"], message: "enter a mobile number for the main contact" });
});
export type IntakeData = z.infer<typeof intakeData>;

/** Turns the posted form (flat field names like father.phone) into the nested object `intakeData` checks. */
export function fromFormData(f: FormData): unknown {
  const out: Record<string, unknown> = {};
  for (const [k, v] of f.entries()) {
    if (typeof v !== "string" || k.startsWith("$") || k === "hp" || k === "t") continue;
    const parts = k.split(".");
    if (parts.length > 2 || !/^[a-z_]+(\.[a-z_0-9]+)?$/.test(k)) continue;
    if (parts.length === 1) out[k] = k === "consent" ? v === "yes" : v;
    else { const [a, b] = parts as [string, string]; out[a] = { ...((out[a] as object) ?? {}), [b]: v }; }
  }
  return out;
}

/** The first problem in plain words, with the field it belongs to. */
export function firstProblem(e: z.ZodError): { field: string; message: string } {
  const i = e.issues[0]!;
  return { field: i.path.join("."), message: i.message };
}

const REL = { father: "father", mother: "mother", guardian: "legal_guardian" } as const;

/**
 * The student register entry made on approval: the student, the main contact as primary guardian, and the
 * enrollment in the section the link was made for. The other parent is returned to be linked second.
 */
export function toStudentCreate(d: IntakeData, o: { admissionNo: string; sessionId: string; sectionId: string; rollNo?: number | null }) {
  const main = d[d.primary];
  const others = (["father", "mother", "guardian"] as const).filter((k) => k !== d.primary && d[k].name && (d[k].phone || d[k].email));
  const address_json = Object.fromEntries(Object.entries(d.address).filter(([, v]) => v));
  return {
    create: {
      student: {
        admission_no: o.admissionNo, full_name: d.student.full_name, dob: d.student.dob, gender: d.student.gender,
        blood_group: d.student.blood_group ?? null, category: d.student.category ?? null, medical_notes: d.student.medical_notes ?? null, address_json,
      },
      guardian: {
        full_name: main.name!, ...(main.phone ? { phone: main.phone } : {}), ...(main.email ? { email: main.email } : {}),
        ...(main.occupation ? { occupation: main.occupation } : {}), relationship: REL[d.primary],
      },
      enrollment: { academic_session_id: o.sessionId, section_id: o.sectionId, roll_no: o.rollNo ?? null },
    },
    moreGuardians: others.map((k) => ({
      full_name: d[k].name!, ...(d[k].phone ? { phone: d[k].phone } : {}), ...(d[k].email ? { email: d[k].email } : {}),
      ...(d[k].occupation ? { occupation: d[k].occupation } : {}), relationship: REL[k],
    })),
  };
}
