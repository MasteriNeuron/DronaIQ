import type { IntakeData } from "./schema";

/** One spreadsheet row per form, for checking offline in Excel. Cells that Excel would run as formulas are quoted. */
const COLS: [string, (d: IntakeData) => string | undefined][] = [
  ["Student name", (d) => d.student.full_name], ["Date of birth", (d) => d.student.dob], ["Gender", (d) => d.student.gender],
  ["Blood group", (d) => d.student.blood_group], ["Category", (d) => d.student.category], ["Previous school", (d) => d.student.previous_school],
  ["Father", (d) => d.father.name], ["Father mobile", (d) => d.father.phone], ["Father email", (d) => d.father.email], ["Father occupation", (d) => d.father.occupation],
  ["Mother", (d) => d.mother.name], ["Mother mobile", (d) => d.mother.phone], ["Mother email", (d) => d.mother.email], ["Mother occupation", (d) => d.mother.occupation],
  ["Guardian", (d) => d.guardian.name], ["Guardian relation", (d) => d.guardian.relationship], ["Guardian mobile", (d) => d.guardian.phone], ["Main contact", (d) => d.primary],
  ["Address", (d) => d.address.line1], ["Area", (d) => d.address.area], ["City", (d) => d.address.city], ["State", (d) => d.address.state], ["PIN", (d) => d.address.pin],
  ["Medical notes", (d) => d.student.medical_notes],
];

export function cell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function intakeCsv(rows: { section: string; status: string; submitted: string; data: IntakeData }[]): string {
  const head = ["Section", "Status", "Submitted on", ...COLS.map(([h]) => h)];
  const body = rows.map((r) => [r.section, r.status, r.submitted.slice(0, 10), ...COLS.map(([, f]) => f(r.data))].map(cell).join(","));
  return "\uFEFF" + [head.map(cell).join(","), ...body].join("\r\n") + "\r\n";
}
