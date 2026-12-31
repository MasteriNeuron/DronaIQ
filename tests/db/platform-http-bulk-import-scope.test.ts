/**
 * Student CSV import over HTTP: re-uploading an existing admission number updates that record, so a campus-limited uploader may only do it inside their campuses.
 * Real route handlers, permission gate and SQL on PGlite (multi-campus fixture); only sign-in is replaced. All data is synthetic.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { POST as upload } from "@/app/api/v1/bulk-import/[entity]/route";

let db: PGlite;
const A = T.A;
const csv = (adm: string, name: string) => `admission_no,full_name,class_code,section,guardian_name,guardian_phone\n${adm},${name},SYN,A,Synthetic Guardian,9000000001`;
const send = async (user: string, body: unknown) =>
  hit(upload as never, httpReq("POST", "/api/v1/bulk-import/students", { user, tenant: A }, body), { params: Promise.resolve({ entity: "students" }) } as never) as Promise<{ status: number; json: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); await seedMulticampus(db); await seedEntitlements(db, [A]);
  await db.exec("set session_replication_role = replica");
  const one = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0]!.id;
  await db.exec(`insert into public.academic_sessions (tenant_id, name, starts_on, ends_on, is_active, status) values ('${A}', 'Synthetic 26-27', current_date - 200, current_date + 160, true, 'active')`);
  const klass = await one(`insert into public.classes (tenant_id, name, code) values ('${A}', 'Class Syn', 'SYN') returning id`);
  await db.exec(`insert into public.sections (tenant_id, class_id, name) values ('${A}', '${klass}', 'A')`);
  await db.exec("set session_replication_role = origin");
}, 300_000);

describe("student import stays inside the uploader's campuses", () => {
  it("refuses to update another campus's student and says so per row", async () => {
    // U.office is scoped to the north campus: admission A-1 is a main-campus student, A-14 is theirs
    const other = await send(U.office, { csv: csv("A-1", "Renamed By Other Campus"), dry_run: true });
    expect(other.status).toBe(200);
    expect(other.json.succeeded).toBe(0);
    expect(JSON.stringify(other.json.errors)).toContain("outside your campuses");
    const real = await send(U.office, { csv: csv("A-1", "Renamed By Other Campus") });
    expect(real.json.succeeded).toBe(0);
    const row = await db.query<{ full_name: string }>(`select full_name from public.students where tenant_id = '${A}' and admission_no = 'A-1'`);
    expect(row.rows[0]!.full_name).toBe("Synthetic 1");
  });

  it("still lets them update their own campus's student", async () => {
    const own = await send(U.office, { csv: csv("A-14", "Synthetic 14 Renamed"), dry_run: true });
    expect(own.status).toBe(200);
    expect(own.json.errors).toEqual([]);
    expect(own.json.succeeded).toBe(1);
  });
});
