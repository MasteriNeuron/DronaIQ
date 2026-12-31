import { deflateRawSync } from "node:zlib";
import { toCsv } from "../bulk-import/csv";

type Any = Record<string, unknown>;
export interface ReportColumn { key: string; label: string; type: "text" | "count" | "number" | "percent" | "money" }
export interface ReportResult { report: string; label: string; columns: ReportColumn[]; rows: Any[]; meta: Any }

const WITHHELD = "withheld";
const rupees = (paise: unknown) => (typeof paise === "number" ? (paise / 100).toFixed(2) : paise);

/** One cell as a person reads it: money in rupees, a withheld cell as the word "withheld" (never as a zero, never blank), other empty cells blank. */
function cell(col: ReportColumn, row: Any): string | number | null {
  const v = row[col.key];
  if (row.suppressed === true && col.type !== "text") return WITHHELD;
  if (v === null || v === undefined) return col.type === "text" || col.key === "group" ? "" : (col.type === "count" ? WITHHELD : "");
  if (col.type === "money") return rupees(v) as string;
  if (typeof v === "number") return v;
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

export function reportTable(r: ReportResult): { headers: string[]; rows: (string | number | null)[][] } {
  return {
    headers: r.columns.map((c) => (c.type === "money" ? `${c.label} (INR)` : c.label)),
    rows: r.rows.map((row) => r.columns.map((c) => cell(c, row))),
  };
}

export function reportNotes(r: ReportResult): string[] {
  const m = r.meta as Any;
  const out = [`Report: ${r.label}`, `Generated: ${String(m.generated_at ?? "")}`, `Minimum group size: ${String(m.min_group_size ?? "")}`];
  if (Number(m.suppressed_rows) > 0) out.push(`${String(m.suppressed_rows)} row(s) withheld because they describe fewer people than the minimum group size, or would let a withheld group be worked out.`);
  if (m.campus_filter_applied) out.push("Covers the campuses this person is allowed to see, not the whole school.");
  return out;
}

export function reportCsv(r: ReportResult): string {
  const t = reportTable(r);
  const notes = reportNotes(r).filter((n) => /withheld|Covers/.test(n));
  return toCsv(t.headers, [...t.rows, ...(notes.length ? [[], ...notes.map((n) => ["Note", n])] : [])]);
}

// ---- A minimal .xlsx writer: a zip of stored (uncompressed) entries holding plain XML. No spreadsheet library is installed, and none is needed for flat tables. ----
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(buf: Buffer): number { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zip(files: { name: string; data: Buffer }[], deflate = false): Buffer {
  const locals: Buffer[] = [], centrals: Buffer[] = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8"), crc = crc32(f.data), body = deflate ? deflateRawSync(f.data) : f.data, method = deflate ? 8 : 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(method, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, body);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(method, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// XML 1.0 forbids most control characters; anything else is escaped.
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (i: number) => { let s = "", n = i + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const cellXml = (v: string | number | null, r: number, c: number, bold = false) => {
  const ref = `${colName(c)}${r}`, s = bold ? ' s="1"' : "";
  if (v === null || v === "") return `<c r="${ref}"${s}/>`;
  return typeof v === "number" && Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
};
const sheetXml = (rows: (string | number | null)[][], header = true) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row, ri) => `<row r="${ri + 1}">${row.map((v, ci) => cellXml(v, ri + 1, ci, header && ri === 0)).join("")}</row>`).join("")}</sheetData></worksheet>`;

export function reportXlsx(r: ReportResult): Buffer {
  const t = reportTable(r), about = reportNotes(r).map((n) => [n]);
  const params = Object.entries((r.meta.params as Any) ?? {}).map(([k, v]) => [`Filter ${k}`, String(v)]);
  const files = [
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/><sheet name="About" sheetId="2" r:id="rId2"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>` },
    { name: "xl/worksheets/sheet1.xml", data: sheetXml([t.headers, ...t.rows]) },
    { name: "xl/worksheets/sheet2.xml", data: sheetXml([...about, ...params], false) },
  ].map((f) => ({ name: f.name, data: Buffer.from(f.data, "utf8") }));
  return zip(files, true);
}

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export function reportFile(r: ReportResult, format: "csv" | "xlsx", stamp: string): { filename: string; contentType: string; body: Buffer } {
  const base = `${r.report}-${stamp}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  return format === "csv"
    ? { filename: `${base}.csv`, contentType: "text/csv; charset=utf-8", body: Buffer.from("﻿" + reportCsv(r), "utf8") }
    : { filename: `${base}.xlsx`, contentType: XLSX_TYPE, body: reportXlsx(r) };
}
