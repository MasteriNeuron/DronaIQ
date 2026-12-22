import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { createFamilyService, type FamilyActor, type FamilyDb } from "@/lib/modules/family-guardian/service";
import { TA, TB, U, STUDENTS, api as mkApi, seedFam, type Exec } from "./fam-fixture";

/** Module 4: maker-checker for phone and email changes of guardians with an active login. Synthetic data only. */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
let a: ReturnType<typeof mkApi>; let svc: ReturnType<typeof createFamilyService>;
const who = (role: string, userId: string, tenantId = TA): FamilyActor => ({ tenantId, userId, role });
const code = async (p: () => unknown) => { try { await p(); return 200; } catch (e) { if (e instanceof ApiError) return e.status; if ((e as { name?: string }).name === "ZodError") return 422; throw e; } };
const rc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } return "OK"; };
const P1 = who("principal", U.principal), P2 = who("principal", U.principal2), ADMIN = who("admin_staff", U.admin);
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const stamp = async (g: string) => new Date((await q<{ t: string }>(`select updated_at t from public.guardians where id = '${g}'`))[0]!.t).toISOString();
const row = async (g: string) => (await q<Any>(`select phone, email, user_id, status, updated_at from public.guardians where id = '${g}'`))[0]!;
const outbox = (changeId: string, purpose: string) => q<Any>(`select channel, recipient, payload, status from public.fam_contact_outbox where change_id = '${changeId}' and purpose = '${purpose}'`);
let g1: string, g2: string, gNoLogin: string, gOther: string;
let n = 0; const phone = () => `+9198777${String(10000 + ++n)}`;
const req = async (g: string, over: Record<string, unknown> = {}, by = P1) => svc.requestContactChange(by, g, { field: "phone", new_value: phone(), reason: "Guardian asked at the front desk", expected_updated_at: await stamp(g), ...over }) as Promise<Any>;
const codeFor = async (changeId: string) => (await outbox(changeId, "new_contact_code"))[0]!.payload.code as string;

beforeAll(async () => {
  db = await createDb(); await seedFam(x); a = mkApi(x);
  svc = createFamilyService({ ...pgliteRpc(db), from() { throw new Error("no direct table access in this test"); } } as unknown as FamilyDb);
  g1 = await a.guardian("Synthetic Login One", { user: U.p1, email: "one@example.test" });
  g2 = await a.guardian("Synthetic Login Two", { user: U.p2, email: "two@example.test" });
  gNoLogin = await a.guardian("Synthetic No Login");
  gOther = await a.guardian("Synthetic Phone Owner");
  await a.link(STUDENTS[0]!, g1, "mother");
}, 240_000);

