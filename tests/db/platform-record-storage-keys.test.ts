import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";

/** Columns the general media route may still sign: website publication media, which is not a record attachment. */
const PUBLICATION = ["campus_media.storage_key", "site_assets.storage_key"];
const T = "00000000-0000-4000-8000-0000000000a1", OTHER = "00000000-0000-4000-8000-0000000000b1";

let db: PGlite, columns: Array<{ table: string; column: string }>;
const managed = async (key: string, tenant = T) => (await db.query<{ m: boolean }>("select public.docs_storage_key_managed_v1($1,$2) m", [tenant, key])).rows[0]!.m;

beforeAll(async () => {
  db = await createDb();
  columns = (await db.query<{ table: string; column: string }>(`
    select table_name "table", column_name "column" from information_schema.columns
     where table_schema='public' and column_name ~ '(storage_key|object_key|file_key|s3_key|storage_path|photo_path)$' order by 1, 2`)).rows;
  await db.exec("set session_replication_role = replica");
}, 240_000);

describe("private file keys", () => {
  it("every stored-file column is either record-owned (never signed by the general route) or publication media", async () => {
    expect(columns.length).toBeGreaterThan(15);
    for (const { table, column } of columns) {
      const name = `${table}.${column}`;
      // Only the key lookup is under test, so the row is reduced to tenant and key.
      await db.exec(`do $$ declare r record; begin
        for r in select conname from pg_constraint where conrelid='public.${table}'::regclass and contype='c' loop execute format('alter table public.${table} drop constraint %I', r.conname); end loop;
        for r in select a.attname from pg_attribute a where a.attrelid='public.${table}'::regclass and a.attnum>0 and not a.attisdropped and a.attnotnull and not a.atthasdef
                  and not exists (select 1 from pg_index i where i.indrelid=a.attrelid and i.indisprimary and a.attnum = any(i.indkey))
          loop execute format('alter table public.${table} alter column %I drop not null', r.attname); end loop;
      end $$`);
      const key = `tenants/${T}/private/${table}-${column}.pdf`;
      const needsId = (await db.query(`select 1 from information_schema.columns where table_schema='public' and table_name=$1 and column_name='id' and column_default is null`, [table])).rows.length > 0;
      await db.query(`insert into public.${table} (${needsId ? "id, " : ""}tenant_id, ${column}) values (${needsId ? "gen_random_uuid(), " : ""}$1, $2)`, [T, key]);
      expect(await managed(key), name).toBe(!PUBLICATION.includes(name));
      expect(await managed(key, OTHER), name).toBe(false);
    }
  });
});
