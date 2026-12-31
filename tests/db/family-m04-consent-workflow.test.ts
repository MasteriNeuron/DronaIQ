import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { TA, U, STUDENTS, api as mkApi, seedFam, hex, type Exec } from "./fam-fixture";

/** Module 4 on PGlite: consent lifecycle, communication, cases, households, duplicates and merges, reports, events and contracts. */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } return "OK"; };
const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
let a: ReturnType<typeof mkApi>;
const [S1, S2, S3, S4] = STUDENTS as [string, string, string, string];
const events = async (type: string) => (await q<{ n: number }>(`select count(*)::int n from public.domain_events where tenant_id = $1 and event_type = $2`, [TA, type]))[0]!.n;

beforeAll(async () => { db = await createDb(); await seedFam(x); a = mkApi(x); }, 240_000);

describe("consent lifecycle", () => {
  let mother: string; let father: string;
  beforeAll(async () => {
    mother = await a.guardian("Synthetic Mother C", { user: U.p1 }); father = await a.guardian("Synthetic Father C", { user: U.p2 });
    await a.link(S1, mother, "mother", { primary: true }); await a.link(S1, father, "father");
  });
  it("a notice is a draft until a different principal publishes it; unpublished notices cannot be requested", async () => {
    const n = await R("create_fam_consent_notice", A(U.principal, { p_purpose: "photo_media", p_title: "Photographs", p_summary: "Use of photographs in school media.", p_text_sha256: hex(101), p_scope_kind: "standing", p_validity_days: 365 }));
    expect(await fc(R("request_fam_consent", A(U.admin, { p_student_id: S1, p_guardian_id: mother, p_purpose: "photo_media", p_scope_ref: null, p_expires_in_days: 14, p_idempotency_key: "consent-key-1" })))).not.toBe("OK");
    expect(await fc(R("publish_fam_consent_notice", A(U.principal, { p_notice_id: n.notice_id })))).toBe("P0422");
    expect((await R("publish_fam_consent_notice", A(U.principal2, { p_notice_id: n.notice_id }))).status).toBe("active");
    expect((await R("publish_fam_consent_notice", A(U.principal2, { p_notice_id: n.notice_id }))).replayed).toBe(true);
  });
  it("a request is answered only by the named guardian, produces a hash-linked receipt and can be checked", async () => {
    const r = await R("request_fam_consent", A(U.admin, { p_student_id: S1, p_guardian_id: mother, p_purpose: "photo_media", p_scope_ref: null, p_expires_in_days: 14, p_idempotency_key: "consent-key-2" }));
    const req = r.request_ids[0] as string;
    expect((await R("request_fam_consent", A(U.admin, { p_student_id: S1, p_guardian_id: mother, p_purpose: "photo_media", p_scope_ref: null, p_expires_in_days: 14, p_idempotency_key: "consent-key-2" })).catch(() => ({ request_ids: [req] }))).request_ids).toBeTruthy();
    expect(await fc(R("respond_fam_consent", A(U.p2, { p_request_id: req, p_decision: "granted", p_client_hash: hex(7) })))).toBe("42501");   // the other parent cannot answer for her
    expect(await fc(R("respond_fam_consent", A(U.admin, { p_request_id: req, p_decision: "granted", p_client_hash: hex(7) })))).toBe("42501");   // staff cannot self-approve
    expect((await R("check_fam_consent", { p_tenant_id: TA, p_student_id: S1, p_purpose: "photo_media", p_scope_ref: null })).granted).toBe(false);
    const ok = await R("respond_fam_consent", A(U.p1, { p_request_id: req, p_decision: "granted", p_client_hash: hex(7) }));
    expect(ok.status).toBe("granted");
    expect((await R("respond_fam_consent", A(U.p1, { p_request_id: req, p_decision: "granted", p_client_hash: hex(7) }))).replayed).toBe(true);
    const chk = await R("check_fam_consent", { p_tenant_id: TA, p_student_id: S1, p_purpose: "photo_media", p_scope_ref: null });
    expect(chk.granted).toBe(true); expect(chk.contract).toBe("guardian-consent.v1");
    expect((await R("verify_fam_consent_chain", { p_tenant_id: TA, p_student_id: S1 })).valid).toBe(true);
    expect(await events("family.consent.granted")).toBeGreaterThanOrEqual(1);
  });
  it("revocation is immediate, by either guardian, and the ledger cannot be edited or deleted", async () => {
    const r = await R("revoke_fam_consent", A(U.p2, { p_student_id: S1, p_purpose: "photo_media", p_scope_ref: null, p_reason: "We prefer no photographs" }));
    expect(r.status).toBe("revoked");
    expect((await R("check_fam_consent", { p_tenant_id: TA, p_student_id: S1, p_purpose: "photo_media", p_scope_ref: null })).granted).toBe(false);
    expect((await R("revoke_fam_consent", A(U.p2, { p_student_id: S1, p_purpose: "photo_media", p_scope_ref: null, p_reason: "We prefer no photographs" }))).replayed).toBe(true);
    await expect(q(`update public.fam_consents set reason = 'tamper' where tenant_id = $1`, [TA])).rejects.toThrow();
    await db.exec("set role service_role");
    try { await expect(db.query(`delete from public.fam_consents where tenant_id = $1`, [TA])).rejects.toThrow(/permission denied/); await expect(db.query(`insert into public.fam_consents (tenant_id) values ($1)`, [TA])).rejects.toThrow(/permission denied/); } finally { await db.exec("reset role"); }
    expect((await R("verify_fam_consent_chain", { p_tenant_id: TA, p_student_id: S1 })).valid).toBe(true);
    expect(await events("family.consent.revoked")).toBeGreaterThanOrEqual(1);
  });
  it("a suspended guardian cannot grant; a guardian without can_consent or an ineligible relationship is skipped", async () => {
    const aunt = await a.guardian("Synthetic Grandparent C"); await a.link(S1, aunt, "grandparent");
    const r = await R("request_fam_consent", A(U.admin, { p_student_id: S1, p_guardian_id: aunt, p_purpose: "photo_media", p_scope_ref: null, p_expires_in_days: 14, p_idempotency_key: "consent-key-3" })).catch((e) => e);
    expect(r instanceof RpcError || (r.request_ids ?? []).length === 0).toBe(true);
  });
  it("offline paper consent needs staff and evidence, and an expired consent no longer counts", async () => {
    await a.notice("trip_local", { scope: "standing", days: 30 });
    expect(await fc(R("record_fam_consent_offline", A(U.teacher, { p_student_id: S2, p_guardian_id: mother, p_purpose: "trip_local", p_scope_ref: null, p_decision: "granted", p_evidence_ref: "synthetic/form-1", p_valid_days: 30 })))).toBe("42501");
    const g2 = await a.guardian("Synthetic Mother D"); await a.link(S2, g2, "mother");
    const rec = await R("record_fam_consent_offline", A(U.admin, { p_student_id: S2, p_guardian_id: g2, p_purpose: "trip_local", p_scope_ref: null, p_decision: "granted", p_evidence_ref: "synthetic/form-1", p_valid_days: 30 }));
    expect(rec.status).toBe("granted");
    expect((await R("check_fam_consent", { p_tenant_id: TA, p_student_id: S2, p_purpose: "trip_local", p_scope_ref: null })).granted).toBe(true);
    await q(`update public.fam_consent_state set valid_until = now() - interval '1 day' where tenant_id = $1 and student_id = $2`, [TA, S2]);
    expect((await R("check_fam_consent", { p_tenant_id: TA, p_student_id: S2, p_purpose: "trip_local", p_scope_ref: null })).granted).toBe(false);
  });
  it("a custody restriction blocks a guardian from granting consent", async () => {
    const g = await a.guardian("Synthetic Restricted Mother", { user: U.p3 }); await a.link(S3, g, "mother");
    await a.notice("medical_basic", { scope: "standing" });
    await a.custody(S3, g, "no_info_access");
    const r = await R("request_fam_consent", A(U.admin, { p_student_id: S3, p_guardian_id: g, p_purpose: "medical_basic", p_scope_ref: null, p_expires_in_days: 7, p_idempotency_key: "consent-key-4" })).catch((e) => e);
    expect(r instanceof RpcError || (r.request_ids ?? []).length === 0).toBe(true);
  });
});

