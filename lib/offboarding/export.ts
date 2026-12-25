import { createHash } from "node:crypto";

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;
const PAGE = 500;

/**
 * One school's records as JSON lines: {"table":…,"row":…} per record, then one {"manifest":…} line with the row count,
 * byte size and SHA-256 of each table. Storage files are not included (the manifest says so). The database strips
 * secret columns, refuses a school that is not offboarded and records each table read.
 */
export async function* exportSchool(rpc: Rpc, actorId: string, tenantId: string): AsyncGenerator<string> {
  const who = { p_actor: actorId, p_tenant_id: tenantId };
  const startedAt = new Date().toISOString();
  const listed = (await rpc("hq_school_export_tables", who)) as { table_name: string; row_count: number | string }[];
  const tables: { table: string; rows: number; bytes: number; sha256: string }[] = [];
  for (const { table_name: table, row_count } of listed) {
    const hash = createHash("sha256");
    let rows = 0, bytes = 0;
    for (let offset = 0; ; offset += PAGE) {
      const page = (await rpc("hq_school_export_rows", { ...who, p_table: table, p_limit: PAGE, p_offset: offset })) as unknown[];
      for (const row of page) {
        const line = `${JSON.stringify({ table, row })}\n`;
        hash.update(line);
        bytes += Buffer.byteLength(line);
        rows += 1;
        yield line;
      }
      if (page.length < PAGE) break;
    }
    // A short or long table means the school changed or a page was lost: fail instead of issuing a wrong manifest.
    if (rows !== Number(row_count)) throw new Error(`export row count mismatch in ${table}`);
    tables.push({ table, rows, bytes, sha256: hash.digest("hex") });
  }
  const manifest = { tenantId, exporter: actorId, startedAt, storageFilesIncluded: false, tables };
  const sha256 = createHash("sha256").update(JSON.stringify(manifest)).digest("hex");
  await rpc("hq_record_school_export", { ...who, p_manifest_sha256: sha256, p_tables: tables.length, p_rows: tables.reduce((n, t) => n + t.rows, 0) });
  yield `${JSON.stringify({ manifest, sha256 })}\n`;
}
