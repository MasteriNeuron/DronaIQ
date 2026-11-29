import {
  BASE_MONTHLY_RUPEES, bandFor, DEFAULT_STUDENTS, EXTENSIONS, GST_PERCENT, MAX_STUDENTS, MIN_STUDENTS, PER_STUDENT_MONTHLY_RUPEES,
  SWITCH_CREDIT_MAX_MONTHS, type ExtensionConfig,
} from "./config";

/** All arithmetic is in integer paise: no floating-point drift on money. */
export const toPaise = (rupees: number) => Math.round(rupees * 100);

export const clampStudents = (n: number): number =>
  Number.isFinite(n) ? Math.min(MAX_STUDENTS, Math.max(MIN_STUDENTS, Math.floor(n))) : DEFAULT_STUDENTS;

export const clampCreditMonths = (n: number): number =>
  Number.isFinite(n) ? Math.min(SWITCH_CREDIT_MAX_MONTHS, Math.max(0, Math.floor(n))) : 0;

/** Monthly price of one extension for a school of this size, in paise (0 for metered services). */
export function extensionPaise(e: ExtensionConfig, students: number): number {
  const p = e.pricing;
  if (p.kind === "metered") return 0;
  if (p.kind === "per_student") return Math.max(toPaise(p.minRupees), students * toPaise(p.perStudentRupees));
  return toPaise(p[bandFor(students)]);
}

export interface QuoteInput { students: number; extensions: string[]; creditMonths?: number }
export interface QuoteLine { key: string; label: string; paise: number }
export interface Quote {
  students: number;
  lines: QuoteLine[];
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
  extensions: string[];
  creditMonths: number;
  /** What the credited months are worth, GST-inclusive. */
  creditValuePaise: number;
}

export function quote(input: QuoteInput, extensionCatalog: ExtensionConfig[] = EXTENSIONS): Quote {
  const students = clampStudents(input.students);
  const creditMonths = clampCreditMonths(input.creditMonths ?? 0);
  // Unknown / duplicate keys are ignored, so a tampered URL or state can't change the price.
  const chosen = extensionCatalog.filter((e, i, all) => input.extensions.includes(e.key) && all.findIndex((x) => x.key === e.key) === i);

  const lines: QuoteLine[] = [
    { key: "base", label: "Platform base", paise: toPaise(BASE_MONTHLY_RUPEES) },
    { key: "students", label: `${students.toLocaleString("en-IN")} students × ₹${PER_STUDENT_MONTHLY_RUPEES}`, paise: students * toPaise(PER_STUDENT_MONTHLY_RUPEES) },
    ...chosen.map((e) => ({ key: e.key, label: e.pricing.kind === "metered" ? `${e.label} (metered)` : e.label, paise: extensionPaise(e, students) })),
  ];
  const subtotalPaise = lines.reduce((s, l) => s + l.paise, 0);
  const gstPaise = Math.floor((subtotalPaise * GST_PERCENT + 50) / 100); // round half up, integer-only
  const totalPaise = subtotalPaise + gstPaise;
  return { students, lines, subtotalPaise, gstPaise, totalPaise, extensions: chosen.map((e) => e.key), creditMonths, creditValuePaise: totalPaise * creditMonths };
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** ₹1,49,900 style (Indian digit grouping); decimals only when there are paise. */
export const formatPaise = (paise: number) => inr.format(paise / 100);

export function quoteWhatsAppMessage(q: Quote): string {
  const ext = q.extensions.length ? ` + ${q.extensions.length} extension(s)` : "";
  const credit = q.creditMonths ? ` I have ${q.creditMonths} month(s) prepaid with my current vendor.` : "";
  return `Hello DronaIQ, I'd like to get started. My school has about ${q.students} students${ext}. Estimated ${formatPaise(q.totalPaise)}/month incl. 18% GST.${credit}`;
}