describe("request", () => {
  it("a principal asks; nothing changes yet and the old contact is told through every channel on file", async () => {
    const before = await row(g1); const newPhone = phone();
    const r = await req(g1, { new_value: newPhone });
    expect(r.status).toBe("pending_approval");
    expect(await row(g1)).toEqual(before);                                                    // the old contact stays active, even the timestamp
    const notes = await q<Any>(`select channel, recipient, payload from public.fam_contact_outbox where change_id = '${r.change_id}' and purpose = 'old_contact_notice' order by channel`);
    expect(notes.map((o) => o.channel)).toEqual(["email", "sms"]); expect(notes.map((o) => o.recipient).sort()).toEqual([before.email, before.phone].sort());
    expect(JSON.stringify(notes)).not.toContain(newPhone);                                    // only the masked new value is shown to the old contact
    expect((await q(`select 1 from public.in_app_notifications where user_id = '${U.p1}' and title like 'A change to your contact%'`)).length).toBe(1);
    expect((await q<Any>(`select kind from public.fam_contact_change_events where change_id = '${r.change_id}' order by seq`)).map((e) => e.kind)).toEqual(["requested", "old_contact_notified"]);
    await svc.cancelContactChange(P1, r.change_id, { reason: "Test cleanup" });
  });
  it("only principals request; the guardian with no login goes through the ordinary edit", async () => {
    expect(await code(async () => req(g1, {}, ADMIN as never))).toBe(403);
    expect(await code(async () => svc.requestContactChange(who("parent", U.p1), g1, { field: "phone", new_value: phone(), reason: "I want a new number", expected_updated_at: await stamp(g1) }))).toBe(403);
    expect(await code(async () => req(gNoLogin))).toBe(409);
  });
  it("uses expected_updated_at: stale, missing or malformed is refused", async () => {
    expect(await code(async () => req(g1, { expected_updated_at: "2020-01-01T00:00:00Z" }))).toBe(409);
    expect(await code(async () => svc.requestContactChange(P1, g1, { field: "phone", new_value: phone(), reason: "Missing the stamp" }))).toBe(422);
    expect(await code(async () => req(g1, { expected_updated_at: "yesterday" }))).toBe(422);
  });
  it("rejects bad values, the same value, a phone another guardian has, and other fields", async () => {
    expect(await code(async () => req(g1, { new_value: "12345" }))).toBe(422);
    expect(await code(async () => req(g1, { field: "email", new_value: "not-an-email" }))).toBe(422);
    expect(await code(async () => req(g1, { field: "user_id", new_value: U.p3 }))).toBe(422);
    expect(await code(async () => req(g1, { new_value: (await row(g1)).phone }))).toBe(422);
    expect(await code(async () => req(g1, { new_value: (await row(gOther)).phone }))).toBe(409);
  });
  it("a second open request for the same contact is a conflict; the other field is independent", async () => {
    const r = await req(g2, { field: "email", new_value: "two.new@example.test" });
    expect(await code(async () => req(g2, { field: "email", new_value: "two.other@example.test" }))).toBe(409);
    const other = await req(g2);
    expect(other.status).toBe("pending_approval");
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup one" }); await svc.cancelContactChange(P2, other.change_id, { reason: "Cleanup two" });
  });
  it("another school, a protective hold and a merged record cannot be changed", async () => {
    expect(await code(async () => svc.requestContactChange(who("principal", U.principalB, TB), g1, { field: "phone", new_value: phone(), reason: "Wrong school entirely", expected_updated_at: await stamp(g1) }))).toBe(404);
    const link = (await q<{ id: string }>(`select id from public.student_guardians where guardian_id = '${g1}'`))[0]!.id;
    const c = await R<Any>("open_fam_case", { p_tenant_id: TA, p_actor_user_id: U.principal, p_kind: "safeguarding_concern", p_student_id: STUDENTS[0], p_guardian_id: g1, p_link_id: link, p_severity: "high", p_summary: "A concern recorded by the school for review", p_protective_hold: true });
    expect(await code(async () => req(g1))).toBe(409);
    await R("resolve_fam_case", { p_tenant_id: TA, p_actor_user_id: U.principal2, p_case_id: c.case_id, p_outcome: "no_change", p_resolution: "Reviewed and closed with no change" });
  });
});

