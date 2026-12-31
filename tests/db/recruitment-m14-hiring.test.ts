import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { TA, U, api as mkApi, seedRec, dateIn, hex, nextN, COMPONENTS, type Exec } from "./rec-fixture";

/** Module 14 on PGlite: offers, verification, joining, the Module 13 handoff, Module 18 outbox, talent pool, cost, analytics and retention. */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } return "OK"; };
const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
let a: ReturnType<typeof mkApi>;
const stage = async (app: string) => (await q<{ stage: string }>(`select stage from public.rec_applications where id = $1`, [app]))[0]!.stage;
const offerStatus = async (o: string) => (await q<{ status: string }>(`select status from public.rec_offers where id = $1`, [o]))[0]!.status;
const sha = (n: number) => hex(n);

beforeAll(async () => { db = await createDb(); await seedRec(x); a = mkApi(x); }, 240_000);

/** A candidate interviewed and ready for an offer. */
async function ready(reqOpts: Parameters<ReturnType<typeof mkApi>["requisition"]>[0] = {}, req?: string, posting?: string) {
  const r = req ?? (await a.requisition(reqOpts)); const p = posting ?? (await a.posting(r));
  const cand = await a.candidate(); const app = await a.apply(p, cand); await a.interviewed(app);
  return { req: r, posting: p, cand, app };
}