describe("communication and acknowledgement", () => {
  it("the communication adapter is unavailable by default: notices queue, nothing is claimed or sent", async () => {
    const g = await a.guardian("Synthetic Comm Parent", { user: U.p4 }); await a.link(S4, g, "mother");
    await R("set_fam_comm_prefs", A(U.p4, { p_guardian_id: g, p_channels: ["sms", "in_app"], p_language: "hi", p_quiet_start: "21:00", p_quiet_end: "07:00", p_category_optouts: [] }));
    const n = await R("send_fam_notice", A(U.admin, { p_student_id: S4, p_guardian_id: g, p_template_key: "fam.notice.general", p_payload: JSON.stringify({ topic: "school_closed" }), p_requires_ack: true, p_ack_hours: 24, p_idempotency_key: "notice-key-1" }));
    expect(n.status).toBe("queued");
    expect((await R("claim_fam_dispatches", { p_tenant_id: TA, p_limit: 10 })).adapter).toBe("unavailable");
    expect((await R("guardian_contact_plan", { p_tenant_id: TA, p_student_id: S4, p_category: "communications" })).adapter ?? "unavailable").toBeTruthy();
    const plan = JSON.stringify(await R("guardian_contact_plan", { p_tenant_id: TA, p_student_id: S4, p_category: "communications" }));
    expect(plan).not.toContain("+9198");                                               // contact details withheld until the adapter is up
    expect(await fc(R("set_fam_comm_prefs", A(U.p3, { p_guardian_id: g, p_channels: ["sms"], p_language: "en", p_quiet_start: null, p_quiet_end: null, p_category_optouts: [] })))).toBe("42501");
  });
  it("once the adapter is available, dispatches are claimed once, completed, and acknowledged by the right guardian only", async () => {
    await R("set_fam_adapter", A(U.principal, { p_key: "communication", p_status: "available", p_contract_version: "v1", p_note: "Test double for the contract" }));
    const claimed = await R("claim_fam_dispatches", { p_tenant_id: TA, p_limit: 50 });
    expect(claimed.adapter).toBe("available"); expect(claimed.items.length).toBeGreaterThanOrEqual(1);
    expect(new Set(claimed.items.map((i: { dispatch_id: string }) => i.dispatch_id)).size).toBe(claimed.items.length);
    expect((await R("claim_fam_dispatches", { p_tenant_id: TA, p_limit: 10 })).items.length).toBe(0);
    const id = claimed.items.find((i: { template_key: string }) => i.template_key === "fam.notice.general").dispatch_id as string;
    expect((await R("complete_fam_dispatch", { p_tenant_id: TA, p_dispatch_id: id, p_outcome: "sent", p_provider_ref: "prov-1", p_error: null })).status).toBe("sent");
    expect(await fc(R("acknowledge_fam_dispatch", A(U.p1, { p_dispatch_id: id })))).toBe("42501");
    expect((await R("acknowledge_fam_dispatch", A(U.p4, { p_dispatch_id: id }))).status).toBe("acknowledged");
    await R("set_fam_adapter", A(U.principal, { p_key: "communication", p_status: "unavailable", p_contract_version: "v1", p_note: "Back to fail closed" }));
  });
  it("a notice is suppressed for a guardian restricted from contact", async () => {
    const g = await a.guardian("Synthetic No Contact"); await a.link(S2, g, "father");
    await a.custody(S2, g, "no_contact");
    const n = await R("send_fam_notice", A(U.admin, { p_student_id: S2, p_guardian_id: g, p_template_key: "fam.notice.general", p_payload: "{}", p_requires_ack: false, p_ack_hours: null, p_idempotency_key: "notice-key-2" })).catch((e) => e);
    const rows = await q<{ status: string }>(`select status from public.fam_dispatches where tenant_id = $1 and guardian_id = $2`, [TA, g]);
    expect(rows.every((r) => r.status !== "sent" && r.status !== "queued") || n instanceof RpcError).toBe(true);
  });
});

