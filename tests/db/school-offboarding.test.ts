import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { exportSchool, type Rpc } from "@/lib/offboarding/export";

/** M35 archive-first school offboarding. Synthetic data only. */
const HQ = "0ff00000-0000-4000-8000-000000000001";
const id = (n: number) => `0ff00000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const HQ2 = id(2);
let db: PGlite;
let a: string;
let b: string;
const teacherA = id(11), teacherB = id(12);

const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const svc = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);
const seenBy = (user: string) => as(db, { role: "authenticated", userId: user }, () => q<{ tenant_id: string }>("select tenant_id from public.classes order by name"));

async function school(slug: string, user: string) {
  const [t] = await q<{ id: string }>("insert into public.tenants (slug, board, name, status) values ($1,'CBSE',$1,'active') returning id", [slug]);
  await q("insert into auth.users (id) values ($1) on conflict do nothing", [user]);
  await q("insert into public.tenant_memberships (tenant_id, user_id, role, status) values ($1,$2,'principal','active')", [t!.id, user]);
  const [w] = await q<{ id: string }>("insert into public.academic_wings (tenant_id, name) values ($1,'Senior') returning id", [t!.id]);
  await q("insert into public.classes (tenant_id, wing_id, name, code) values ($1,$2,$3,'X')", [t!.id, w!.id, `class-${slug}`]);
  return t!.id;
}

beforeAll(async () => {
  db = await createDb();
  await q("insert into auth.users (id) values ($1)", [HQ]);
  await q("insert into public.platform_admins (user_id, email, is_super) values ($1,'hq@example.test', true)", [HQ]);
  await q("insert into auth.users (id) values ($1)", [HQ2]);
  await q("insert into public.platform_admins (user_id, email, is_super) values ($1,'hq2@example.test', true)", [HQ2]);
  a = await school("offboard-a", teacherA);
  b = await school("offboard-b", teacherB);
}, 180_000);

const offboard = (tenant: string, confirm: string, actor = HQ) =>
  svc(() => q("select public.hq_offboard_school($1,$2,$3,'School asked in writing','ticket-1') r", [actor, tenant, confirm]));

const request = async (tenant: string, action: string, actor = HQ) =>
  (await svc(() => q<{ r: string }>("select public.hq_request_offboarding_action($1,$2,$3,'Agreed in ticket-1') r", [actor, tenant, action])))[0]!.r;
const decide = (tenant: string, req: string, actor = HQ2, ok = true) =>
  svc(() => q("select public.hq_decide_offboarding_action($1,$2,$3,$4)", [actor, tenant, req, ok]));
/** HQ asks, a second person approves. */
const approve = async (tenant: string, action: string) => decide(tenant, await request(tenant, action));

describe("school offboarding", () => {
  it("refuses a non-HQ actor, a wrong confirmation and a signed-in caller", async () => {
    expect(await denied(offboard(a, "offboard-a", teacherA))).toBe("42501");
    expect(await denied(offboard(a, "offboard-b"))).toBe("22023");
    expect(await denied(as(db, { role: "authenticated", userId: teacherA }, () => q("select public.hq_offboard_school($1,$2,'offboard-a','x','y')", [HQ, a])))).toBe("42501");
  });

  it("refuses a platform admin whose HQ role may not suspend schools, at the database too", async () => {
    const plain = id(3);
    await q("insert into auth.users (id) values ($1)", [plain]);
    await q("insert into public.platform_admins (user_id, email) values ($1,'plain@example.test')", [plain]);
    expect(await denied(offboard(a, "offboard-a", plain))).toBe("42501");
    for (const fn of ["hq_begin_school_retention($1,$2)", "hq_reinstate_school($1,$2,'x')", "hq_school_export_rows($1,$2,'classes',10,0)"]) {
      expect(await denied(svc(() => q(`select public.${fn}`, [plain, a]))), fn).toBe("42501");
    }
  });

  it("cannot export a school that is not offboarded", async () => {
    expect(await denied(svc(() => q("select public.hq_school_export_rows($1,$2,'classes',100,0)", [HQ, a])))).toBe("P0409");
  });

  it("revokes access for that school only", async () => {
    expect(await seenBy(teacherA)).toHaveLength(1);
    await offboard(a, "offboard-a");
    expect(await seenBy(teacherA)).toHaveLength(0);
    expect(await seenBy(teacherB)).toHaveLength(1);
    const [t] = await q<{ status: string }>("select status from public.tenants where id=$1", [a]);
    expect(t?.status).toBe("suspended");
    expect(await denied(offboard(a, "offboard-a"))).toBe("P0409");
  });

  it("cannot be undone by the status switch or by re-activating a membership", async () => {
    expect(await denied(svc(() => q("select public.hq_set_tenant_status($1,$2,'active')", [HQ, a])))).toBe("P0409");
    expect(await denied(q("update public.tenant_memberships set status='active' where tenant_id=$1", [a]))).toBe("P0409");
  });

  it("narrows every policy on every tenant table", async () => {
    const missing = await q<{ t: string }>(`
      select p.tablename || '.' || p.policyname t from pg_policies p
      where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
        and coalesce(p.qual,'') || coalesce(p.with_check,'') not like '%offboarded_tenant_ids%'
        and exists (select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=p.tablename and c.column_name='tenant_id')`);
    expect(missing).toEqual([]);
  });

  it("needs a second person before anything is exported or reinstated", async () => {
    const read = () => svc(() => q("select * from public.hq_school_export_tables($1,$2)", [HQ, a]));
    const reinstate = () => svc(() => q("select public.hq_reinstate_school($1,$2,'x')", [HQ, a]));
    expect(await denied(read())).toBe("P0409");
    expect(await denied(reinstate())).toBe("P0409");
    const req = await request(a, "export");
    expect(await denied(read())).toBe("P0409");
    expect(await denied(decide(a, req, HQ))).toBe("P0409");
    expect(await denied(decide(b, req))).toBe("P0409"); // b is not offboarded
    await decide(a, req, HQ2, false);
    expect(await denied(read())).toBe("P0409");
    expect(await denied(decide(a, req))).toBe("P0404");
    await approve(a, "export");
    expect(await read()).not.toHaveLength(0);
    // The approval is the requester's, for that action only.
    expect(await denied(svc(() => q("select * from public.hq_school_export_tables($1,$2)", [HQ2, a])))).toBe("P0409");
    expect(await denied(reinstate())).toBe("P0409");
    expect(await denied(q("update public.school_offboarding_approvals set requested_by=$1", [HQ2]))).toBe("55000");
    expect(await denied(q("delete from public.school_offboarding_approvals"))).toBe("55000");
  });

  it("exports only the named school, without secret columns, and records it", async () => {
    await q("insert into public.tenant_invitations (tenant_id, email, role, token_hash, expires_at, invited_by) values ($1,'x@example.test','teacher',repeat('a',64),now()+interval '1 day',$2)", [b, teacherB]).catch(() => undefined);
    const counts = await svc(() => q<{ table_name: string; row_count: string }>("select * from public.hq_school_export_tables($1,$2)", [HQ, a]));
    expect(counts.map((c) => c.table_name)).toContain("classes");
    let all = "";
    for (const c of counts) {
      const [r] = await svc(() => q<{ r: unknown[] }>("select public.hq_school_export_rows($1,$2,$3,1000,0) r", [HQ, a, c.table_name]));
      expect(r!.r.length).toBe(Number(c.row_count));
      all += JSON.stringify(r!.r);
    }
    expect(all).toContain("class-offboard-a");
    expect(all).not.toContain("class-offboard-b");
    expect(all).not.toContain(b);
    expect(all).not.toMatch(/"(token_hash|password_hash|ciphertext|encrypted_api_key)"/);
    expect(await denied(svc(() => q("select public.hq_school_export_rows($1,$2,'platform_admins',10,0)", [HQ, a])))).toBe("22023");
    await svc(() => q("select public.hq_record_school_export($1,$2,$3,$4,$5)", [HQ, a, "f".repeat(64), counts.length, 3]));
    const [o] = await q<{ state: string }>("select state from public.school_offboarding where tenant_id=$1 and closed_at is null", [a]);
    expect(o?.state).toBe("export_ready");
  });

  it("writes a manifest whose counts and hashes match the exported lines", async () => {
    const rpc: Rpc = (fn, args) => svc(async () => {
      const keys = Object.keys(args);
      const rows = await q(`select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(",")})`, Object.values(args));
      return fn === "hq_school_export_tables" ? rows : rows[0]?.[fn];
    });
    // The earlier approval was used up by the recorded export.
    expect(await denied(svc(() => q("select * from public.hq_school_export_tables($1,$2)", [HQ, a])))).toBe("P0409");
    await approve(a, "export");
    const lines: string[] = [];
    for await (const line of exportSchool(rpc, HQ, a)) lines.push(line);
    const { manifest, sha256 } = JSON.parse(lines.pop()!);
    expect(createHash("sha256").update(JSON.stringify(manifest)).digest("hex")).toBe(sha256);
    for (const t of manifest.tables as { table: string; rows: number; sha256: string }[]) {
      const own = lines.filter((l) => l.startsWith(`{"table":${JSON.stringify(t.table)},`));
      expect(own).toHaveLength(t.rows);
      expect(createHash("sha256").update(own.join("")).digest("hex")).toBe(t.sha256);
    }
    expect(manifest.tables.reduce((n: number, t: { rows: number }) => n + t.rows, 0)).toBe(lines.length);
    expect(lines.join("")).not.toContain("class-offboard-b");
  });

  it("enters retention under the recorded keep-everything policy and deletes nothing", async () => {
    await svc(() => q("select public.hq_begin_school_retention($1,$2)", [HQ, a]));
    const [o] = await q<{ state: string; retention_policy: { period_months: number | null; action: string }[] }>(
      "select state, retention_policy from public.school_offboarding where tenant_id=$1 and closed_at is null", [a]);
    expect(o?.state).toBe("retention");
    expect(o?.retention_policy).toHaveLength(9);
    expect(o?.retention_policy.every((p) => p.action === "keep" && p.period_months === null)).toBe(true);
    expect(await denied(q("delete from public.tenants where id=$1", [a]))).not.toBe("");
    expect(await q("select 1 from public.classes where tenant_id=$1", [a])).toHaveLength(1);
    expect(await denied(q("delete from public.school_offboarding_events where tenant_id=$1", [a]))).toBe("55000");
    expect(await denied(q("update public.retention_policies set action='erase'"))).toBe("23514");
  });

  it("holds erasure: a legal hold or a missing retention schedule blocks approval, and nothing is deleted", async () => {
    const hold = (await svc(() => q<{ r: string }>("select public.hq_place_legal_hold($1,$2,'Court notice','case-7') r", [HQ, a])))[0]!.r;
    const req = await request(a, "erase");
    await expect(decide(a, req)).rejects.toThrow(/legal hold/);
    expect(await denied(svc(() => q("select public.hq_release_legal_hold($1,$2,$3,'done')", [HQ, a, hold])))).toBe("P0409");
    expect(await denied(svc(() => q("select public.hq_release_legal_hold($1,$2,$3,'done')", [HQ2, b, hold])))).toBe("P0404");
    await svc(() => q("select public.hq_release_legal_hold($1,$2,$3,'Case closed')", [HQ2, a, hold]));
    await expect(decide(a, req)).rejects.toThrow(/retention schedule/);
    await decide(a, req, HQ2, false);
    expect(await denied(q("delete from public.school_offboarding_holds"))).toBe("55000");
    expect(await denied(q("update public.school_offboarding_holds set reason='other'"))).toBe("55000");
    expect(await denied(as(db, { role: "authenticated", userId: teacherA }, () => q("select public.hq_place_legal_hold($1,$2,'x','y')", [HQ, a])))).toBe("42501");
    expect(await q("select 1 from public.classes where tenant_id=$1", [a])).toHaveLength(1);
  });

  it("works for a school with no records at all", async () => {
    const [t] = await q<{ id: string }>("insert into public.tenants (slug, board, name, status) values ('offboard-empty','CBSE','Empty','active') returning id");
    await offboard(t!.id, "offboard-empty");
    await approve(t!.id, "export");
    const counts = await svc(() => q<{ row_count: string }>("select * from public.hq_school_export_tables($1,$2)", [HQ, t!.id]));
    expect(counts.length).toBeGreaterThan(0);
    await approve(t!.id, "reinstate");
    await svc(() => q("select public.hq_reinstate_school($1,$2,'Opened again')", [HQ, t!.id]));
    const [after] = await q<{ status: string }>("select status from public.tenants where id=$1", [t!.id]);
    expect(after?.status).toBe("active");
  });

  it("reinstates the school and puts each membership back as it was", async () => {
    await approve(a, "reinstate");
    await svc(() => q("select public.hq_reinstate_school($1,$2,'School renewed')", [HQ, a]));
    expect(await seenBy(teacherA)).toHaveLength(1);
    const [t] = await q<{ status: string }>("select status from public.tenants where id=$1", [a]);
    expect(t?.status).toBe("active");
  });
});
