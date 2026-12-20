import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createRealDb, pgEnabled } from "./pgReal";

/**
 * Real multi-connection PostgreSQL tests for the Module 25 vault. They run only when DOCS_PG_URL names a LOCAL disposable server
 * (for example postgres://postgres@127.0.0.1:55432/postgres). Every worker is its own backend process, so row locks and unique indexes
 * behave as in production. PGlite is single-connection and cannot test any of this.
 */
type Conn = Awaited<ReturnType<Awaited<ReturnType<typeof createRealDb>>["conn"]>>;
const TA = "00000000-0000-4000-8000-0000000000a1";
const P = "10000000-0000-4000-8000-0000000000a1", T = "10000000-0000-4000-8000-0000000000d1", PAR = "10000000-0000-4000-8000-0000000000c1";
const S1 = "20000000-0000-4000-8000-000000000001";
const hex = (c: string) => c.repeat(64);

const d = pgEnabled ? describe : describe.skip;
d("vault on real PostgreSQL (concurrent connections)", () => {
  let kit: Awaited<ReturnType<typeof createRealDb>>;
  beforeAll(async () => {
    kit = await createRealDb();
    const c = await kit.conn();
    await c.query(`insert into public.tenants (id,name,slug,board,status) values ($1,'Alpha','alpha','CBSE','active')`, [TA]);
    for (const u of [P, T, PAR]) await c.query(`insert into auth.users (id) values ($1)`, [u]);
    await c.query(`insert into public.tenant_memberships (tenant_id,user_id,role,status) values ($1,$2,'principal','active'),($1,$3,'teacher','active'),($1,$4,'parent','active')`, [TA, P, T, PAR]);
    await c.query(`insert into public.students (id,tenant_id,admission_no,full_name,class_label,section,status) values ($1,$2,'A1','Asha','5','A','active')`, [S1, TA]);
  }, 600_000);
  afterAll(async () => { if (kit) await kit.drop(); });

  /** One call = one transaction on its own connection, as service_role (how PostgREST runs an RPC). */
  async function rpc(c: Conn, fn: string, args: Record<string, unknown>) {
    const keys = Object.keys(args);
    await c.query("begin"); await c.query("set local role service_role");
    try {
      const r = await c.query(`select ${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, keys.map((k) => { const v = args[k]; return v && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : v; }));
      await c.query("commit"); return r.rows[0].r;
    } catch (e) { await c.query("rollback").catch(() => undefined); throw e; }
  }
  const conns = async (n: number) => Promise.all(Array.from({ length: n }, () => kit.conn()));
  const mk = async (c: Conn, extra: Record<string, unknown> = {}) => (await rpc(c, "public.docs_create_v1", { p_tenant_id: TA, p_actor_id: P, p_title: "Doc", p_category: "general", p_subject_kind: "school", p_subject_id: null, p_visibility: "office", p_campus_code: "", p_tags: "{}", p_metadata: {}, p_expires_on: null, p_entity_type: null, p_entity_id: null, p_idempotency_key: null, ...extra })).document.id as string;
  const begin = (c: Conn, doc: string, key: string) => rpc(c, "public.docs_version_begin_v1", { p_tenant_id: TA, p_actor_id: P, p_document_id: doc, p_mime: "application/pdf", p_size: 10, p_sha256: hex("a"), p_filename: "x.pdf", p_provider: "local_mock", p_storage_key: `tenants/${TA}/private/documents/${key}.pdf`, p_new_expires_on: null });

  it("lets exactly one of 12 simultaneous uploads begin on a document", async () => {
    const cs = await conns(12); const doc = await mk(cs[0]!);
    const r = await Promise.allSettled(cs.map((c, i) => begin(c, doc, `race-${i}`)));
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    expect(r.filter((x) => x.status === "rejected").every((x) => (x as PromiseRejectedResult).reason.code === "P0409")).toBe(true);
    const n = await cs[0]!.query(`select count(*)::int n from public.document_versions where document_id=$1 and status='pending'`, [doc]);
    expect(n.rows[0].n).toBe(1);
  });

  it("makes one version live when 10 connections confirm the same upload at once", async () => {
    const cs = await conns(10); const doc = await mk(cs[0]!);
    const b = await begin(cs[0]!, doc, "confirm-race");
    const r = await Promise.all(cs.map((c) => rpc(c, "public.docs_version_confirm_v1", { p_tenant_id: TA, p_actor_id: P, p_version_id: b.version_id, p_found_size: 10, p_found_sha256: hex("a"), p_found_mime: "application/pdf" })));
    expect(r.every((x) => x.ok === true)).toBe(true);
    expect(r.filter((x) => x.replayed === false).length).toBe(1);
    const row = await cs[0]!.query(`select version_count::int vc, (select count(*)::int from public.document_versions where document_id=$1 and status='active') act from public.documents where id=$1`, [doc]);
    expect(row.rows[0]).toEqual({ vc: 1, act: 1 });
  });

  it("allows exactly max_uses opens of an attachment token across 12 connections", async () => {
    const cs = await conns(12); const doc = await mk(cs[0]!);
    const b = await begin(cs[0]!, doc, "att-race");
    await rpc(cs[0]!, "public.docs_version_confirm_v1", { p_tenant_id: TA, p_actor_id: P, p_version_id: b.version_id, p_found_size: 10, p_found_sha256: hex("a"), p_found_mime: "application/pdf" });
    const digest = createHash("sha256").update("race-token").digest("hex");
    const iss = await rpc(cs[0]!, "public.docs_attachment_issue_v1", { p_tenant_id: TA, p_actor_id: P, p_document_id: doc, p_recipient_user_id: T, p_token_digest: digest, p_ttl_hours: 24, p_max_uses: 3, p_grant_access: true, p_source: null });
    expect(iss.ok).toBe(true);
    const r = await Promise.all(cs.map((c) => rpc(c, "public.docs_attachment_open_v1", { p_actor_id: T, p_token_digest: digest })));
    expect(r.filter((x) => x.ok).length).toBe(3);
    expect(r.filter((x) => !x.ok).every((x) => x.reason === "used_up")).toBe(true);
    const u = await cs[0]!.query(`select uses from public.document_attachment_grants where token_digest=$1`, [digest]);
    expect(u.rows[0].uses).toBe(3);
  });

  it("replays one document for 8 identical idempotent creates", async () => {
    const cs = await conns(8);
    const r = await Promise.all(cs.map((c) => rpc(c, "public.docs_create_v1", { p_tenant_id: TA, p_actor_id: P, p_title: "Same", p_category: "general", p_subject_kind: "school", p_subject_id: null, p_visibility: "office", p_campus_code: "", p_tags: "{}", p_metadata: {}, p_expires_on: null, p_entity_type: null, p_entity_id: null, p_idempotency_key: "idem-race-1" })));
    expect(new Set(r.map((x) => x.document.id)).size).toBe(1);
    expect(r.filter((x) => x.replayed === false).length).toBe(1);
  });

  it("keeps a single live share when 8 connections share with the same person", async () => {
    const cs = await conns(8); const doc = await mk(cs[0]!, { p_visibility: "private" });
    await Promise.all(cs.map((c) => rpc(c, "public.docs_share_v1", { p_tenant_id: TA, p_actor_id: P, p_document_id: doc, p_grantee_user_id: T, p_can_download: true, p_ttl_days: 3, p_note: null })));
    const n = await cs[0]!.query(`select count(*)::int n from public.document_shares where document_id=$1 and revoked_at is null`, [doc]);
    expect(n.rows[0].n).toBe(1);
  });

  it("sends each expiry reminder once when 6 scans run together", async () => {
    const cs = await conns(6); const doc = await mk(cs[0]!, { p_title: "Passport", p_expires_on: "2031-03-07" });
    const r = await Promise.all(cs.map((c) => rpc(c, "public.docs_expiry_scan_v1", { p_now: "2031-03-01T05:00:00Z" })));
    expect(r.reduce((a: number, b: number) => a + b, 0)).toBeGreaterThanOrEqual(1);
    const ev = await cs[0]!.query(`select count(*)::int n from public.domain_events where payload->>'document_id'=$1`, [doc]);
    expect(ev.rows[0].n).toBe(1);
    const rem = await cs[0]!.query(`select count(*)::int n from public.document_reminders where document_id=$1`, [doc]);
    expect(rem.rows[0].n).toBe(1);
  });

  it("does not let a concurrent archive and upload leave a live version on an archived document", async () => {
    const cs = await conns(2); const doc = await mk(cs[0]!);
    const first = await begin(cs[0]!, doc, "arch-1");
    await rpc(cs[0]!, "public.docs_version_confirm_v1", { p_tenant_id: TA, p_actor_id: P, p_version_id: first.version_id, p_found_size: 10, p_found_sha256: hex("a"), p_found_mime: "application/pdf" });
    const [a, b] = await Promise.allSettled([rpc(cs[0]!, "public.docs_set_status_v1", { p_tenant_id: TA, p_actor_id: P, p_document_id: doc, p_to: "archived", p_reason: null }), begin(cs[1]!, doc, "arch-2")]);
    expect(a.status).toBe("fulfilled");
    const st = await cs[0]!.query(`select status from public.documents where id=$1`, [doc]);
    expect(st.rows[0].status).toBe("archived");
    // whichever order won, no upload may become live on the archived record
    if (b.status === "fulfilled") {
      const rej = await rpc(cs[1]!, "public.docs_version_confirm_v1", { p_tenant_id: TA, p_actor_id: P, p_version_id: (b as PromiseFulfilledResult<{ version_id: string }>).value.version_id, p_found_size: 10, p_found_sha256: hex("a"), p_found_mime: "application/pdf" }).catch((e) => e);
      void rej;
    }
    const act = await cs[0]!.query(`select count(*)::int n from public.document_versions where document_id=$1 and status='active'`, [doc]);
    expect(act.rows[0].n).toBe(1);
  });
});