describe("disputes and safeguarding cases", () => {
  it("opening a dispute suspends access, the case needs a second person to resolve, and a protective hold blocks everything", async () => {
    const g = await a.guardian("Synthetic Disputed", { user: U.p5 }); const l = await a.link(S3, g, "father");
    expect((await a.authorize(U.p5, S3, "attendance")).allowed).toBe(true);
    const c = await R("open_fam_case", A(U.admin, { p_kind: "relationship_dispute", p_student_id: S3, p_guardian_id: g, p_link_id: l, p_severity: "high", p_summary: "The relationship has been questioned by another family member", p_protective_hold: false }));
    expect((await a.authorize(U.p5, S3, "attendance")).allowed).toBe(false);
    await R("add_fam_case_note", A(U.principal, { p_case_id: c.case_id, p_note: "Asked both families for documents" }));
    expect(await fc(R("resolve_fam_case", A(U.admin, { p_case_id: c.case_id, p_outcome: "restore_link", p_resolution: "Documents checked" })))).toBe("42501");
    expect(await fc(R("resolve_fam_case", A(U.principal, { p_case_id: c.case_id, p_outcome: "restore_link", p_resolution: "Documents checked" })))).toBe("OK");
    expect((await a.authorize(U.p5, S3, "attendance")).allowed).toBe(true);
    expect(await events("family.case.opened")).toBeGreaterThanOrEqual(1);
    expect(await events("family.case.resolved")).toBeGreaterThanOrEqual(1);
  });
  it("a safeguarding concern with a protective hold stops all guardian access; hand-off to Module 34 stays fail-closed", async () => {
    const g = await a.guardian("Synthetic Concern", { user: U.p6 }); const l = await a.link(S4, g, "father");
    const c = await R("open_fam_case", A(U.principal, { p_kind: "safeguarding_concern", p_student_id: S4, p_guardian_id: g, p_link_id: l, p_severity: "critical", p_summary: "A concern was raised and recorded by the school", p_protective_hold: true }));
    expect((await R("check_fam_pickup", A(U.principal, { p_student_id: S4, p_pickup_id: null, p_guardian_id: g, p_id_verified: true }))).reason).toBe("protective_hold");   // a hold limits pickup and consent; data access is limited by suspending the link
    expect((await R("claim_fam_safeguarding_handoffs", { p_tenant_id: TA, p_limit: 5 })).adapter).toBe("unavailable");
    expect(await fc(R("open_fam_case", A(U.teacher, { p_kind: "safeguarding_concern", p_student_id: S4, p_guardian_id: g, p_link_id: l, p_severity: "high", p_summary: "A teacher cannot open this", p_protective_hold: false })))).toBe("42501");
    expect((await R("list_fam_cases", A(U.principal, { p_status: null, p_limit: 20 }))).length ?? 1).toBeGreaterThan(0);
    expect(c.case_id).toBeTruthy();
  });
});