describe("maker-checker", () => {
  it("the requester can never approve or reject their own request, in the service or in the database", async () => {
    const r = await req(g1);
    const body = { decision: "approve", note: "Looks fine to me", expected_updated_at: await stamp(g1) };
    expect(await code(async () => svc.decideContactChange(P1, r.change_id, body))).toBe(403);
    expect(await code(async () => svc.decideContactChange(P1, r.change_id, { ...body, decision: "reject" }))).toBe(403);
    expect(await rc(R("decide_fam_contact_change", { p_tenant_id: TA, p_actor_user_id: U.principal, p_change_id: r.change_id, p_decision: "approve", p_note: "Looks fine to me", p_expected_updated_at: body.expected_updated_at }))).toBe("42501");
    expect((await q<Any>(`select status from public.fam_contact_changes where id = '${r.change_id}'`))[0]!.status).toBe("pending_approval");
    await expect(q(`update public.fam_contact_changes set status = 'awaiting_verification', decided_by = requested_by where id = '${r.change_id}'`)).rejects.toThrow();   // check constraint
    await svc.cancelContactChange(P2, r.change_id, { reason: "Cleanup" });
  });
  it("front office, teachers, the guardian and another school cannot decide", async () => {
    const r = await req(g1); const body = { decision: "approve", note: "Approved after checking", expected_updated_at: await stamp(g1) };
    for (const who_ of [ADMIN, who("teacher", U.teacher), who("parent", U.p1)]) expect(await code(async () => svc.decideContactChange(who_, r.change_id, body))).toBe(403);
    expect(await code(async () => svc.decideContactChange(who("principal", U.principalB, TB), r.change_id, body))).toBe(404);
    await svc.cancelContactChange(P2, r.change_id, { reason: "Cleanup" });
  });
  it("a second principal rejects: the contact is unchanged and nothing is sent to the new contact", async () => {
    const r = await req(g1);
    expect(await svc.decideContactChange(P2, r.change_id, { decision: "reject", note: "Could not confirm the request", expected_updated_at: await stamp(g1) })).toMatchObject({ status: "rejected" });
    expect(await outbox(r.change_id, "new_contact_code")).toHaveLength(0);
    expect(await code(async () => svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Changed my mind later", expected_updated_at: await stamp(g1) }))).toBe(409);
  });
  it("approval needs a current expected_updated_at, and is refused if the contact moved on meanwhile", async () => {
    const r = await req(g1);
    expect(await code(async () => svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Approved after checking", expected_updated_at: "2020-01-01T00:00:00Z" }))).toBe(409);
    await svc.updateGuardian(ADMIN, g1, { occupation: "Doctor" });                         // an ordinary edit moves updated_at
    expect(await code(async () => svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Approved after checking", expected_updated_at: "2020-01-01T00:00:01Z" })))
      .toBe(409);
    await svc.cancelContactChange(P2, r.change_id, { reason: "Cleanup" });
  });
});

describe("verification and activation", () => {
  it("approval sends a code to the NEW contact only, hashes it, never returns it, and still changes nothing", async () => {
    const before = await row(g1); const newPhone = phone();
    const r = await req(g1, { new_value: newPhone });
    const res = await svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Checked the request", expected_updated_at: await stamp(g1) }) as Any;
    expect(res.status).toBe("awaiting_verification"); expect(JSON.stringify(res)).not.toMatch(/\b\d{6}\b/);
    const sent = await outbox(r.change_id, "new_contact_code");
    expect(sent).toHaveLength(1); expect(sent[0]).toMatchObject({ channel: "sms", recipient: newPhone });
    expect(await row(g1)).toEqual(before);
    const stored = (await q<Any>(`select code_hash from public.fam_contact_changes where id = '${r.change_id}'`))[0]!.code_hash as string;
    expect(stored).toMatch(/^[0-9a-f]{64}$/); expect(stored).not.toContain(sent[0]!.payload.code);
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup" });
    expect((await outbox(r.change_id, "new_contact_code"))[0]).toMatchObject({ status: "failed" });
    expect((await outbox(r.change_id, "new_contact_code"))[0]!.payload.code).toBeUndefined();   // an unused code is scrubbed
  });
  it("only the guardian's own login can enter the code; a wrong code counts, five wrong codes lock it", async () => {
    const r = await req(g1); await svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Checked the request", expected_updated_at: await stamp(g1) });
    const good = await codeFor(r.change_id); const bad = good === "000000" ? "111111" : "000000";
    for (const w of [P1, P2, ADMIN, who("parent", U.p2)]) expect(await code(async () => svc.verifyContactChange(w, r.change_id, { code: good }))).toBe(404);
    expect(await code(async () => svc.verifyContactChange(who("teacher", U.teacher), r.change_id, { code: good }))).toBe(403);
    expect(await code(async () => svc.verifyContactChange(who("parent", U.p1), r.change_id, { code: "12ab" }))).toBe(422);
    expect(await svc.verifyContactChange(who("parent", U.p1), r.change_id, { code: bad })).toMatchObject({ verified: false, reason: "mismatch", attempts_left: 4 });
    for (let i = 0; i < 4; i++) await svc.verifyContactChange(who("parent", U.p1), r.change_id, { code: bad });
    expect(await svc.verifyContactChange(who("parent", U.p1), r.change_id, { code: good })).toMatchObject({ verified: false, reason: "too_many_attempts" });
    await svc.cancelContactChange(P1, r.change_id, { reason: "Locked out, start again" });
  });
  it("the right code activates the new contact, and only that column moves", async () => {
    const before = await row(g1); const links = await q(`select * from public.student_guardians where guardian_id = '${g1}' order by id`);
    const newPhone = phone(); const r = await req(g1, { new_value: newPhone });
    await svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Checked the request", expected_updated_at: await stamp(g1) });
    expect(await svc.verifyContactChange(who("parent", U.p1), r.change_id, { code: await codeFor(r.change_id) })).toMatchObject({ verified: true, status: "activated" });
    const after = await row(g1);
    expect(after.phone).toBe(newPhone); expect(after.email).toBe(before.email); expect(after.user_id).toBe(before.user_id); expect(after.status).toBe(before.status);
    expect(await q(`select * from public.student_guardians where guardian_id = '${g1}' order by id`)).toEqual(links);
    expect((await outbox(r.change_id, "activation_notice")).map((o) => o.recipient)).toEqual([before.phone]);      // the old contact hears it is done
    expect(await code(async () => svc.verifyContactChange(who("parent", U.p1), r.change_id, { code: "123456" }))).toBe(409);   // cannot be replayed
  });
  it("an email change works the same way and the code goes to the new address", async () => {
    const r = await req(g2, { field: "email", new_value: "Two.Changed@Example.test" });
    await svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Checked the request", expected_updated_at: await stamp(g2) });
    expect(await outbox(r.change_id, "new_contact_code")).toMatchObject([{ channel: "email", recipient: "two.changed@example.test" }]);
    await svc.verifyContactChange(who("parent", U.p2), r.change_id, { code: await codeFor(r.change_id) });
    expect((await row(g2)).email).toBe("two.changed@example.test");
  });
  it("an expired request, and one whose current contact changed after approval, do not activate", async () => {
    const r = await req(g1); await svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Checked the request", expected_updated_at: await stamp(g1) });
    const c = await codeFor(r.change_id);
    await q(`update public.guardians set phone = '${phone()}' where id = '${g1}'`);        // the contact moved by another route
    await expect(svc.verifyContactChange(who("parent", U.p1), r.change_id, { code: c })).rejects.toMatchObject({ status: 409 });
    expect((await q<Any>(`select status from public.fam_contact_changes where id = '${r.change_id}'`))[0]!.status).toBe("awaiting_verification");
    await q(`update public.fam_contact_changes set code_expires_at = now() - interval '1 minute' where id = '${r.change_id}'`);
    expect(await svc.verifyContactChange(who("parent", U.p1), r.change_id, { code: c })).toMatchObject({ verified: false, reason: "expired" });
    expect((await q<Any>(`select status, code_hash from public.fam_contact_changes where id = '${r.change_id}'`))[0]).toMatchObject({ status: "expired", code_hash: null });
  });
  it("a request left unanswered for a week expires and does not block a new one", async () => {
    const r = await req(g2); await q(`update public.fam_contact_changes set expires_at = now() - interval '1 minute' where id = '${r.change_id}'`);
    expect(await svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Approved too late", expected_updated_at: await stamp(g2) })).toMatchObject({ status: "expired" });
    const again = await req(g2); expect(again.status).toBe("pending_approval"); await svc.cancelContactChange(P2, again.change_id, { reason: "Cleanup" });
  });
});

describe("the ordinary edit and the audit history", () => {
  it("nobody can edit the phone or email of a guardian with a login through the ordinary edit, but names still work", async () => {
    for (const w of [ADMIN, P1, who("super_admin", U.principal)]) expect(await code(async () => svc.updateGuardian(w, g1, { email: "direct@example.test" }))).toBe(409);
    expect(await svc.updateGuardian(ADMIN, g1, { occupation: "Engineer" })).toMatchObject({ status: "applied" });
    expect(await svc.updateGuardian(ADMIN, gNoLogin, { email: "direct@example.test" })).toMatchObject({ status: "applied" });
  });
  it("every step is in the event history in order, with masked values only, and the history cannot be changed or deleted", async () => {
    const done = (await q<Any>(`select id from public.fam_contact_changes where status = 'activated' and guardian_id = '${g1}'`))[0]!;
    const ev = await q<Any>(`select kind, detail from public.fam_contact_change_events where change_id = '${done.id}' order by seq`);
    expect(ev.map((e) => e.kind)).toEqual(["requested", "old_contact_notified", "approved", "verification_sent", "verified", "activated"]);
    expect(JSON.stringify(ev)).toMatch(/\*\*\*/); expect(JSON.stringify(ev)).not.toMatch(/\+919877[0-9]{7}/);
    await expect(q(`update public.fam_contact_change_events set kind = 'rejected' where change_id = '${done.id}'`)).rejects.toThrow(/append-only/);
    await expect(q(`delete from public.fam_contact_change_events where change_id = '${done.id}'`)).rejects.toThrow(/append-only/);
    await expect(q(`truncate public.fam_contact_change_events`)).rejects.toThrow(/append-only/);
    await expect(q(`update public.fam_contact_changes set new_value = '+919800000000' where id = '${done.id}'`)).rejects.toThrow();
    const audit = await q<Any>(`select action from public.dpdp_audit_logs where resource_id = '${g1}' and action like 'family.contact_change.%' order by created_at, id`);
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(["family.contact_change.requested", "family.contact_change.approved", "family.contact_change.activated"]));
  });
  it("the guardian sees a masked view of their own request; others see nothing; principals see the details", async () => {
    const done = (await q<Any>(`select id from public.fam_contact_changes where status = 'activated' and guardian_id = '${g1}'`))[0]!;
    const mine = await svc.getContactChange(who("parent", U.p1), done.id) as Any;
    expect(mine.new_value).toMatch(/\*/); expect(mine.requested_by).toBeNull(); expect(mine.reason).toBeNull();
    expect(await code(async () => svc.getContactChange(who("parent", U.p2), done.id))).toBe(404);
    expect(await code(async () => svc.getContactChange(who("principal", U.principalB, TB), done.id))).toBe(404);
    expect(((await svc.getContactChange(P2, done.id)) as Any).new_value).not.toMatch(/\*/);
    const list = await svc.listContactChanges(P1, { guardian_id: g1, status: "activated" }) as Any;
    expect(list.total).toBeGreaterThanOrEqual(1);
    expect(await code(async () => svc.listContactChanges(ADMIN, {}))).toBe(403);
  });
  it("the outbox is fail-closed until the communication adapter is available, and a handed-over code is not kept", async () => {
    const r = await req(g2); await svc.decideContactChange(P2, r.change_id, { decision: "approve", note: "Checked the request", expected_updated_at: await stamp(g2) });
    const admin = who("principal", U.principal);
    expect(await svc.claimContactOutbox(admin, {})).toMatchObject({ adapter: "unavailable", items: [] });
    await svc.setAdapter(admin, "communication", { status: "available", contract_version: "v1" });
    const claim = await svc.claimContactOutbox(admin, { limit: 50 }) as Any;
    const mine = claim.items.find((i: Any) => i.purpose === "new_contact_code" && i.payload.request === r.change_id);
    expect(mine.payload.code).toMatch(/^\d{6}$/);
    await svc.completeContactOutbox(admin, mine.outbox_id, { outcome: "sent", provider_ref: "msg-1" });
    expect((await q<Any>(`select payload from public.fam_contact_outbox where id = '${mine.outbox_id}'`))[0]!.payload.code).toBeUndefined();
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup" });
  });
});
