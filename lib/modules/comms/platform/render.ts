export class TemplateError extends Error {
  constructor(readonly code: "missing_variable" | "undeclared_variable") { super(code); this.name = "TemplateError"; }
}

export interface TemplateText { subject: string | null; body: string; variable_keys: readonly string[] }

const PLACEHOLDER = /\{\{\s*([a-z][a-z0-9_]{0,40})\s*\}\}/g;

/** Strict rendering: every placeholder must be declared and must have a non-empty value. Values are plain text and capped at 1000 characters. */
export function renderTemplate(t: TemplateText, vars: Record<string, unknown>): { subject: string | null; body: string } {
  const fill = (text: string) => text.replace(PLACEHOLDER, (_m, key: string) => {
    if (!t.variable_keys.includes(key)) throw new TemplateError("undeclared_variable");
    const v = vars[key];
    const s = typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
    if (!s.trim()) throw new TemplateError("missing_variable");
    return s.slice(0, 1000);
  });
  return { subject: t.subject == null ? null : fill(t.subject), body: fill(t.body) };
}
