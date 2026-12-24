/**
 * Platform hardening: a module can only link a document the actor may view in M25 (M33 alumni, M36 IT assets, M37 compliance evidence). Synthetic data only.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, T } from "./multicampus-fixture";

let db: PGlite;
const A = T.A;
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const mkU = (n: number) => `c${String(n).padStart(7, "0")}-0000-4000-8000-0000000000d1`;
const OWNER = mkU(1), OTHER = mkU(2), ADMIN = mkU(3);
let hrDoc: string, ownDoc: string;
const guardMsg = (sql: string) => db.query(sql).then(() => "ok", (e: { message?: string }) => e.message ?? "error");

beforeAll(async () => {
  db = await createDb(); await seedMulticampus(db);
  await db.exec(`insert into auth.users (id) values ('${OWNER}'), ('${OTHER}'), ('${ADMIN}');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${A}', '${OWNER}', 'admin_staff', 'active'), ('${A}', '${OTHER}', 'admin_staff', 'active'), ('${A}', '${ADMIN}', 'principal', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in ('${OWNER}', '${OTHER}', '${ADMIN}')`);
  hrDoc = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, created_by) values ('${A}', 'Synthetic HR file', 'hr', 'private', '${ADMIN}') returning id`))[0]!.id;
  ownDoc = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, created_by) values ('${A}', 'Synthetic own file', 'general', 'private', '${OWNER}') returning id`))[0]!.id;
}, 600_000);

describe("the link tables ask M25 whether the person linking may view the document", () => {
  it("M36: a private HR document is refused as not found; the owner's own document is linked", async () => {
    const ins = (doc: string, by: string) => `insert into public.itm_documents (tenant_id, ref_type, ref_id, document_id, kind, linked_by) values ('${A}', 'asset', '00000000-0000-4000-8000-0000000000aa', '${doc}', 'invoice', '${by}')`;
    expect(await guardMsg(ins(hrDoc, OTHER))).toMatch(/document not found/);
    expect(await guardMsg(ins(hrDoc, OWNER))).toMatch(/document not found/);
    expect(await guardMsg(ins(ownDoc, OWNER))).not.toMatch(/document not found/); // stops later, at the parent record's foreign key, not at the guard
    expect(await guardMsg(ins("00000000-0000-4000-8000-00000000dead", OWNER))).toMatch(/document not found/);
  });
  it("M33: the same rule", async () => {
    const ins = (doc: string, by: string) => `insert into public.alu_documents (tenant_id, ref_type, ref_id, document_id, kind, linked_by) values ('${A}', 'campaign', '00000000-0000-4000-8000-0000000000aa', '${doc}', 'campaign_doc', '${by}')`;
    expect(await guardMsg(ins(hrDoc, OTHER))).toMatch(/document not found/);
    expect(await guardMsg(ins(ownDoc, OWNER))).not.toMatch(/document not found/);
  });
  it("M37: evidence naming a document the submitter cannot view is refused; a statement with no document is not touched by the rule", async () => {
    const ins = (doc: string | null, by: string) => `insert into public.cmp_evidence_versions (tenant_id, evidence_id, version_no, source_kind, document_id, provenance, submitted_by)
      values ('${A}', '00000000-0000-4000-8000-0000000000aa', 1, '${doc ? "m25_document" : "manual_statement"}', ${doc ? `'${doc}'` : "null"}, 'Synthetic provenance', '${by}')`;
    expect(await guardMsg(ins(hrDoc, OTHER))).toMatch(/document not found/);
    expect(await guardMsg(ins(null, OTHER))).not.toMatch(/document not found/);
  });
  it("M23 text references and M31 id lists follow the same rule", async () => {
    const fac = (doc: string, by: string) => `insert into public.fac_documents (tenant_id, entity_kind, entity_id, document_ref, created_by) values ('${A}', 'work_order', '00000000-0000-4000-8000-0000000000aa', 'm25:doc:${doc}', '${by}')`;
    expect(await guardMsg(fac(hrDoc, OTHER))).toMatch(/document not found/);
    expect(await guardMsg(fac(ownDoc, OWNER))).not.toMatch(/document not found/);
    const cost = (doc: string, by: string) => `insert into public.fac_costs (tenant_id, document_ref, recorded_by) values ('${A}', 'm25:doc:${doc}', '${by}')`;
    expect(await guardMsg(cost(hrDoc, OTHER))).toMatch(/document not found/);
    const hst = (docs: string, by: string) => `insert into public.hst_applications (tenant_id, document_ids, requested_by) values ('${A}', '{${docs}}', '${by}')`;
    expect(await guardMsg(hst(hrDoc, OTHER))).toMatch(/document not found/);
    expect(await guardMsg(hst(`${ownDoc},${hrDoc}`, OWNER))).toMatch(/document not found/);   // one unviewable id refuses the list
    expect(await guardMsg(hst(ownDoc, OWNER))).not.toMatch(/document not found/);
  });
});
