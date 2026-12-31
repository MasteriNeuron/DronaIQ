import { beforeAll, describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, type Rpc } from "@/lib/db/rpc";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principal: "10000000-0000-4000-8000-0000000000a1", clerk: "10000000-0000-4000-8000-0000000000a2", accountant: "10000000-0000-4000-8000-0000000000f1",
  teacher: "10000000-0000-4000-8000-0000000000d1", parent: "10000000-0000-4000-8000-0000000000c1", otherParent: "10000000-0000-4000-8000-0000000000c2",
  student: "10000000-0000-4000-8000-0000000000e1", principalB: "10000000-0000-4000-8000-0000000000b1", outsider: "10000000-0000-4000-8000-0000000000ee",
};
const S1 = "20000000-0000-4000-8000-000000000001", S2 = "20000000-0000-4000-8000-000000000002", ST1 = "30000000-0000-4000-8000-000000000001";
const SB1 = "20000000-0000-4000-8000-0000000000b1";
const hex = (c: string) => c.repeat(64);
const key = (t: string, n: string) => `tenants/${t}/private/documents/${n}.pdf`;
type Doc = { document: { id: string; version_count: number; current: { version_no: number } | null; ref: string } };
type Err = { message: string; code?: string };

let db: PGlite; let rpc: Rpc;
const c = <T = Record<string, unknown>>(fn: string, a: Record<string, unknown>) => call<T>(rpc, fn, a);
const fails = async (p: Promise<unknown>) => { try { await p; return "no error"; } catch (e) { return (e as Err).message; } };
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
let seq = 0;

const createArgs = (actor: string, tenant: string, over: Record<string, unknown>) => ({
  p_tenant_id: tenant, p_actor_id: actor, p_title: "Doc " + ++seq, p_category: "general", p_subject_kind: "school", p_subject_id: null, p_visibility: "office",
  p_campus_code: "", p_tags: [], p_metadata: {}, p_expires_on: null, p_entity_type: null, p_entity_id: null, p_idempotency_key: null, ...over,
});
const create = (actor: string, over: Record<string, unknown> = {}, tenant = TA) => c<Doc>("docs_create_v1", createArgs(actor, tenant, over));

async function upload(actor: string, docId: string, o: { sha?: string; size?: number; mime?: string; foundSha?: string; foundSize?: number; expires?: string | null; tenant?: string } = {}) {
  const tenant = o.tenant ?? TA; const sha = o.sha ?? hex("a"); const size = o.size ?? 1000;
  const b = await c<{ version_id: string; storage_key: string }>("docs_version_begin_v1", {
    p_tenant_id: tenant, p_actor_id: actor, p_document_id: docId, p_mime: o.mime ?? "application/pdf", p_size: size, p_sha256: sha,
    p_filename: "f.pdf", p_provider: "local_mock", p_storage_key: key(tenant, `v${++seq}`), p_new_expires_on: o.expires ?? null,
  });
  const r = await c<{ ok: boolean; reason?: string; replayed?: boolean }>("docs_version_confirm_v1", {
    p_tenant_id: tenant, p_actor_id: actor, p_version_id: b.version_id, p_found_size: o.foundSize ?? size, p_found_sha256: o.foundSha ?? sha, p_found_mime: o.mime ?? "application/pdf",
  });
  return { ...b, ...r };
}
const get = async (actor: string, id: string, tenant = TA) => {
  const r = await c<{ found: boolean; document: Doc["document"] & Record<string, unknown>; access: Record<string, unknown>; versions: unknown[]; shares: unknown[] }>("docs_get_v1", { p_tenant_id: tenant, p_actor_id: actor, p_document_id: id });
  if (!r.found) throw new Error("document not found");
  return r;
};
const list = (actor: string, f: Record<string, unknown> = {}, tenant = TA) => c<{ items: { id: string }[]; total: number }>("docs_list_v1", { p_tenant_id: tenant, p_actor_id: actor, p_filters: f });
const auth = async (actor: string, id: string, purpose = "download", version: number | null = null, tenant = TA) => {
  const r = await c<{ found: boolean; storage_key: string; version_no: number }>("docs_file_authorize_v1", { p_tenant_id: tenant, p_actor_id: actor, p_document_id: id, p_version_no: version, p_purpose: purpose });
  if (!r.found) throw new Error("document not found");
  return r;
};
const share = (actor: string, doc: string, to: string, dl = true) => c<{ id: string }>("docs_share_v1", { p_tenant_id: TA, p_actor_id: actor, p_document_id: doc, p_grantee_user_id: to, p_can_download: dl, p_ttl_days: 3, p_note: null });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await db.query(`insert into public.tenants (id, name, slug, board, status) values ($1,'Alpha','alpha','CBSE','active'),($2,'Beta','beta','CBSE','active')`, [TA, TB]);
  for (const u of Object.values(U)) await db.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [u]);
  await db.query(`insert into public.tenant_memberships (tenant_id,user_id,role,status) values
    ($1,$3,'principal','active'),($1,$4,'admin_staff','active'),($1,$5,'accountant','active'),($1,$6,'teacher','active'),($1,$7,'parent','active'),($1,$8,'parent','active'),($1,$9,'student','active'),($2,$10,'principal','active')`,
    [TA, TB, U.principal, U.clerk, U.accountant, U.teacher, U.parent, U.otherParent, U.student, U.principalB]);
  await db.query(`insert into public.students (id,tenant_id,admission_no,full_name,class_label,section,status,user_id) values ($1,$3,'A1','Asha Rao','5','A','active',$5),($2,$3,'A2','Bala Nair','5','A','active',null),($4,$6,'B1','Chitra Das','5','A','active',null)`, [S1, S2, TA, SB1, U.student, TB]);
  await db.query(`insert into public.staff_profiles (id,tenant_id,user_id,employee_code,full_name,designation,status) values ($1,$2,$3,'E1','Teja Rao','Teacher','active')`, [ST1, TA, U.teacher]);
  const g = await q<{ id: string }>(`insert into public.guardians (tenant_id,user_id,full_name,phone) values ($1,$2,'Parent One','+919000000001') returning id`, [TA, U.parent]);
  await db.query(`insert into public.student_guardians (tenant_id,student_id,guardian_id,relationship,is_primary) values ($1,$2,$3,'mother',true)`, [TA, S1, g[0]!.id]);
}, 180000);