describe("offers", () => {
  it("needs a completed interview and a free vacancy, and keeps salary inside the requisition band", async () => {
    const req = await a.requisition({ headcount: 1, min: 30_000_000, max: 60_000_000 }); const post = await a.posting(req);
    const c0 = await a.candidate(); const app0 = await a.apply(post, c0); await a.move(app0, "screening"); await a.move(app0, "shortlisted");
    await a.schedule(app0, await a.scorecardTemplate());
    expect(await fc(a.offer(app0))).toBe("P0422");                                         // interview scheduled but not complete
    const c1 = await a.candidate(); const app1 = await a.apply(post, c1); await a.interviewed(app1);
    expect(await fc(a.offer(app1, { components: [{ code: "basic", annual_paise: 99_000_000 }] }))).toBe("P0422");   // above band
    expect(await fc(a.offer(app1, { components: [{ code: "basic", annual_paise: 100 }] }))).toBe("P0422");          // below band
    expect(await fc(a.offer(app1, { components: [{ code: "Basic Pay", annual_paise: 40_000_000 }] }))).toBe("22023");
    expect(await fc(a.offer(app1, { joining: dateIn(-1) }))).toBe("22023");
    const o = await a.offer(app1);
    expect(o.ctc_paise).toBe(50_000_000); expect(await stage(app1)).toBe("offer");
    const c2 = await a.candidate(); const app2 = await a.apply(post, c2); await a.interviewed(app2);
    expect(await fc(a.offer(app2))).toBe("P0422");                                         // the only vacancy is spoken for
    await R("withdraw_rec_offer", A(U.admin, { p_offer_id: o.offer_id, p_reason: "Budget frozen for the term" }));
    expect(await stage(app1)).toBe("rejected");
    expect((await a.offer(app2)).status).toBe("pending_approval");                          // the vacancy is released again
  });

  it("approval is maker-checker, an extra level applies above the configured threshold, and release needs approval", async () => {
    const { app } = await ready();
    const o = await R("create_rec_offer", A(U.principal, { p_application_id: app, p_components: JSON.stringify(COMPONENTS), p_designation: "PGT Physics", p_joining_date: dateIn(40) }));
    expect(await fc(R("decide_rec_offer", A(U.principal, { p_offer_id: o.offer_id, p_decision: "approve", p_note: "Approving my own offer" })))).toBe("42501");
    expect(await fc(R("release_rec_offer", A(U.admin, { p_offer_id: o.offer_id, p_token_sha256: sha(1), p_letter_ref: null })))).toBe("P0409");
    expect(await fc(R("decide_rec_offer", A(U.admin, { p_offer_id: o.offer_id, p_decision: "approve", p_note: "Admin cannot approve" })))).toBe("42501");
    await R("decide_rec_offer", A(U.principal2, { p_offer_id: o.offer_id, p_decision: "approve", p_note: "Within budget" }));
    expect(await offerStatus(o.offer_id)).toBe("approved");

    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ offer_extra_level_above_paise: 40_000_000 }) }));
    const { app: app2 } = await ready();
    const o2 = await a.offer(app2);
    expect(o2.levels).toBe(2);
    expect((await R("decide_rec_offer", A(U.principal, { p_offer_id: o2.offer_id, p_decision: "approve", p_note: "First level approval" }))).status).toBe("pending_approval");
    expect(await fc(R("decide_rec_offer", A(U.principal, { p_offer_id: o2.offer_id, p_decision: "approve", p_note: "Same person twice" })))).toBe("42501");
    expect((await R("decide_rec_offer", A(U.principal2, { p_offer_id: o2.offer_id, p_decision: "approve", p_note: "Second level approval" }))).status).toBe("approved");
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ offer_extra_level_above_paise: null }) }));

    const { app: app3 } = await ready();
    const o3 = await a.offer(app3);
    const rej = await R("decide_rec_offer", A(U.principal, { p_offer_id: o3.offer_id, p_decision: "reject", p_note: "Compensation too high" }));
    expect(rej.status).toBe("rejected"); expect(await stage(app3)).toBe("interview");      // can be re-offered
    expect((await a.offer(app3)).status).toBe("pending_approval");
  });

  it("the candidate responds with a one-time token: accept is idempotent, replay with the other decision is refused, bad and expired tokens reveal nothing", async () => {
    const { app } = await ready();
    const o = await a.offer(app); await a.approveOffer(o.offer_id);
    const tok = await a.release(o.offer_id);
    expect((await R("release_rec_offer", A(U.admin, { p_offer_id: o.offer_id, p_token_sha256: sha(5), p_letter_ref: null }))).replayed).toBe(true);
    expect(await fc(R("respond_rec_offer_by_token", { p_token_sha256: sha(424242), p_decision: "accept", p_note: null }))).toBe("P0404");
    const acc = await R("respond_rec_offer_by_token", { p_token_sha256: tok, p_decision: "accept", p_note: "Happy to join" });
    expect(acc.status).toBe("accepted");
    expect((await R("respond_rec_offer_by_token", { p_token_sha256: tok, p_decision: "accept", p_note: null })).replayed).toBe(true);
    expect(await fc(R("respond_rec_offer_by_token", { p_token_sha256: tok, p_decision: "decline", p_note: null }))).toBe("P0409");
    expect(await stage(app)).toBe("verification");
    expect((await q(`select 1 from public.rec_verification_checks where application_id = $1 and kind = 'identity'`, [app]))).toHaveLength(1);
    expect((await q(`select 1 from public.rec_outbox where application_id = $1 and template_key = 'offer_released'`, [app]))).toHaveLength(1);
    expect((await q<{ token_sha256: string }>(`select token_sha256 from public.rec_candidate_tokens where application_id = $1`, [app]))[0]!.token_sha256).toBe(tok);

    const { app: appE } = await ready();
    const oe = await a.offer(appE); await a.approveOffer(oe.offer_id); const tokE = await a.release(oe.offer_id);
    await q(`update public.rec_candidate_tokens set expires_at = now() - interval '1 minute' where token_sha256 = $1`, [tokE]);
    expect(await fc(R("respond_rec_offer_by_token", { p_token_sha256: tokE, p_decision: "accept", p_note: null }))).toBe("P0404");

    const { app: appV } = await ready();
    const ov = await a.offer(appV); await a.approveOffer(ov.offer_id); const tokV = await a.release(ov.offer_id);
    await q(`update public.rec_offers set valid_until = now() - interval '1 hour' where id = $1`, [ov.offer_id]);
    expect((await R("respond_rec_offer_by_token", { p_token_sha256: tokV, p_decision: "accept", p_note: null })).status).toBe("expired");
    expect(await offerStatus(ov.offer_id)).toBe("expired"); expect(await stage(appV)).toBe("rejected");
  });

  it("declines end the application and free the vacancy; the sweep expires lapsed offers; staff-recorded responses need a second person", async () => {
    const { app } = await ready();
    const o = await a.offer(app); await a.approveOffer(o.offer_id); const tok = await a.release(o.offer_id);
    expect((await R("respond_rec_offer_by_token", { p_token_sha256: tok, p_decision: "decline", p_note: "Accepted another post" })).status).toBe("declined");
    expect(await stage(app)).toBe("rejected");
    const rc = await q<{ rejection_reason_code: string }>(`select rejection_reason_code from public.rec_applications where id = $1`, [app]);
    expect(rc[0]!.rejection_reason_code).toBe("offer_declined");

    const { app: app2 } = await ready();
    const o2 = await a.offer(app2); await a.approveOffer(o2.offer_id); await a.release(o2.offer_id);
    expect(await fc(R("record_rec_offer_response", A(U.admin, { p_offer_id: o2.offer_id, p_decision: "accept", p_evidence: "Signed copy at office" })))).toBe("42501");   // the offer's author
    await q(`update public.rec_offers set valid_until = now() - interval '1 day' where id = $1`, [o2.offer_id]);
    const sweep = await R("expire_rec_offers", A(U.admin, {}));
    expect(sweep.expired).toBeGreaterThanOrEqual(1);
    expect(await offerStatus(o2.offer_id)).toBe("expired");
    expect((await R("expire_rec_offers", A(U.admin, {}))).expired).toBe(0);
  });
});

