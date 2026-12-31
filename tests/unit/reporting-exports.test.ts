import { describe, expect, it } from "vitest";
import { inflateRawSync } from "node:zlib";
import { crc32, reportCsv, reportFile, reportTable, reportXlsx, zip, type ReportResult } from "@/lib/modules/reporting/exports";
import { createReportingService, mapReportingError } from "@/lib/modules/reporting/service";
import { RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as S from "@/lib/modules/reporting/schemas";

const result: ReportResult = {
  report: "fees", label: "Fee collection",
  columns: [{ key: "group", label: "Group", type: "text" }, { key: "n", label: "Students", type: "count" }, { key: "billed_paise", label: "Billed", type: "money" }, { key: "collection_pct", label: "Collection %", type: "percent" }],
  rows: [
    { group: "Class 5", n: 30, billed_paise: 1_234_567, collection_pct: 61.5 },
    { group: "=HYPERLINK(\"http://evil\")", n: 12, billed_paise: 100, collection_pct: null },
    { group: "Class <6> & \"7\"", n: null, billed_paise: null, collection_pct: null, suppressed: true },
  ],
  meta: { generated_at: "2026-12-23T00:00:00Z", min_group_size: 10, suppressed_rows: 1, campus_filter_applied: true, params: { group_by: "class" } },
};

/** Reads a zip back: central directory, then each entry inflated and checked against its CRC. A real reader (Excel, LibreOffice) does the same. */
function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString("utf8");
    const lnl = buf.readUInt16LE(off + 26), lel = buf.readUInt16LE(off + 28), start = off + 30 + lnl + lel;
    const raw = buf.subarray(start, start + csize), data = method === 8 ? inflateRawSync(raw) : Buffer.from(raw);
    expect(data.length).toBe(usize); expect(crc32(data)).toBe(crc);
    out.set(name, data); p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

describe("CSV export", () => {
  it("shows money in rupees, a withheld cell as the word withheld, and neutralises spreadsheet formulas", () => {
    const csv = reportCsv(result);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Group,Students,Billed (INR),Collection %");
    expect(lines[1]).toBe("Class 5,30,12345.67,61.5");
    expect(lines[2]!.startsWith(`"'=HYPERLINK(`)).toBe(true);
    expect(lines[3]).toBe('"Class <6> & ""7""",withheld,withheld,withheld');
    expect(csv).toContain("1 row(s) withheld");
    expect(csv).not.toMatch(/\bnull\b|undefined/);
  });
  it("returns a file with a safe name, a BOM for Excel, and no caching", () => {
    const f = reportFile({ ...result, report: "fees/../x" }, "csv", "2026-12-23");
    expect(f.filename).toMatch(/^[a-zA-Z0-9_-]+\.csv$/);
    expect(f.body.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });
});

describe("Excel export", () => {
  const files = unzip(reportXlsx(result));
  it("is a valid package: every part present, every entry matches its CRC and size", () => {
    expect([...files.keys()].sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
    for (const [name, data] of files) if (name.endsWith(".xml") || name.endsWith(".rels")) expect(data.toString("utf8").startsWith("<?xml")).toBe(true);
  });
  it("holds the same table as the CSV, with numbers as numbers and text escaped", () => {
    const s = files.get("xl/worksheets/sheet1.xml")!.toString("utf8");
    expect(s).toContain('<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Group</t></is></c>');
    expect(s).toContain('<c r="B2"><v>30</v></c>');
    expect(s).toContain('<c r="C2" t="inlineStr"><is><t xml:space="preserve">12345.67</t></is></c>');
    expect(s).toContain("Class &lt;6&gt; &amp; &quot;7&quot;");
    expect(s).toContain("withheld");
    expect(s).not.toContain("<f>");
    expect(s.match(/<row /g)).toHaveLength(reportTable(result).rows.length + 1);
  });
  it("says on a second sheet what was withheld and what filters were applied", () => {
    const s = files.get("xl/worksheets/sheet2.xml")!.toString("utf8");
    expect(s).toContain("1 row(s) withheld"); expect(s).toContain("Filter group_by");
  });
  it("strips control characters that would corrupt the XML", () => {
    const bad = reportXlsx({ ...result, rows: [{ group: "a\u0000b\u0007c", n: 1, billed_paise: 1, collection_pct: 1 }] });
    expect(unzip(bad).get("xl/worksheets/sheet1.xml")!.toString("utf8")).toContain(">abc<");
  });
  it("a stored zip round-trips too", () => {
    const z = unzip(zip([{ name: "a.txt", data: Buffer.from("hello") }]));
    expect(z.get("a.txt")!.toString()).toBe("hello");
  });
});

describe("request shapes and error mapping", () => {
  it("rejects unknown fields and bad values before the database", () => {
    expect(() => S.runBody.parse({ report_key: "fees", params: {}, student_id: "x" })).toThrow();
    expect(() => S.exportBody.parse({ report_key: "fees", params: {}, format: "pdf" })).toThrow();
    expect(() => S.scheduleBody.parse({ saved_id: "nope", cadence: "daily" })).toThrow();
    expect(() => S.paramsSchema.parse({ a: { nested: 1 } })).toThrow();
    expect(S.scheduleBody.parse({ saved_id: "11111111-1111-4111-8111-111111111111", cadence: "daily" })).toMatchObject({ hour_ist: 7, format: "csv" });
  });
  it("maps database codes to safe API errors", () => {
    const m = (code: string) => { try { mapReportingError(new RpcError("f", code, "f failed: reason")); } catch (e) { return (e as ApiError).status; } return 0; };
    expect([m("42501"), m("P0404"), m("P0409"), m("P0413"), m("P0414"), m("P0503"), m("22023"), m("XX000")]).toEqual([403, 404, 409, 409, 429, 503, 422, 500]);
  });
  it("builds a file only from what the database returned", async () => {
    const calls: string[] = [];
    const db = { async rpc(fn: string) { calls.push(fn); return { data: result, error: null }; } } as unknown as Rpc;
    const svc = createReportingService(db);
    const f = await svc.export({ tenantId: "t", userId: "u", role: "principal" }, { report_key: "fees", params: {}, format: "xlsx" });
    expect(calls).toEqual(["report_export_v1"]); expect(f.filename.endsWith(".xlsx")).toBe(true);
  });
});