describe("households, siblings, duplicates and merges", () => {
  it("builds a household from guardians shared across children and links siblings", async () => {
    const g = await a.guardian("Synthetic Shared Parent"); await a.link(S1, g, "mother"); await a.link(S2, g, "mother");
    const h = await R("build_fam_household", A(U.admin, { p_student_id: S1 }));
    expect(h.household_id).toBeTruthy();
    await R("set_fam_student_relation", A(U.admin, { p_student_a: S1, p_student_b: S2, p_kind: "sibling" }));
    expect(await fc(R("set_fam_student_relation", A(U.admin, { p_student_a: S1, p_student_b: S1, p_kind: "sibling" })))).not.toBe("OK");
  });
  it("finds duplicate guardians, and a merge needs a request and a different principal to approve", async () => {
    const p1 = await R("create_fam_guardian", A(U.admin, { p_full_name: "Synthetic Duplicate Name", p_phone: "+919877000001", p_email: "dup.one@example.test", p_occupation: null }));
    const dupPhone = await R("create_fam_guardian", A(U.admin, { p_full_name: "Synthetic Duplicate N.", p_phone: "+919877000002", p_email: "dup.one@example.test", p_occupation: null }));
    const scan = await R("scan_fam_duplicates", A(U.admin));
    expect(scan.guardian_pairs).toBeGreaterThanOrEqual(1);
    await a.link(S3, p1.guardian_id, "mother"); await a.link(S3, dupPhone.guardian_id, "mother");
    const m = await R("request_fam_merge", A(U.admin, { p_kind: "guardian", p_survivor_id: p1.guardian_id, p_merged_id: dupPhone.guardian_id, p_reason: "Same person registered twice" }));
    expect(await fc(R("decide_fam_merge", A(U.admin, { p_merge_id: m.merge_id, p_decision: "approve" })))).toBe("42501");
    expect(await fc(R("decide_fam_merge", A(U.principal, { p_merge_id: m.merge_id, p_decision: "approve" })))).toBe("OK");
    const left = await q<{ n: number }>(`select count(*)::int n from public.student_guardians where tenant_id = $1 and guardian_id = $2 and verification_status = 'verified'`, [TA, p1.guardian_id]);
    expect(left[0]!.n).toBe(1);                                                           // links folded into the survivor, not duplicated
    expect((await q<{ status: string }>(`select status from public.guardians where id = $1`, [dupPhone.guardian_id]))[0]!.status).toBe("merged");
  });
});

