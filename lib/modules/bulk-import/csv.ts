export const MAX_CSV_BYTES = 2_000_000;
export const MAX_CSV_ROWS = 5_000;

export class CsvError extends Error {
  constructor(message: string) { super(message); this.name = "CsvError"; }
}

/** RFC 4180 reader: quoted fields, escaped quotes, CRLF/LF, embedded newlines, UTF-8 BOM. Blank lines are skipped. */
export function parseCsv(input: string): string[][] {
  if (input.length > MAX_CSV_BYTES) throw new CsvError("file is too large (2 MB maximum)");
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const out: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, i = 0, touched = false;
  const endCell = () => { row.push(cell); cell = ""; touched = true; };
  const endRow = () => { endCell(); if (row.some((c) => c.trim() !== "")) out.push(row); row = []; touched = false; };
  while (i < text.length) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } quoted = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"' && cell === "") { quoted = true; touched = true; i++; continue; }
    if (ch === ",") { endCell(); i++; continue; }
    if (ch === "\r") { if (text[i + 1] === "\n") i++; endRow(); i++; continue; }
    if (ch === "\n") { endRow(); i++; continue; }
    cell += ch; i++;
  }
  if (quoted) throw new CsvError("unterminated quoted field");
  if (touched || cell !== "") endRow();
  if (out.length - 1 > MAX_CSV_ROWS) throw new CsvError(`too many rows (${MAX_CSV_ROWS} maximum per file)`);
  return out;
}

export const headerKey = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Turns rows into records keyed by normalised header. Reports missing required columns and duplicate headers up front. */
export function toRecords(rows: string[][], required: readonly string[]): { records: { line: number; data: Record<string, string> }[]; headers: string[] } {
  if (rows.length === 0) throw new CsvError("the file is empty");
  const headers = rows[0]!.map(headerKey);
  const dup = headers.find((h, i) => h && headers.indexOf(h) !== i);
  if (dup) throw new CsvError(`duplicate column "${dup}"`);
  const missing = required.filter((r) => !headers.includes(r));
  if (missing.length) throw new CsvError(`missing required column(s): ${missing.join(", ")}`);
  const records = rows.slice(1).map((r, idx) => ({
    line: idx + 2,
    data: Object.fromEntries(headers.map((h, c) => [h, (r[c] ?? "").trim()]).filter(([h]) => h)),
  }));
  return { records, headers };
}

/** Cells starting with = + - @ would run as formulas when opened in a spreadsheet; prefix them so exports are inert. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "string" ? v : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [headers.join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n") + "\r\n";
}