describe("vault: create, upload, confirm", () => {
  it("creates a record with no file and replays an idempotent create", async () => {
    const a = await create(U.clerk, { p_idempotency_key: "idem-key-1" });
    const b = await create(U.clerk, { p_idempotency_key: "idem-key-1" });
    expect(b.document.id).toBe(a.document.id);
    expect(a.document.ref).toBe(`m25:doc:${a.document.id}`);
    expect(a.document.current).toBeNull();
  });
  it("makes a version live only after the stored object is read back and matches", async () => {
    const d = await create(U.clerk); const up = await upload(U.clerk, d.document.id);
    expect(up.ok).toBe(true);
    const g = await get(U.clerk, d.document.id);
    expect(g.document.version_count).toBe(1); expect(g.document.current!.version_no).toBe(1);
  });
  it("rejects a hash mismatch and a size mismatch, and keeps the previous version live", async () => {
    const d = await create(U.clerk); await upload(U.clerk, d.document.id);
    const bad1 = await upload(U.clerk, d.document.id, { foundSha: hex("b") });
    const bad2 = await upload(U.clerk, d.document.id, { foundSize: 5 });
    expect(bad1.ok).toBe(false); expect(bad1.reason).toBe("integrity_mismatch"); expect(bad2.ok).toBe(false);
    expect((await get(U.clerk, d.document.id)).document.version_count).toBe(1);
    const rows = await q<{ status: string }>(`select status from public.document_versions where document_id=$1 order by version_no`, [d.document.id]);
    expect(rows.map((r) => r.status)).toEqual(["active", "abandoned", "abandoned"]);
    const log = await q(`select 1 from public.document_access_log where document_id=$1 and action='upload_rejected'`, [d.document.id]);
    expect(log.length).toBe(2);
  });
  it("keeps history on replacement: the old version is superseded, not removed", async () => {
    const d = await create(U.clerk); await upload(U.clerk, d.document.id); await upload(U.clerk, d.document.id, { sha: hex("c"), size: 2000 });
    const g = await get(U.principal, d.document.id);
    expect(g.document.version_count).toBe(2);
    expect((g.versions as { version_no: number; status: string }[]).map((v) => `${v.version_no}:${v.status}`)).toEqual(["2:active", "1:superseded"]);
    expect((await auth(U.principal, d.document.id, "download", 1)).version_no).toBe(1);
    expect((await auth(U.principal, d.document.id)).version_no).toBe(2);
  });
  it("blocks a second upload while one is in progress, and replays a repeated confirm", async () => {
    const d = await create(U.clerk);
    const base = { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_mime: "application/pdf", p_size: 10, p_sha256: hex("d"), p_filename: "x.pdf", p_provider: "local_mock", p_new_expires_on: null };
    const b = await c<{ version_id: string }>("docs_version_begin_v1", { ...base, p_storage_key: key(TA, "pend1") });
    expect(await fails(c("docs_version_begin_v1", { ...base, p_storage_key: key(TA, "pend2") }))).toMatch(/in progress/);
    const args = { p_tenant_id: TA, p_actor_id: U.clerk, p_version_id: b.version_id, p_found_size: 10, p_found_sha256: hex("d"), p_found_mime: "application/pdf" };
    expect((await c<{ ok: boolean }>("docs_version_confirm_v1", args)).ok).toBe(true);
    expect((await c<{ replayed: boolean }>("docs_version_confirm_v1", args)).replayed).toBe(true);
    expect((await get(U.clerk, d.document.id)).document.version_count).toBe(1);
  });
  it("closes stale pending uploads and returns their keys for cleanup", async () => {
    const d = await create(U.clerk);
    await c("docs_version_begin_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_mime: "image/png", p_size: 10, p_sha256: hex("e"), p_filename: "x.png", p_provider: "local_mock", p_storage_key: key(TA, "stale1"), p_new_expires_on: null, p_now: "2020-01-01T00:00:00Z" });
    const swept = await c<{ storage_key: string }[]>("docs_pending_sweep_v1", {});
    expect(swept.map((s) => s.storage_key)).toContain(key(TA, "stale1"));
    expect((await upload(U.clerk, d.document.id)).ok).toBe(true);
  });
  it("refuses storage keys outside the tenant's private area, bad types and oversize files", async () => {
    const d = await create(U.clerk);
    const base = { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_mime: "application/pdf", p_size: 10, p_sha256: hex("a"), p_filename: "x", p_provider: "local_mock", p_new_expires_on: null };
    expect(await fails(c("docs_version_begin_v1", { ...base, p_storage_key: key(TB, "x") }))).toMatch(/check/);
    expect(await fails(c("docs_version_begin_v1", { ...base, p_storage_key: `tenants/${TA}/private/../x.pdf` }))).toMatch(/check/);
    expect(await fails(c("docs_version_begin_v1", { ...base, p_storage_key: key(TA, "ok1"), p_mime: "text/html" }))).toMatch(/check/);
    expect(await fails(c("docs_version_begin_v1", { ...base, p_storage_key: key(TA, "ok2"), p_size: 20_000_000 }))).toMatch(/check/);
  });
  it("makes stored versions immutable", async () => {
    const d = await create(U.clerk); await upload(U.clerk, d.document.id);
    expect(await fails(db.query(`update public.document_versions set sha256_hash=$1 where document_id=$2`, [hex("f"), d.document.id]))).toMatch(/cannot be changed/);
    expect(await fails(db.query(`delete from public.document_versions where document_id=$1`, [d.document.id]))).toMatch(/history/);
  });
  it("renews the expiry from a new version", async () => {
    const d = await create(U.clerk, { p_expires_on: "2026-01-01" }); await upload(U.clerk, d.document.id, { expires: "2027-06-30" });
    const r = await q<{ e: string }>(`select expires_on::text e from public.documents where id=$1`, [d.document.id]);
    expect(r[0]!.e).toBe("2027-06-30");
  });
});

describe("vault: who may see and do what", () => {
  it("keeps a private document to its owner and the principal", async () => {
    const d = await create(U.clerk, { p_visibility: "private" }); await upload(U.clerk, d.document.id);
    expect((await get(U.clerk, d.document.id)).access.can_download).toBe(true);
    expect((await get(U.principal, d.document.id)).access.can_manage).toBe(true);
    for (const u of [U.accountant, U.teacher, U.parent, U.student, U.outsider]) expect(await fails(get(u, d.document.id))).toMatch(/not found/);
  });
  it("lets office roles read office documents, and only those", async () => {
    const d = await create(U.principal, { p_visibility: "office" }); await upload(U.principal, d.document.id);
    expect((await get(U.clerk, d.document.id)).access.can_download).toBe(true);
    expect(await fails(get(U.teacher, d.document.id))).toMatch(/not found/);
    expect(await fails(get(U.accountant, d.document.id))).toMatch(/not found/);
  });
  it("reserves medical records for the principal, and fee records add the accountant", async () => {
    const med = await create(U.principal, { p_category: "medical", p_subject_kind: "student", p_subject_id: S1, p_visibility: "office" }); await upload(U.principal, med.document.id);
    expect(await fails(get(U.clerk, med.document.id))).toMatch(/not found/);
    const fee = await create(U.accountant, { p_category: "fee", p_visibility: "office" }); await upload(U.accountant, fee.document.id);
    expect((await get(U.accountant, fee.document.id)).access.can_download).toBe(true);
    expect((await get(U.clerk, fee.document.id)).access.can_download).toBe(true);
    expect(await fails(create(U.teacher, { p_category: "hr" }))).toMatch(/may not add/);
  });
  it("gives guardians access to a child's guardian-visible document only through a linked guardian record", async () => {
    const d = await create(U.principal, { p_category: "academic", p_subject_kind: "student", p_subject_id: S1, p_visibility: "guardian" }); await upload(U.principal, d.document.id);
    expect((await get(U.parent, d.document.id)).access.can_download).toBe(true);
    expect((await get(U.student, d.document.id)).access.via).toBe("subject");
    expect(await fails(get(U.otherParent, d.document.id))).toMatch(/not found/);
    const other = await create(U.principal, { p_category: "academic", p_subject_kind: "student", p_subject_id: S2, p_visibility: "guardian" }); await upload(U.principal, other.document.id);
    expect(await fails(get(U.parent, other.document.id))).toMatch(/not found/);
    expect(await fails(auth(U.otherParent, d.document.id))).toMatch(/not found/);
  });
  it("hides office-only documents about a child from the family", async () => {
    const d = await create(U.principal, { p_subject_kind: "student", p_subject_id: S1, p_visibility: "office" }); await upload(U.principal, d.document.id);
    expect(await fails(get(U.parent, d.document.id))).toMatch(/not found/);
    expect(await fails(get(U.student, d.document.id))).toMatch(/not found/);
  });
  it("lets a family upload to the office for their own child only, and keeps access as uploader", async () => {
    const d = await create(U.parent, { p_category: "identity", p_subject_kind: "student", p_subject_id: S1, p_visibility: "guardian" });
    expect((await upload(U.parent, d.document.id)).ok).toBe(true);
    expect((await get(U.clerk, d.document.id)).access.can_download).toBe(true);
    expect((await get(U.parent, d.document.id)).access.via).toBe("owner");
    expect(await fails(create(U.parent, { p_category: "identity", p_subject_kind: "student", p_subject_id: S2 }))).toMatch(/may not add/);
    expect(await fails(create(U.parent, { p_category: "fee", p_subject_kind: "student", p_subject_id: S1 }))).toMatch(/may not add/);
    expect(await fails(create(U.otherParent, { p_category: "identity", p_subject_kind: "student", p_subject_id: S1 }))).toMatch(/may not add/);
  });
  it("lets staff see their own subject-visible record", async () => {
    const d = await create(U.principal, { p_category: "hr", p_subject_kind: "staff", p_subject_id: ST1, p_visibility: "subject" }); await upload(U.principal, d.document.id);
    expect((await get(U.teacher, d.document.id)).access.via).toBe("subject");
    expect(await fails(get(U.clerk, d.document.id))).toMatch(/not found/);
  });
  it("lets only a principal widen access to a sensitive document", async () => {
    const d = await create(U.clerk, { p_category: "identity", p_visibility: "private" });
    expect(await fails(c("docs_update_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_patch: { visibility: "office" } }))).toMatch(/only a principal/);
    await c("docs_update_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_document_id: d.document.id, p_patch: { visibility: "office", title: "Renamed", tags: ["a", "b"] } });
    expect((await get(U.clerk, d.document.id)).document).toMatchObject({ title: "Renamed", visibility: "office", tags: ["a", "b"] });
  });
  it("shares with one named member, with expiry, download control and revoke", async () => {
    const d = await create(U.principal, { p_visibility: "private" }); await upload(U.principal, d.document.id);
    expect(await fails(get(U.teacher, d.document.id))).toMatch(/not found/);
    await share(U.principal, d.document.id, U.teacher, false);
    expect((await get(U.teacher, d.document.id)).access).toMatchObject({ can_download: false, via: "share" });
    expect(await fails(auth(U.teacher, d.document.id))).toMatch(/not found/);
    await share(U.principal, d.document.id, U.teacher, true);
    expect((await auth(U.teacher, d.document.id)).version_no).toBe(1);
    const live = await q<{ id: string }>(`select id from public.document_shares where document_id=$1 and revoked_at is null`, [d.document.id]);
    expect(live.length).toBe(1);
    await c("docs_share_revoke_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_share_id: live[0]!.id });
    expect(await fails(get(U.teacher, d.document.id))).toMatch(/not found/);
  });
  it("refuses to share with a stranger, or by someone without share rights", async () => {
    const d = await create(U.principal); await upload(U.principal, d.document.id);
    expect(await fails(share(U.principal, d.document.id, U.outsider))).toMatch(/not an active member/);
    expect(await fails(share(U.teacher, d.document.id, U.accountant))).toMatch(/not found/);
    const sens = await create(U.clerk, { p_category: "identity" });
    expect(await fails(share(U.clerk, sens.document.id, U.accountant))).toMatch(/not found/);
  });
  it("archives and deletes: shares are withdrawn, deletion needs a principal and a reason", async () => {
    const d = await create(U.clerk, { p_visibility: "private" }); await upload(U.clerk, d.document.id);
    await share(U.clerk, d.document.id, U.teacher);
    await c("docs_set_status_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_to: "archived", p_reason: null });
    expect(await fails(get(U.teacher, d.document.id))).toMatch(/not found/);
    expect((await list(U.clerk, { status: "archived" })).items.map((i) => i.id)).toContain(d.document.id);
    expect(await fails(c("docs_set_status_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_to: "deleted", p_reason: "x" }))).toMatch(/only a principal/);
    expect(await fails(c("docs_set_status_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_document_id: d.document.id, p_to: "deleted", p_reason: " " }))).toMatch(/reason/);
    await c("docs_set_status_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_document_id: d.document.id, p_to: "deleted", p_reason: "duplicate upload" });
    expect(await fails(get(U.principal, d.document.id))).toMatch(/not found/);
  });
  it("isolates tenants completely", async () => {
    const d = await create(U.principal); await upload(U.principal, d.document.id);
    expect(await fails(get(U.principalB, d.document.id, TB))).toMatch(/not found/);
    expect(await fails(get(U.principalB, d.document.id, TA))).toMatch(/not found/);
    expect(await fails(upload(U.principalB, d.document.id, { tenant: TB }))).toMatch(/not found/);
    const nb = await create(U.principalB, {}, TB); await upload(U.principalB, nb.document.id, { tenant: TB });
    expect((await list(U.principalB, {}, TB)).items.map((i) => i.id)).toEqual([nb.document.id]);
    expect((await list(U.principal)).items.map((i) => i.id)).not.toContain(nb.document.id);
    expect((await c<{ resolved: boolean }>("docs_ref_resolve_v1", { p_tenant_id: TB, p_actor_id: U.principalB, p_ref: d.document.ref })).resolved).toBe(false);
  });
  it("lists with filters and only what the caller may see", async () => {
    const mine = await create(U.clerk, { p_title: "Zebra pass", p_tags: ["zoo"], p_visibility: "private" });
    expect((await list(U.clerk, { q: "zebra" })).items.map((i) => i.id)).toEqual([mine.document.id]);
    expect((await list(U.clerk, { q: "zoo" })).total).toBe(1);
    expect((await list(U.teacher, { q: "zebra" })).total).toBe(0);
    expect((await list(U.clerk, { q: "100%" })).total).toBe(0);
    expect((await list(U.principal, { limit: 2 })).items.length).toBe(2);
  });
});

describe("vault: audit log and direct access", () => {
  it("records allowed and denied access, and is append-only", async () => {
    const d = await create(U.principal, { p_category: "medical", p_subject_kind: "student", p_subject_id: S1, p_visibility: "office" }); await upload(U.principal, d.document.id);
    await auth(U.principal, d.document.id, "preview"); await auth(U.principal, d.document.id, "download");
    await fails(auth(U.teacher, d.document.id));
    const a = await c<{ action: string; outcome: string }[]>("docs_audit_list_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_filters: { document_id: d.document.id } });
    expect(a.map((x) => `${x.action}:${x.outcome}`)).toEqual(expect.arrayContaining(["create:allowed", "upload_confirm:allowed", "preview:allowed", "download:allowed", "download:denied"]));
    expect(await fails(c("docs_audit_list_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_filters: {} }))).toMatch(/only a principal/);
    expect(await fails(db.query(`update public.document_access_log set outcome='allowed'`))).toMatch(/append-only/);
    expect(await fails(db.query(`delete from public.document_access_log`))).toMatch(/append-only/);
  });
  it("never lets a browser session read vault tables or call the functions directly", async () => {
    for (const t of ["documents", "document_versions", "document_shares", "document_attachment_grants", "document_access_log"]) {
      expect(await fails(db.exec(`set role authenticated; select * from public.${t}`))).toMatch(/permission denied/);
      await db.exec("reset role");
    }
    expect(await fails(db.exec(`set role authenticated; select public.docs_list_v1('${TA}','${U.principal}','{}')`))).toMatch(/permission denied/);
    await db.exec("reset role");
    expect(await fails(db.exec(`set role anon; select public.docs_list_v1('${TA}','${U.principal}','{}')`))).toMatch(/permission denied/);
    await db.exec("reset role");
  });
});

describe("vault: M17 reference contract", () => {
  it("resolves an m25:doc reference only for people who may see it, with the same answer for missing and forbidden", async () => {
    const eid = "40000000-0000-4000-8000-000000000001";
    const d = await create(U.principal, { p_entity_type: "invoice", p_entity_id: eid, p_category: "procurement", p_visibility: "office" }); await upload(U.principal, d.document.id);
    const ok = await c<{ resolved: boolean; can_download: boolean; document: { id: string } }>("docs_ref_resolve_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_ref: d.document.ref });
    expect(ok).toMatchObject({ resolved: true, can_download: true }); expect(ok.document.id).toBe(d.document.id);
    const no = await c("docs_ref_resolve_v1", { p_tenant_id: TA, p_actor_id: U.teacher, p_ref: d.document.ref });
    const missing = await c("docs_ref_resolve_v1", { p_tenant_id: TA, p_actor_id: U.teacher, p_ref: "m25:doc:99999999-9999-4999-8999-999999999999" });
    expect(no).toEqual(missing);
    expect(JSON.stringify(ok)).not.toMatch(/storage_key|tenants\//);
    expect((await list(U.clerk, { entity_type: "invoice", entity_id: eid })).items.map((i) => i.id)).toEqual([d.document.id]);
  });
  it("accepts every reference string M17 can store (3 to 500 characters, opaque) without error", async () => {
    for (const ref of ["abc", "legacy-ref-0001", "s3://bucket/key", "m25:doc:not-a-uuid", "x".repeat(500)]) {
      expect(await c("docs_ref_resolve_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_ref: ref })).toMatchObject({ resolved: false, reason: "unsupported_reference" });
    }
  });
});

describe("vault: M18 attachment contract", () => {
  const digest = (n: string) => n.padEnd(64, "0");
  it("issues a recipient-bound expiring token, opens it with a re-check, counts uses", async () => {
    const d = await create(U.principal, { p_category: "academic", p_subject_kind: "student", p_subject_id: S1, p_visibility: "guardian" }); await upload(U.principal, d.document.id);
    const iss = await c<{ ok: boolean }>("docs_attachment_issue_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_document_id: d.document.id, p_recipient_user_id: U.parent, p_token_digest: digest("1a"), p_ttl_hours: 48, p_max_uses: 2, p_grant_access: false, p_source: "comms:msg-1" });
    expect(iss.ok).toBe(true);
    expect(await c("docs_attachment_open_v1", { p_actor_id: U.otherParent, p_token_digest: digest("1a") })).toMatchObject({ ok: false, reason: "not_found" });
    expect(await c("docs_attachment_open_v1", { p_actor_id: U.parent, p_token_digest: digest("1a") })).toMatchObject({ ok: true, uses_left: 1 });
    await c("docs_attachment_open_v1", { p_actor_id: U.parent, p_token_digest: digest("1a") });
    expect(await c("docs_attachment_open_v1", { p_actor_id: U.parent, p_token_digest: digest("1a") })).toMatchObject({ ok: false, reason: "used_up" });
    const wrong = await q(`select 1 from public.document_access_log where document_id=$1 and action='attachment_open' and reason='wrong_recipient'`, [d.document.id]);
    expect(wrong.length).toBe(1);
  });
  it("refuses a recipient who may not read the document unless the sender also grants a share", async () => {
    const d = await create(U.principal, { p_visibility: "office" }); await upload(U.principal, d.document.id);
    const base = { p_tenant_id: TA, p_actor_id: U.principal, p_document_id: d.document.id, p_recipient_user_id: U.parent, p_ttl_hours: 24, p_max_uses: 3, p_source: null };
    expect(await c("docs_attachment_issue_v1", { ...base, p_token_digest: digest("2a"), p_grant_access: false })).toMatchObject({ ok: false, reason: "recipient_not_authorized" });
    expect(await c("docs_attachment_issue_v1", { ...base, p_token_digest: digest("2b"), p_grant_access: true })).toMatchObject({ ok: true });
    expect(await c("docs_attachment_open_v1", { p_actor_id: U.parent, p_token_digest: digest("2b") })).toMatchObject({ ok: true });
    expect(await fails(c("docs_attachment_issue_v1", { ...base, p_actor_id: U.teacher, p_token_digest: digest("2c"), p_grant_access: true }))).toMatch(/not found/);
  });
  it("stops working when access is withdrawn, the token expires, or it is revoked", async () => {
    const d = await create(U.principal, { p_visibility: "private" }); await upload(U.principal, d.document.id);
    const iss = (to: string, dg: string, hours: number, extra: Record<string, unknown> = {}) => c("docs_attachment_issue_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_document_id: d.document.id, p_recipient_user_id: to, p_token_digest: digest(dg), p_ttl_hours: hours, p_max_uses: 5, p_grant_access: true, p_source: null, ...extra });
    await iss(U.teacher, "3a", 24);
    expect(await c("docs_attachment_open_v1", { p_actor_id: U.teacher, p_token_digest: digest("3a") })).toMatchObject({ ok: true });
    const sh = await q<{ id: string }>(`select id from public.document_shares where document_id=$1 and revoked_at is null`, [d.document.id]);
    await c("docs_share_revoke_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_share_id: sh[0]!.id });
    expect(await c("docs_attachment_open_v1", { p_actor_id: U.teacher, p_token_digest: digest("3a") })).toMatchObject({ ok: false, reason: "access_withdrawn" });
    await iss(U.clerk, "3b", 1, { p_now: "2020-01-01T00:00:00Z" });
    expect(await c("docs_attachment_open_v1", { p_actor_id: U.clerk, p_token_digest: digest("3b") })).toMatchObject({ ok: false });
    await iss(U.accountant, "3c", 24);
    expect((await c<{ revoked: number }>("docs_attachment_revoke_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_document_id: d.document.id })).revoked).toBeGreaterThan(0);
    expect(await c("docs_attachment_open_v1", { p_actor_id: U.accountant, p_token_digest: digest("3c") })).toMatchObject({ ok: false, reason: "revoked" });
  });
  it("stores only a 64-character digest", async () => {
    for (const r of await q<{ token_digest: string }>(`select token_digest from public.document_attachment_grants`)) expect(r.token_digest).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("vault: expiry and renewal reminders", () => {
  it("emits each reminder once per window, again after renewal, and expired once", async () => {
    const day = (n: number) => new Date(Date.UTC(2030, 5, 15 + n)).toISOString().slice(0, 10);
    const now = "2030-06-15T05:00:00Z";
    const d = await create(U.principal, { p_title: "Passport", p_category: "identity", p_expires_on: day(6) }); await upload(U.principal, d.document.id);
    const far = await create(U.principal, { p_expires_on: day(200) }); await upload(U.principal, far.document.id);
    expect(await c<number>("docs_expiry_scan_v1", { p_now: now })).toBeGreaterThanOrEqual(1);
    expect(await c<number>("docs_expiry_scan_v1", { p_now: now })).toBe(0);
    const ev = await q<{ event_type: string; payload: { days_left: number; recipients: string[] } }>(`select event_type, payload from public.domain_events where payload->>'document_id'=$1`, [d.document.id]);
    expect(ev.length).toBe(1); expect(ev[0]).toMatchObject({ event_type: "document.expiring" }); expect(ev[0]!.payload.days_left).toBe(6); expect(ev[0]!.payload.recipients).toContain(U.principal);
    await c("docs_expiry_scan_v1", { p_now: "2030-06-21T05:00:00Z" });
    expect((await q(`select 1 from public.document_reminders where document_id=$1`, [d.document.id])).length).toBe(2);
    await c("docs_expiry_scan_v1", { p_now: "2030-06-23T05:00:00Z" });
    await c("docs_expiry_scan_v1", { p_now: "2030-06-24T05:00:00Z" });
    expect((await q(`select 1 from public.domain_events where event_type='document.expired' and payload->>'document_id'=$1`, [d.document.id])).length).toBe(1);
    await upload(U.principal, d.document.id, { expires: day(400), sha: hex("9") });
    const r = await q<{ e: string }>(`select expires_on::text e from public.documents where id=$1`, [d.document.id]);
    expect(r[0]!.e).toBe(day(400));
    expect((await q(`select 1 from public.domain_events where payload->>'document_id'=$1`, [far.document.id])).length).toBe(0);
  });
});

describe("vault: reports and checklists", () => {
  it("reports totals, finds students missing a required document, and limits it to the office", async () => {
    await c("docs_requirements_set_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_subject_kind: "student", p_category: "identity", p_label: "Birth certificate", p_required: true });
    expect(await fails(c("docs_requirements_set_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_subject_kind: "student", p_category: "identity", p_label: "x", p_required: true }))).toMatch(/only a principal/);
    const d = await create(U.clerk, { p_category: "identity", p_subject_kind: "student", p_subject_id: S1, p_visibility: "office" }); await upload(U.clerk, d.document.id);
    const m = await c<{ total: number; items: { id: string }[] }>("docs_missing_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_subject_kind: "student", p_category: "identity", p_limit: 50 });
    expect(m.items.map((i) => i.id)).toContain(S2); expect(m.items.map((i) => i.id)).not.toContain(S1);
    const r = await c<{ storage_bytes: number; requirements: unknown[] }>("docs_report_v1", { p_tenant_id: TA, p_actor_id: U.clerk });
    expect(Number(r.storage_bytes)).toBeGreaterThan(0); expect(r.requirements.length).toBe(1);
    expect(await fails(c("docs_report_v1", { p_tenant_id: TA, p_actor_id: U.teacher }))).toMatch(/not authorised/);
  });
});

describe("vault: certificates in the vault", () => {
  it("registers a generated certificate file once, follows the certificate, and hides it from the family when revoked", async () => {
    const cert = (await q<{ id: string }>(`insert into public.issued_certificates (tenant_id, certificate_type, academic_year_label, serial_no, verification_code, student_ref_id, recipient_snapshot_json, rendered_body, payload_sha256, status, issued_at)
      values ($1,'bonafide','2026-27','BON/2026/0001','VERIFY0001',$2,'{}'::jsonb,'body',$3,'issued',now()) returning id`, [TA, S1, hex("a")]))[0]!.id;
    await db.query(`insert into public.certificate_vault_artifacts (tenant_id, certificate_id, campus_code, student_id, artifact_kind, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, status, uploaded_by)
      values ($1,$2,'',$3,'generated_pdf','local_mock',$4,'application/pdf',500,$5,'active',$6)`, [TA, cert, S1, key(TA, "cert1"), hex("c"), U.principal]);
    expect((await c<{ registered: number }>("docs_register_certificate_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_certificate_id: cert })).registered).toBe(1);
    expect((await c<{ registered: number }>("docs_register_certificate_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_certificate_id: cert })).registered).toBe(0);
    const docs = await list(U.parent, { category: "certificate" }); expect(docs.total).toBe(1);
    const id = docs.items[0]!.id;
    expect((await auth(U.parent, id)).storage_key).toBe(key(TA, "cert1"));
    expect(await fails(c("docs_set_status_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_document_id: id, p_to: "archived", p_reason: null }))).toMatch(/revoke the certificate/);
    expect(await fails(upload(U.principal, id))).toMatch(/cannot be replaced/);
    await db.query(`update public.issued_certificates set status='revoked', revoked_at=now(), revoked_reason='error' where id=$1`, [cert]);
    expect(await fails(get(U.parent, id))).toMatch(/not found/);
    expect(await fails(auth(U.student, id))).toMatch(/not found/);
    expect((await get(U.clerk, id)).access.certificate_revoked).toBe(true);
    expect(await fails(c("docs_register_certificate_v1", { p_tenant_id: TA, p_actor_id: U.teacher, p_certificate_id: cert }))).toMatch(/not authorised/);
  });
});

// This block stands in for Module 4 and Module 28 with fakes of their exact signatures. When the real Module 28 migrations are present (the combined
// integration branch) creating a fake `campuses` table would collide, and the real functions are tested for real in tests/db/m17-m25-m18-m28-combined.test.ts.
const REAL_M28 = readdirSync(join(process.cwd(), "supabase", "migrations")).some((f) => f.startsWith("20261219028001_"));
describe.skipIf(REAL_M28)("vault: Module 4 and Module 28 integration when present", () => {
  let db2: PGlite; let rpc2: Rpc; const D2 = "00000000-0000-4000-8000-0000000000c1";
  const c2 = <T = Record<string, unknown>>(fn: string, a: Record<string, unknown>) => call<T>(rpc2, fn, a);
  let studentDoc = "";
  const mk = (actor: string, over: Record<string, unknown>) => call<Doc>(rpc2, "docs_create_v1", createArgs(actor, D2, over));
  beforeAll(async () => {
    db2 = await createDb(); rpc2 = pgliteRpc(db2);
    await db2.query(`insert into public.tenants (id,name,slug,board,status) values ($1,'Gamma','gamma','CBSE','active')`, [D2]);
    for (const u of [U.principal, U.clerk, U.parent, U.otherParent]) await db2.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [u]);
    await db2.query(`insert into public.tenant_memberships (tenant_id,user_id,role,status) values ($1,$2,'principal','active'),($1,$3,'admin_staff','active'),($1,$4,'parent','active'),($1,$5,'parent','active')`, [D2, U.principal, U.clerk, U.parent, U.otherParent]);
    await db2.query(`insert into public.students (id,tenant_id,admission_no,full_name,class_label,section,status) values ($1,$2,'G1','Gita','5','A','active')`, [S1, D2]);
    const g1 = await db2.query<{ id: string }>(`insert into public.guardians (tenant_id,user_id,full_name,phone) values ($1,$2,'P1','+919000000002') returning id`, [D2, U.parent]);
    const g2 = await db2.query<{ id: string }>(`insert into public.guardians (tenant_id,user_id,full_name,phone) values ($1,$2,'P2','+919000000003') returning id`, [D2, U.otherParent]);
    await db2.query(`insert into public.student_guardians (tenant_id,student_id,guardian_id,relationship) values ($1,$2,$3,'mother'),($1,$2,$4,'father')`, [D2, S1, g1.rows[0]!.id, g2.rows[0]!.id]);
    // stand-ins with the exact signatures of Module 4 and Module 28
    await db2.exec(`create table public.campuses (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, code text not null, name text, status text default 'active')`);
    await db2.query(`insert into public.campuses (id, tenant_id, code) values ('50000000-0000-4000-8000-000000000001', $1, 'EAST'), ('50000000-0000-4000-8000-000000000002', $1, 'WEST')`, [D2]);
    await db2.exec(`create function private.campus_allows_user(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language sql as $f$ select case when p_campus is null then true when p_user = '${U.clerk}'::uuid then p_campus = '50000000-0000-4000-8000-000000000001'::uuid else true end $f$`);
    await db2.exec(`create function private.fam_access_reason(p_tenant uuid, p_student uuid, p_guardian uuid, p_category text, p_mode text) returns text language sql as $f$
      select case when exists (select 1 from public.guardians g where g.id = p_guardian and g.user_id = '${U.otherParent}'::uuid) then 'custody_restricted' when p_category = 'health' then 'no_grant' else 'allowed' end $f$`);
    studentDoc = (await mk(U.principal, { p_title: "Report", p_category: "academic", p_subject_kind: "student", p_subject_id: S1, p_visibility: "guardian", p_campus_code: "EAST" })).document.id;
    const b = await call<{ version_id: string }>(rpc2, "docs_version_begin_v1", { p_tenant_id: D2, p_actor_id: U.principal, p_document_id: studentDoc, p_mime: "application/pdf", p_size: 10, p_sha256: hex("a"), p_filename: "r.pdf", p_provider: "local_mock", p_storage_key: key(D2, "r1"), p_new_expires_on: null });
    await call(rpc2, "docs_version_confirm_v1", { p_tenant_id: D2, p_actor_id: U.principal, p_version_id: b.version_id, p_found_size: 10, p_found_sha256: hex("a"), p_found_mime: "application/pdf" });
  }, 180000);
  const get2 = async (a: string, id: string) => {
    const r = await c2<{ found: boolean; access: Record<string, unknown> }>("docs_get_v1", { p_tenant_id: D2, p_actor_id: a, p_document_id: id });
    if (!r.found) throw new Error("document not found");
    return r;
  };
  it("lets a guardian in only when Module 4 says the link is allowed", async () => {
    expect((await get2(U.parent, studentDoc)).access).toMatchObject({ via: "guardian" });
    expect(await fails(get2(U.otherParent, studentDoc))).toMatch(/not found/);
  });
  it("applies the guardian category grant: a health document needs the health grant", async () => {
    const d = await mk(U.principal, { p_title: "Vaccines", p_category: "medical", p_subject_kind: "student", p_subject_id: S1, p_visibility: "guardian", p_campus_code: "EAST" });
    expect(await fails(get2(U.parent, d.document.id))).toMatch(/not found/);
  });
  it("applies campus scope from Module 28 to staff; the principal sees every campus", async () => {
    const east = await mk(U.principal, { p_title: "East doc", p_campus_code: "EAST" }), west = await mk(U.principal, { p_title: "West doc", p_campus_code: "WEST" });
    expect(await get2(U.clerk, east.document.id)).toBeTruthy();
    expect(await fails(get2(U.clerk, west.document.id))).toMatch(/not found/);
    expect(await get2(U.principal, west.document.id)).toBeTruthy();
    const lst = await c2<{ items: { id: string }[] }>("docs_list_v1", { p_tenant_id: D2, p_actor_id: U.clerk, p_filters: {} });
    expect(lst.items.map((i) => i.id)).toContain(east.document.id); expect(lst.items.map((i) => i.id)).not.toContain(west.document.id);
  });
  it("refuses a document for a campus code that Module 28 does not know", async () => {
    expect(await fails(mk(U.clerk, { p_title: "Ghost", p_campus_code: "NORTH" }))).toMatch(/may not add/);
  });
});

describe("vault: upload peek", () => {
  it("gives the expected key only to the uploader or a manager", async () => {
    const d = await create(U.clerk);
    const b = await c<{ version_id: string }>("docs_version_begin_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_mime: "application/pdf", p_size: 10, p_sha256: hex("a"), p_filename: "x", p_provider: "local_mock", p_storage_key: key(TA, "peek1"), p_new_expires_on: null });
    expect(await c("docs_version_peek_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_version_id: b.version_id })).toMatchObject({ storage_key: key(TA, "peek1") });
    expect(await c("docs_version_peek_v1", { p_tenant_id: TA, p_actor_id: U.principal, p_version_id: b.version_id })).toMatchObject({ mime_type: "application/pdf" });
    expect(await c("docs_version_peek_v1", { p_tenant_id: TA, p_actor_id: U.teacher, p_version_id: b.version_id })).toBeNull();
    expect(await c("docs_version_peek_v1", { p_tenant_id: TB, p_actor_id: U.principalB, p_version_id: b.version_id })).toBeNull();
  });
});

describe("vault: a document archived mid-upload", () => {
  it("never lets the pending upload go live", async () => {
    const d = await create(U.clerk);
    const b = await c<{ version_id: string }>("docs_version_begin_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_mime: "application/pdf", p_size: 10, p_sha256: hex("a"), p_filename: "x", p_provider: "local_mock", p_storage_key: key(TA, "mid1"), p_new_expires_on: null });
    await c("docs_set_status_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_document_id: d.document.id, p_to: "archived", p_reason: null });
    const r = await c<{ ok: boolean; reason: string }>("docs_version_confirm_v1", { p_tenant_id: TA, p_actor_id: U.clerk, p_version_id: b.version_id, p_found_size: 10, p_found_sha256: hex("a"), p_found_mime: "application/pdf" });
    expect(r).toMatchObject({ ok: false, reason: "document_not_active" });
    expect((await q<{ n: number }>(`select count(*)::int n from public.document_versions where document_id=$1 and status='active'`, [d.document.id]))[0]!.n).toBe(0);
  });
});