describe("verification, references and joining", () => {
  it("needs consent to record results, requires all required checks, and an adverse finding is decided by someone else", async () => {
    const { app, cand } = await ready();
    const o = await a.offer(app); await a.approveOffer(o.offer_id); await a.release(o.offer_id);
    await R("record_rec_offer_response", A(U.admin2, { p_offer_id: o.offer_id, p_decision: "accept", p_evidence: "Signed copy received" }));
    const [chk] = await q<{ id: string }>(`select id from public.rec_verification_checks where application_id = $1`, [app]);
    expect(await fc(R("complete_rec_verification", A(U.admin, { p_application_id: app })))).toBe("P0422");
    expect(await fc(R("record_rec_verification", A(U.admin, { p_check_id: chk!.id, p_result: "clear", p_summary: "ok", p_vendor_ref: null })))).toBe("P0422");   // no background-check consent
    await a.grant(cand, "background_check");
    await R("add_rec_verification_check", A(U.admin, { p_application_id: app, p_kind: "education", p_required: true }));
    const edu = (await q<{ id: string }>(`select id from public.rec_verification_checks where application_id = $1 and kind = 'education'`, [app]))[0]!.id;
    await R("record_rec_verification", A(U.admin, { p_check_id: chk!.id, p_result: "clear", p_summary: "Aadhaar-style ID matched", p_vendor_ref: null }));
    expect(await fc(R("record_rec_verification", A(U.admin, { p_check_id: chk!.id, p_result: "adverse", p_summary: "x", p_vendor_ref: null })))).toBe("P0414");
    await R("record_rec_verification", A(U.admin, { p_check_id: edu, p_result: "adverse", p_summary: "Degree could not be confirmed", p_vendor_ref: "VND-1" }));
    expect(await fc(R("complete_rec_verification", A(U.admin, { p_application_id: app })))).toBe("P0422");
    expect(await fc(R("review_rec_adverse_verification", A(U.admin, { p_check_id: edu, p_decision: "proceed", p_note: "I recorded it myself" })))).toBe("42501");
    await R("review_rec_adverse_verification", A(U.principal, { p_check_id: edu, p_decision: "proceed", p_note: "University confirmed by phone" }));
    expect((await R("complete_rec_verification", A(U.admin, { p_application_id: app }))).status).toBe("joining");
    expect((await R("complete_rec_verification", A(U.admin, { p_application_id: app }))).replayed).toBe(true);
    expect((await q(`select 1 from public.rec_joining_items where application_id = $1`, [app]))).toHaveLength(4);

    const { app: app2, cand: cand2 } = await ready();
    const o2 = await a.offer(app2); await a.approveOffer(o2.offer_id); await a.release(o2.offer_id);
    await R("record_rec_offer_response", A(U.admin2, { p_offer_id: o2.offer_id, p_decision: "accept", p_evidence: "Signed copy received" }));
    await a.grant(cand2, "background_check");
    const c2 = (await q<{ id: string }>(`select id from public.rec_verification_checks where application_id = $1`, [app2]))[0]!.id;
    await R("record_rec_verification", A(U.admin, { p_check_id: c2, p_result: "adverse", p_summary: "Identity mismatch", p_vendor_ref: null }));
    await R("review_rec_adverse_verification", A(U.principal, { p_check_id: c2, p_decision: "reject", p_note: "Identity could not be established" }));
    expect(await stage(app2)).toBe("rejected"); expect(await offerStatus(o2.offer_id)).toBe("withdrawn");
    expect(await fc(R("review_rec_adverse_verification", A(U.principal2, { p_check_id: c2, p_decision: "proceed", p_note: "Changing my mind later" })))).toBe("P0414");
  });

  it("waives a pending check with a reason and records references", async () => {
    const { app } = await ready();
    const o = await a.offer(app); await a.approveOffer(o.offer_id); await a.release(o.offer_id);
    await R("record_rec_offer_response", A(U.admin2, { p_offer_id: o.offer_id, p_decision: "accept", p_evidence: "Signed copy received" }));
    const chk = (await q<{ id: string }>(`select id from public.rec_verification_checks where application_id = $1`, [app]))[0]!.id;
    expect(await fc(R("waive_rec_verification", A(U.principal, { p_check_id: chk, p_reason: "no" })))).toBe("22023");
    await R("waive_rec_verification", A(U.principal, { p_check_id: chk, p_reason: "Verified in person at the interview" }));
    expect((await R("complete_rec_verification", A(U.admin, { p_application_id: app }))).status).toBe("joining");
    const ref = await R("add_rec_reference", A(U.admin, { p_application_id: app, p_referee_name: "Synthetic Referee", p_referee_contact: "referee@example.test", p_relationship: "Former head of department" }));
    expect(await fc(R("record_rec_reference", A(U.admin, { p_reference_id: ref.reference_id, p_outcome: "received", p_rating: null, p_comments: null })))).toBe("22023");
    await R("record_rec_reference", A(U.admin, { p_reference_id: ref.reference_id, p_outcome: "received", p_rating: 5, p_comments: "Reliable and well liked" }));
    expect(await fc(R("record_rec_reference", A(U.admin, { p_reference_id: ref.reference_id, p_outcome: "unreachable", p_rating: null, p_comments: null })))).toBe("P0414");
  });

  it("joining items need accepted documents of this candidate; editing after ready reopens the checklist", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const cand = await a.candidate(); const app = await a.apply(post, cand);
    await a.accepted(app, cand); await a.verified(app, cand);
    expect(await fc(R("mark_rec_joining_ready", A(U.admin, { p_application_id: app })))).toBe("P0422");
    const item = (await q<{ item_code: string }>(`select item_code from public.rec_joining_items where application_id = $1 order by item_code limit 1`, [app]))[0]!.item_code;
    const d = await R("add_rec_candidate_document", A(U.admin, { p_candidate_id: cand, p_application_id: app, p_doc_type: "id_proof", p_storage_key: `recruitment/${TA}/${cand}/d-${nextN()}`, p_sha256: sha(900001), p_mime_type: "image/png", p_size_bytes: 500, p_uploaded_via: "staff" }));
    expect(await fc(R("update_rec_joining_item", A(U.admin, { p_application_id: app, p_item_code: item, p_status: "verified", p_document_id: d.document_id, p_note: null })))).toBe("P0422");   // not reviewed
    const other = await a.candidate();
    const od = await R("add_rec_candidate_document", A(U.admin, { p_candidate_id: other, p_application_id: null, p_doc_type: "id_proof", p_storage_key: `recruitment/${TA}/${other}/d-${nextN()}`, p_sha256: sha(900002), p_mime_type: "image/png", p_size_bytes: 500, p_uploaded_via: "staff" }));
    expect(await fc(R("update_rec_joining_item", A(U.admin, { p_application_id: app, p_item_code: item, p_status: "received", p_document_id: od.document_id, p_note: null })))).toBe("P0404");        // someone else's document
    expect(await fc(R("update_rec_joining_item", A(U.admin, { p_application_id: app, p_item_code: item, p_status: "waived", p_document_id: null, p_note: "no" })))).toBe("22023");
    const done = await a.joiningReady(app, cand);
    expect(done.status).toBe("ready");
    await R("update_rec_joining_item", A(U.admin, { p_application_id: app, p_item_code: item, p_status: "rejected", p_document_id: null, p_note: "Scan unreadable, ask again" }));
    expect((await q<{ status: string }>(`select status from public.rec_joinings where application_id = $1`, [app]))[0]!.status).toBe("open");
    expect(await fc(R("request_rec_onboarding_handoff", A(U.admin, { p_application_id: app })))).toBe("P0422");
  });
});