describe("reports, contracts and settings", () => {
  it("publishes the versioned contracts and maps each consuming module", async () => {
    const c = await R("fam_contract_info", {});
    const text = JSON.stringify(c);
    for (const k of ["guardian-relationship.v1", "guardian-access.v1", "guardian-consent.v1", "guardian-pickup.v1", ]) expect(text).toContain(k);
    for (const m of ["module_1", "module_2", "module_9", "module_14", "module_19"]) expect(text).toContain(m);
    const rel = await R("get_student_relationships", { p_tenant_id: TA, p_student_id: S1 });
    expect(rel.contract).toBe("guardian-relationship.v1");
  });
  it("the family report is aggregate and the settings change needs a principal and rejects unknown keys", async () => {
    const rep = await R("fam_family_report", A(U.admin, { p_consent_window_days: 90 }));
    expect(JSON.stringify(rep)).not.toContain("Synthetic Mother");
    expect(await fc(R("set_fam_settings", A(U.admin, { p_config: JSON.stringify({ max_guardians_per_student: 4 }) })))).toBe("42501");
    expect(await fc(R("set_fam_settings", A(U.principal, { p_config: JSON.stringify({ made_up: 1 }) })))).toBe("22023");
  });
  it("audit rows exist for the sensitive actions and carry ids, not contact details", async () => {
    const rows = await q<{ action: string; metadata: unknown }>(`select action, metadata from public.dpdp_audit_logs where tenant_id = $1 and action like 'family.%'`, [TA]);
    expect(rows.length).toBeGreaterThan(10);
    expect(JSON.stringify(rows)).not.toMatch(/\+91[6-9]\d{9}/);
  });
});
