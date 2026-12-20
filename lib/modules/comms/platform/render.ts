export class TemplateError extends Error {
  constructor(readonly code: "missing_variable" | "undeclared_variable") { super(code); this.name = "TemplateError"; }
}

export interface TemplateText { subject: string | null; body: string; variable_keys: readonly string[] }

const PLACEHOLDER = /\{\{\s*([a-z][a-z0-9_]{0,40})\s*\}\}/g;

/** Money arrives as whole paise (a variable named *_paise) and is shown as rupees in the Indian grouping, for example 12,50,000.50. */
export function formatRupees(paise: number): string {
  const neg = paise < 0, abs = Math.abs(Math.trunc(paise)), rupees = Math.floor(abs / 100), p = abs % 100;
  const r = String(rupees), head = r.slice(0, -3), tail = r.slice(-3);
  const grouped = (head ? head.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," : "") + tail;
  return `${neg ? "-" : ""}₹${grouped}${p ? "." + String(p).padStart(2, "0") : ""}`;
}

/** Strict rendering: every placeholder must be declared and must have a non-empty value. Values are plain text and capped at 1000 characters. */
export function renderTemplate(t: TemplateText, vars: Record<string, unknown>): { subject: string | null; body: string } {
  const fill = (text: string) => text.replace(PLACEHOLDER, (_m, key: string) => {
    if (!t.variable_keys.includes(key)) throw new TemplateError("undeclared_variable");
    const v = vars[key];
    const s = key.endsWith("_paise") && typeof v === "number" && Number.isFinite(v) ? formatRupees(v) : typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
    if (!s.trim()) throw new TemplateError("missing_variable");
    return s.slice(0, 1000);
  });
  return { subject: t.subject == null ? null : fill(t.subject), body: fill(t.body) };
}
