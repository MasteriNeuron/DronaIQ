/** Plain-language results for the registration steps. The server replies 200 even when it skips people, so the counts decide the message. */
type Bag = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const list = (v: unknown): Bag[] => (Array.isArray(v) ? (v as Bag[]) : []);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function describePopulate(res: Bag): string {
  const added = num(res.registered);
  const had = num(res.already_registered);
  const skipped = list(res.skipped).length;
  const parts = [`${plural(added, "student", "students")} registered`];
  if (had > 0) parts.push(`${had} already registered`);
  if (skipped > 0) parts.push(`${skipped} skipped`);
  return `${parts.join(", ")}.`;
}

export function describeEvaluate(res: Bag): string {
  const parts = [`${num(res.eligible)} eligible`];
  if (num(res.excepted) > 0) parts.push(`${num(res.excepted)} allowed by exception`);
  if (num(res.ineligible) > 0) parts.push(`${num(res.ineligible)} not eligible`);
  return `Eligibility checked: ${parts.join(", ")}. Next, confirm the eligible candidates.`;
}

export function describeAdmit(res: Bag): { ok: boolean; message: string } {
  const made = list(res.generated).length || num(res.generated) || num(res.created);
  const skipped = list(res.skipped);
  if (skipped.length === 0) return { ok: true, message: `Admit cards generated${made ? ` for ${plural(made, "student", "students")}` : ""}.` };
  const reasons = [...new Set(skipped.map((s) => String(s.reason ?? "not accepted")))].slice(0, 2).join("; ");
  const base = made > 0 ? `Admit cards generated for ${plural(made, "student", "students")}; ` : "No admit cards were generated; ";
  return { ok: made > 0, message: `${base}${skipped.length} skipped (${reasons}).` };
}

export type RegistrationRow = { id: string; status: string; eligibility_status: string };

/** Registrations that can be confirmed now: evaluated as eligible (or allowed by exception) and not yet confirmed. */
export function confirmable(rows: RegistrationRow[]): RegistrationRow[] {
  return rows.filter((r) => r.status === "registered" && (r.eligibility_status === "eligible" || r.eligibility_status === "excepted"));
}