describe("Module 13 onboarding handoff", () => {
  it("is requested once, approved by a different person, delivered only when the adapter is available, and acknowledged exactly once", async () => {
    const staffBefore = (await q<{ n: number }>(`select count(*)::int n from public.staff_profiles`))[0]!.n;
    const req = await a.requisition({ headcount: 1 }); const post = await a.posting(req);
    const cand = await a.candidate(); const app = await a.apply(post, cand);
    await a.accepted(app, cand); await a.verified(app, cand); await a.joiningReady(app, cand);
    const h = await R("request_rec_onboarding_handoff", A(U.admin, { p_application_id: app }));
    expect(h.status).toBe("pending_approval"); expect(h.idempotency_key).toBe(`rec-handoff:${app}:1`);
    const again = await R("request_rec_onboarding_handoff", A(U.admin, { p_application_id: app }));
    expect(again.replayed).toBe(true); expect(again.handoff_id).toBe(h.handoff_id);
    expect(await fc(R("decide_rec_handoff", A(U.admin, { p_handoff_id: h.handoff_id, p_decision: "approve", p_note: "Admin may not approve" })))).toBe("42501");
    expect(await fc(R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w1", p_limit: 5, p_lease_seconds: 60 })).then((v) => v)).toBe("OK");
    expect((await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w1", p_limit: 5, p_lease_seconds: 60 })).handoffs).toEqual([]);                 // not approved yet
    await R("decide_rec_handoff", A(U.principal, { p_handoff_id: h.handoff_id, p_decision: "approve", p_note: "Documents complete" }));

    const none = await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w1", p_limit: 5, p_lease_seconds: 60 });
    expect(none.adapter).toBe("unavailable"); expect(none.handoffs).toEqual([]);                                                                         // honest: nothing is faked
    await R("set_rec_adapter", A(U.principal, { p_adapter_key: "employees.m13", p_status: "available", p_note: "synthetic test adapter" }));
    const got = await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w1", p_limit: 5, p_lease_seconds: 60 });
    expect(got.handoffs).toHaveLength(1);
    const p = got.handoffs[0];
    expect(p.contract).toBe("recruitment-onboarding-handoff.v1"); expect(p.payload.contract).toBe("recruitment-onboarding-handoff.v1");
    expect(p.payload.candidate.candidate_id).toBe(cand); expect(p.payload.position.requisition_id).toBe(req);
    expect(p.payload.offer.ctc_paise).toBe(50_000_000); expect(Object.keys(p.payload.candidate).sort()).toEqual(["candidate_code", "candidate_id", "email", "experience_years", "full_name", "phone", "qualification"]);
    expect((await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w2", p_limit: 5, p_lease_seconds: 60 })).handoffs).toEqual([]);                  // leased to w1
    expect(await fc(R("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: h.handoff_id, p_m13_employee_ref: "EMP-0001", p_payload_sha256: sha(1) }))).toBe("P0409");   // wrong payload hash
    const ack = await R("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: h.handoff_id, p_m13_employee_ref: "EMP-0001", p_payload_sha256: p.payload_sha256 });
    expect(ack.replayed).toBe(false);
    expect((await R("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: h.handoff_id, p_m13_employee_ref: "EMP-0001", p_payload_sha256: p.payload_sha256 })).replayed).toBe(true);
    expect(await fc(R("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: h.handoff_id, p_m13_employee_ref: "EMP-9999", p_payload_sha256: p.payload_sha256 }))).toBe("P0409");
    expect(await stage(app)).toBe("hired");
    const rq = (await q<{ status: string; filled_count: number }>(`select status, filled_count from public.rec_requisitions where id = $1`, [req]))[0]!;
    expect(rq.filled_count).toBe(1); expect(rq.status).toBe("closed");
    expect((await q<{ status: string }>(`select status from public.rec_postings where id = $1`, [post]))[0]!.status).toBe("closed");
    expect((await q<{ n: number }>(`select count(*)::int n from public.staff_profiles`))[0]!.n).toBe(staffBefore);                                       // Module 14 never creates an employee
    expect(await fc(R("withdraw_rec_application", A(U.admin, { p_application_id: app, p_reason: "Too late to withdraw now" })))).toBe("P0409");
    expect((await q(`select 1 from public.domain_events where event_type = 'recruitment.candidate.hired'`)).length).toBe(1);
    const list = await R<{ status: string; m13_employee_ref: string }[]>("list_rec_handoffs", { p_tenant_id: TA, p_status: "acknowledged" });
    expect(JSON.stringify(list)).not.toContain("@example.test");
    expect(list[0]!.m13_employee_ref).toBe("EMP-0001");
  });

  it("failed deliveries back off, are reclaimed after a lease expires, go to the dead letter queue and can be requeued; a withdrawn candidate cancels an undelivered handoff", async () => {
    await R("set_rec_adapter", A(U.principal, { p_adapter_key: "employees.m13", p_status: "available", p_note: "synthetic test adapter" }));
    const f = await a.fullHire();
    const c1 = await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w1", p_limit: 50, p_lease_seconds: 60 });
    const mine = c1.handoffs.find((h: { handoff_id: string }) => h.handoff_id === f.handoff);
    expect(mine.attempt).toBe(1);
    await R("fail_rec_handoff", { p_tenant_id: TA, p_handoff_id: f.handoff, p_error: "M13 timeout" });
    expect((await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w1", p_limit: 50, p_lease_seconds: 60 })).handoffs.some((h: { handoff_id: string }) => h.handoff_id === f.handoff)).toBe(false);   // backing off
    await q(`update public.rec_onboarding_handoffs set next_attempt_at = now() where id = $1`, [f.handoff]);
    const c2 = await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w2", p_limit: 50, p_lease_seconds: 60 });
    expect(c2.handoffs.find((h: { handoff_id: string }) => h.handoff_id === f.handoff).attempt).toBe(2);
    await q(`update public.rec_onboarding_handoffs set lease_expires_at = now() - interval '1 minute' where id = $1`, [f.handoff]);          // worker died
    const c3 = await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w3", p_limit: 50, p_lease_seconds: 60 });
    expect(c3.handoffs.find((h: { handoff_id: string }) => h.handoff_id === f.handoff).attempt).toBe(3);
    await q(`update public.rec_onboarding_handoffs set attempts = 6 where id = $1`, [f.handoff]);
    expect((await R("fail_rec_handoff", { p_tenant_id: TA, p_handoff_id: f.handoff, p_error: "still failing" })).status).toBe("dead");
    expect(await fc(R("requeue_rec_handoff", A(U.principal, { p_handoff_id: f.handoff, p_note: "no" })))).toBe("22023");
    await R("requeue_rec_handoff", A(U.principal, { p_handoff_id: f.handoff, p_note: "M13 is back, retry delivery" }));
    expect((await q<{ status: string }>(`select status from public.rec_onboarding_handoffs where id = $1`, [f.handoff]))[0]!.status).toBe("approved");

    const g = await a.fullHire();
    await R("withdraw_rec_application", A(U.admin, { p_application_id: g.app, p_reason: "Candidate took another job" }));
    expect(await stage(g.app)).toBe("withdrawn"); expect(await offerStatus(g.offer)).toBe("withdrawn");
    expect((await q<{ status: string }>(`select status from public.rec_onboarding_handoffs where id = $1`, [g.handoff]))[0]!.status).toBe("cancelled");
    const h2 = await q<{ status: string }>(`select status from public.rec_onboarding_handoffs where id = $1`, [f.handoff]);
    expect(h2[0]!.status).toBe("approved");
  });

  it("a requisition with several vacancies fills them one acknowledgement at a time and the same employee reference cannot be reused", async () => {
    await R("set_rec_adapter", A(U.principal, { p_adapter_key: "employees.m13", p_status: "available", p_note: "synthetic test adapter" }));
    const req = await a.requisition({ headcount: 2 }); const post = await a.posting(req, { vacancies: 2 });
    const h1 = await a.fullHire({ req, posting: post }); const h2 = await a.fullHire({ req, posting: post });
    const got = await R("claim_rec_handoffs", { p_tenant_id: TA, p_worker: "w9", p_limit: 50, p_lease_seconds: 60 });
    const by = (id: string) => got.handoffs.find((h: { handoff_id: string }) => h.handoff_id === id);
    await R("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: h1.handoff, p_m13_employee_ref: "EMP-A01", p_payload_sha256: by(h1.handoff).payload_sha256 });
    expect((await q<{ status: string; filled_count: number }>(`select status, filled_count from public.rec_requisitions where id = $1`, [req]))[0]).toMatchObject({ status: "approved", filled_count: 1 });
    await expect(R("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: h2.handoff, p_m13_employee_ref: "EMP-A01", p_payload_sha256: by(h2.handoff).payload_sha256 })).rejects.toMatchObject({ code: "23505" });
    await R("ack_rec_handoff", { p_tenant_id: TA, p_handoff_id: h2.handoff, p_m13_employee_ref: "EMP-A02", p_payload_sha256: by(h2.handoff).payload_sha256 });
    expect((await q<{ status: string }>(`select status from public.rec_requisitions where id = $1`, [req]))[0]!.status).toBe("closed");
    const cost = await R("record_rec_cost", A(U.admin, { p_requisition_id: req, p_category: "advertising", p_amount_paise: 500_000, p_incurred_on: dateIn(0), p_note: "Job board listing" }));
    await R("record_rec_cost", A(U.admin, { p_requisition_id: req, p_category: "background_check", p_amount_paise: 300_000, p_incurred_on: dateIn(0), p_note: null }));
    expect(await fc(R("void_rec_cost", A(U.admin, { p_cost_id: cost.cost_id, p_reason: "Entered twice by mistake" })))).toBe("42501");
    const rep = await R("rec_hiring_cost", { p_tenant_id: TA, p_requisition_id: req });
    expect(rep.total_paise).toBe(800_000); expect(rep.hires).toBe(2); expect(rep.cost_per_hire_paise).toBe(400_000);
    await R("void_rec_cost", A(U.principal, { p_cost_id: cost.cost_id, p_reason: "Entered twice by mistake" }));
    expect((await R("rec_hiring_cost", { p_tenant_id: TA, p_requisition_id: req })).total_paise).toBe(300_000);
    const tth = await R("rec_time_to_hire", { p_tenant_id: TA, p_from: null, p_to: null });
    expect(tth.hires).toBeGreaterThanOrEqual(3); expect(Number(tth.avg_days)).toBeGreaterThanOrEqual(0);
    const funnel = await R("rec_funnel", { p_tenant_id: TA, p_requisition_id: req });
    expect(funnel.hired).toBe(2);
    const vac = await R<{ requisition_id: string; open_vacancies: number; filled: number }[]>("rec_vacancy_status", { p_tenant_id: TA });
    expect(vac.find((v) => v.requisition_id === req)).toMatchObject({ open_vacancies: 0, filled: 2 });
    const src = await R<{ source: string; hired: number }[]>("rec_source_report", { p_tenant_id: TA });
    expect(src[0]!.hired).toBeGreaterThanOrEqual(3);
  });
});

describe("legacy path", () => {
  it("the old direct conversion into staff_profiles is retired", async () => {
    const o = (await q<{ id: string }>(`insert into public.job_openings (tenant_id, title) values ('${TA}', 'Legacy opening') returning id`))[0]!.id;
    const j = (await q<{ id: string }>(`insert into public.job_applications (tenant_id, job_opening_id, candidate_name, stage, offer_approved_by) values ('${TA}', '${o}', 'Legacy Person', 'offered', '${U.principal}') returning id`))[0]!.id;
    expect(await fc(R("convert_candidate_to_staff", { p_tenant_id: TA, p_application_id: j, p_employee_code: "LEG-1", p_joining_date: dateIn(10), p_actor_user_id: U.principal }))).toBe("P0422");
    expect((await q<{ n: number }>(`select count(*)::int n from public.staff_profiles where employee_code = 'LEG-1'`))[0]!.n).toBe(0);
  });
});

describe("Module 18 outbox", () => {
  it("suppresses without consent, waits for the adapter, retries with backoff and dead-letters", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const cand = await a.candidate(); const app = await a.apply(post, cand);
    const m = await R("enqueue_rec_message", A(U.admin, { p_application_id: app, p_template_key: "custom", p_idempotency_key: "msg-custom-0001" }));
    expect(m.status).toBe("pending");
    expect((await R("enqueue_rec_message", A(U.admin, { p_application_id: app, p_template_key: "custom", p_idempotency_key: "msg-custom-0001" }))).status).toBe("pending");
    expect((await q(`select 1 from public.rec_outbox where idempotency_key = 'msg-custom-0001'`))).toHaveLength(1);
    await R("record_rec_consent", A(U.admin, { p_candidate_id: cand, p_purpose: "communication", p_granted: false, p_notice_version: "v1", p_evidence: "asked not to be contacted" }));
    expect((await R("enqueue_rec_message", A(U.admin, { p_application_id: app, p_template_key: "custom", p_idempotency_key: "msg-custom-0002" }))).status).toBe("suppressed");
    await R("set_rec_adapter", A(U.principal, { p_adapter_key: "comms.m18", p_status: "unavailable", p_note: null }));
    expect((await R("claim_rec_outbox", { p_tenant_id: TA, p_worker: "m18", p_limit: 50, p_lease_seconds: 60 })).adapter).toBe("unavailable");
    await R("set_rec_adapter", A(U.principal, { p_adapter_key: "comms.m18", p_status: "available", p_note: "synthetic" }));
    let id = "";
    for (let i = 1; i <= 5; i++) {
      const c = await R("claim_rec_outbox", { p_tenant_id: TA, p_worker: "m18", p_limit: 100, p_lease_seconds: 60 });
      const mine = c.messages.find((x2: { idempotency_key: string }) => x2.idempotency_key === "msg-custom-0001");
      expect(mine.attempt).toBe(i); id = mine.message_id;
      expect(JSON.stringify(mine)).not.toContain("@example.test");                                                                                      // ids only, no contact details
      const r = await R("complete_rec_outbox", { p_tenant_id: TA, p_message_id: id, p_ok: false, p_error: "provider 503" });
      expect(r.status).toBe(i === 5 ? "dead" : "failed");
      await q(`update public.rec_outbox set next_attempt_at = now() where id = $1`, [id]);
    }
    expect((await R("claim_rec_outbox", { p_tenant_id: TA, p_worker: "m18", p_limit: 100, p_lease_seconds: 60 })).messages.some((x2: { message_id: string }) => x2.message_id === id)).toBe(false);
  });

  it("a completed delivery is final and a completion replay is harmless", async () => {
    const req = await a.requisition(); const post = await a.posting(req); const cand = await a.candidate(); const app = await a.apply(post, cand);
    await R("set_rec_adapter", A(U.principal, { p_adapter_key: "comms.m18", p_status: "available", p_note: "synthetic" }));
    const c = await R("claim_rec_outbox", { p_tenant_id: TA, p_worker: "m18", p_limit: 100, p_lease_seconds: 60 });
    const mine = c.messages.find((m: { application_id: string; template_key: string }) => m.application_id === app && m.template_key === "application_received");
    expect((await R("complete_rec_outbox", { p_tenant_id: TA, p_message_id: mine.message_id, p_ok: true, p_error: null })).status).toBe("sent");
    expect((await R("complete_rec_outbox", { p_tenant_id: TA, p_message_id: mine.message_id, p_ok: true, p_error: null })).replayed).toBe(true);
  });
});

describe("talent pool, retention and erasure", () => {
  it("the talent pool needs consent, de-duplicates, searches without contact details and honours withdrawal of consent", async () => {
    const c = await a.candidate({ talentPool: false });
    expect(await fc(R("add_rec_talent_pool", A(U.admin, { p_candidate_id: c, p_application_id: null, p_tags: "{physics}", p_note: null })))).toBe("P0422");
    const c2 = await a.candidate({ talentPool: true, experience: 9 });
    const e = await R("add_rec_talent_pool", A(U.admin, { p_candidate_id: c2, p_application_id: null, p_tags: "{physics,senior}", p_note: "Strong demo lesson" }));
    expect((await R("add_rec_talent_pool", A(U.admin, { p_candidate_id: c2, p_application_id: null, p_tags: "{physics}", p_note: null }))).entry_id).toBe(e.entry_id);
    expect(await fc(R("add_rec_talent_pool", A(U.admin, { p_candidate_id: c2, p_application_id: null, p_tags: "{Bad Tag}", p_note: null })))).toBe("22023");
    const found = await R<{ candidate_code: string }[]>("search_rec_talent_pool", { p_tenant_id: TA, p_tag: "senior", p_min_experience: 5 });
    expect(found).toHaveLength(1); expect(JSON.stringify(found)).not.toMatch(/@|\+91|full_name/);
    await R("record_rec_consent", A(U.admin, { p_candidate_id: c2, p_purpose: "talent_pool", p_granted: false, p_notice_version: "v1", p_evidence: "email" }));
    expect(await R("search_rec_talent_pool", { p_tenant_id: TA, p_tag: "senior", p_min_experience: null })).toEqual([]);
  });

  it("retention anonymises only lapsed candidates with nothing in flight, lists storage keys to delete and never touches hired candidates", async () => {
    const req = await a.requisition(); const post = await a.posting(req);
    const stale = await a.candidate(); const active = await a.candidate(); const hired = await a.fullHire({ req, posting: post });
    const sa = await a.apply(post, active);
    await R("add_rec_candidate_document", A(U.admin, { p_candidate_id: stale, p_application_id: null, p_doc_type: "resume", p_storage_key: `recruitment/${TA}/${stale}/resume-r`, p_sha256: sha(910001), p_mime_type: "application/pdf", p_size_bytes: 100, p_uploaded_via: "staff" }));
    await q(`update public.rec_candidates set retention_until = current_date - 1 where id = any($1)`, [[stale, active, hired.cand]]);
    const dry = await R("run_rec_retention", A(U.principal, { p_dry_run: true }));
    expect(dry.eligible).toBe(1); expect(dry.candidate_ids).toEqual([stale]);
    expect((await q<{ status: string }>(`select status from public.rec_candidates where id = $1`, [stale]))[0]!.status).toBe("active");
    const live = await R("run_rec_retention", A(U.principal, { p_dry_run: false }));
    expect(live.storage_keys_to_delete).toEqual([`recruitment/${TA}/${stale}/resume-r`]);
    const row = (await q<{ full_name: string; email: string | null; phone: string | null; status: string }>(`select full_name, email, phone, status from public.rec_candidates where id = $1`, [stale]))[0]!;
    expect(row).toMatchObject({ full_name: "Anonymised candidate", email: null, phone: null, status: "anonymised" });
    expect((await q<{ status: string }>(`select status from public.rec_candidates where id = $1`, [active]))[0]!.status).toBe("active");
    expect((await q<{ status: string }>(`select status from public.rec_candidates where id = $1`, [hired.cand]))[0]!.status).toBe("active");
    expect(await stage(sa)).toBe("applied");
    expect(await fc(R("record_rec_consent", A(U.admin, { p_candidate_id: stale, p_purpose: "processing", p_granted: true, p_notice_version: "v1", p_evidence: null })))).toBe("P0414");
    expect((await R("run_rec_retention", A(U.principal, { p_dry_run: false }))).eligible).toBe(0);
  });

  it("erasure on request refuses an in-flight offer and anonymises otherwise, idempotently", async () => {
    const { cand, app } = await ready();
    const o = await a.offer(app);
    expect(await fc(R("erase_rec_candidate", A(U.principal, { p_candidate_id: cand, p_reason: "Data subject request received" })))).toBe("P0422");
    await R("withdraw_rec_offer", A(U.admin, { p_offer_id: o.offer_id, p_reason: "Candidate requested erasure" }));
    const e = await R("erase_rec_candidate", A(U.principal, { p_candidate_id: cand, p_reason: "Data subject request received" }));
    expect(e.status).toBe("anonymised");
    expect((await R("erase_rec_candidate", A(U.principal, { p_candidate_id: cand, p_reason: "Data subject request received" }))).replayed).toBe(true);
    expect((await q<{ answers: unknown }>(`select answers from public.rec_applications where id = $1`, [app]))[0]!.answers).toEqual({});
    expect((await q<{ email: string | null }>(`select email from public.rec_candidates where id = $1`, [cand]))[0]!.email).toBeNull();
    expect((await q(`select 1 from public.dpdp_audit_logs where action = 'recruitment.candidate.anonymised' and resource_id = $1`, [cand]))).toHaveLength(1);
  });
});
