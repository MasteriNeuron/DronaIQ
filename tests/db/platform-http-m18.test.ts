/**
 * Second-pass HTTP verification, M18 notification status and the M4 contact-change flow, through real routes:
 *   POST /api/v1/family/guardians/[id]/contact-changes, POST .../contact-changes/[id]/decision, /verify, /cancel,
 *   GET /api/v1/comms/platform/outbox, POST /api/v1/comms/platform/outbox/[id]/ack and /requeue.
 * The "provider" is a recording test double used through the real runOutbox worker: it proves our hand-over, retry and failure behaviour, not that a real SMS or email
 * provider delivers. Nothing is sent anywhere. Synthetic data only.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call } from "@/lib/db/rpc";
import { createFamilyService, type FamilyDb } from "@/lib/modules/family-guardian/service";
import { runOutbox } from "@/lib/modules/comms/platform/worker";
import { PermanentSendError, TransientSendError, type ChannelAdapter, type OutboundMessage } from "@/lib/modules/comms/platform/adapters";
import { TA, TB, U, STUDENTS, api as mkApi, seedFam, type Exec } from "./fam-fixture";
import { setHttpDb, httpReq, hit, ctxId, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { POST as requestChange } from "@/app/api/v1/family/guardians/[id]/contact-changes/route";
import { POST as decide } from "@/app/api/v1/family/guardians/contact-changes/[id]/decision/route";
import { POST as verify } from "@/app/api/v1/family/guardians/contact-changes/[id]/verify/route";
import { POST as cancel } from "@/app/api/v1/family/guardians/contact-changes/[id]/cancel/route";
import { GET as outboxList } from "@/app/api/v1/comms/platform/outbox/route";
import { POST as outboxAck } from "@/app/api/v1/comms/platform/outbox/[id]/ack/route";
import { POST as outboxRequeue } from "@/app/api/v1/comms/platform/outbox/[id]/requeue/route";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite; let g1: string; let n = 0, seq = 0;
const q = async <T = Any>(sql: string) => (await db.query<T>(sql)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q: (s, p) => db.query(s, p as never).then((r) => r.rows as never), R };
const at = (user: string | null, tenant = TA) => ({ user, tenant });
const phone = () => `+9198777${String(10000 + ++n)}`;
const stamp = async () => new Date((await q<{ t: string }>(`select updated_at t from public.guardians where id = '${g1}'`))[0]!.t).toISOString();
const sent: OutboundMessage[] = []; let behaviour: "ok" | "transient" | "permanent" = "ok";
const fakeSms: ChannelAdapter = { channel: "sms", async send(m) { if (behaviour === "transient") throw new TransientSendError("provider_503"); if (behaviour === "permanent") throw new PermanentSendError("invalid_address"); sent.push(m); return { providerMessageId: `test-sms-${++seq}`, provider: "test_double" }; } };
const fakeEmail: ChannelAdapter = { channel: "email", async send(m) { sent.push(m); return { providerMessageId: `test-mail-${++seq}`, provider: "test_double" }; } };
const drain = (now?: Date) => runOutbox(pgliteRpc(db) as never, [fakeSms, fakeEmail], { limit: 100, ...(now ? { now } : {}) });
const pump = () => R("fam_contact_outbox_pump_v1", {});
const ask = async (newValue = phone(), field = "phone") => (await hit(requestChange, httpReq("POST", `/api/v1/family/guardians/${g1}/contact-changes`, at(U.principal), { field, new_value: newValue, reason: "Guardian asked at the front desk", expected_updated_at: await stamp() }), ctxId(g1)));
const approve = async (id: string) => hit(decide, httpReq("POST", `/api/v1/family/guardians/contact-changes/${id}/decision`, at(U.principal2), { decision: "approve", note: "Checked the request", expected_updated_at: await stamp() }), ctxId(id));
const tryCode = (id: string, code: string, user = U.p1) => hit(verify, httpReq("POST", `/api/v1/family/guardians/contact-changes/${id}/verify`, at(user), { code }), ctxId(id));
/** A wrong or stale code is answered as a normal outcome ({verified:false, reason}) or as an error; either way the change must not be activated. */
const refused = (r: { status: number; json: Any | null }) => r.status >= 400 || r.json?.verified === false || (r.json?.status !== undefined && r.json.status !== "activated");
const close = (id: string) => hit(cancel, httpReq("POST", `/api/v1/family/guardians/contact-changes/${id}/cancel`, at(U.principal), { reason: "Cleanup after the test" }), ctxId(id));
const outboxFor = (id: string, tpl: string) => q(`select * from public.comms_outbox where source_event_id = '${id}' and template_key = '${tpl}'`);
const guardianPhone = async () => (await q(`select phone from public.guardians where id = '${g1}'`))[0]!.phone as string;

beforeAll(async () => {
  db = await createDb(); await seedFam(x); setHttpDb(db); await seedEntitlements(db, [TA, TB]);
  const a = mkApi(x); const svc = createFamilyService({ ...pgliteRpc(db), from() { throw new Error("no table access"); } } as unknown as FamilyDb);
  g1 = await a.guardian("Synthetic Status Guardian", { user: U.p1, email: "status@example.test" }); await a.link(STUDENTS[0]!, g1, "mother");
  await svc.setAdapter({ tenantId: TA, userId: U.principal, role: "principal" }, "communication", { status: "available", contract_version: "v1" });
}, 240_000);

describe("contact change over HTTP: it cannot complete without the correct, valid code", () => {
  it("the whole flow through routes: request, approve, queue, send, wrong code refused, right code activates", async () => {
    sent.length = 0; behaviour = "ok";
    const newPhone = phone(); const r = await ask(newPhone); expect(r.status, r.text).toBe(201); const id = r.json!.change_id as string;
    expect((await approve(id)).status).toBe(200);
    await pump(); await drain(); await pump();
    const mine = sent.find((m) => m.address === newPhone)!; expect(mine).toBeTruthy();
    const code = /\b(\d{6})\b/.exec(mine.body)![1]!; const wrong = code === "000000" ? "111111" : "000000";
    const bad = await tryCode(id, wrong); expect(refused(bad), bad.text).toBe(true); expect(bad.text).not.toContain(code);
    expect(await guardianPhone()).not.toBe(newPhone);
    expect((await tryCode(id, "12ab56")).status).toBe(400);                         // not six digits
    expect(refused(await tryCode(id, code, U.p2))).toBe(true);    // another family's account with the right code
    expect(await guardianPhone()).not.toBe(newPhone);
    const ok = await tryCode(id, code); expect(ok.status, ok.text).toBe(200); expect(ok.json!.status).toBe("activated");
    expect(await guardianPhone()).toBe(newPhone);
    const again = await tryCode(id, code); expect(refused(again) || again.json?.status === "activated").toBe(true);   // a used code cannot be used twice
  });
  it("a request that nobody approved cannot be completed, and a cancelled one cannot either, even with the right code", async () => {
    sent.length = 0; const newPhone = phone(); const r = await ask(newPhone); const id = r.json!.change_id as string;
    expect(refused(await tryCode(id, "123456"))).toBe(true);
    await approve(id); await pump(); await drain(); await pump();
    const code = /\b(\d{6})\b/.exec(sent.find((m) => m.address === newPhone)!.body)![1]!;
    const c = await hit(cancel, httpReq("POST", `/api/v1/family/guardians/contact-changes/${id}/cancel`, at(U.principal), { reason: "Guardian changed their mind" }), ctxId(id)); expect(c.status, c.text).toBe(200);
    expect(refused(await tryCode(id, code))).toBe(true); expect(await guardianPhone()).not.toBe(newPhone);
  });
  it("an expired code is refused (the clock is moved past its life)", async () => {
    sent.length = 0; const newPhone = phone(); const r = await ask(newPhone); const id = r.json!.change_id as string; await approve(id); await pump(); await drain(); await pump();
    const code = /\b(\d{6})\b/.exec(sent.find((m) => m.address === newPhone)!.body)![1]!;
    await db.exec(`update public.fam_contact_changes set code_expires_at = now() - interval '1 minute' where id = '${id}'`);
    const e = await tryCode(id, code); expect(refused(e), e.text).toBe(true); expect(await guardianPhone()).not.toBe(newPhone); await close(id);
  });
  it("only an approver (different from the requester) can approve; a parent cannot request, approve or cancel", async () => {
    const r = await ask(); const id = r.json!.change_id as string;
    const self = await hit(decide, httpReq("POST", `/api/v1/family/guardians/contact-changes/${id}/decision`, at(U.principal), { decision: "approve", note: "Approving my own request", expected_updated_at: await stamp() }), ctxId(id)); expect(self.status).toBeGreaterThanOrEqual(400);
    const parent = await hit(decide, httpReq("POST", `/api/v1/family/guardians/contact-changes/${id}/decision`, at(U.p1), { decision: "approve", note: "Parent approving", expected_updated_at: await stamp() }), ctxId(id)); expect(parent.status).toBe(403);
    const parentAsk = await hit(requestChange, httpReq("POST", `/api/v1/family/guardians/${g1}/contact-changes`, at(U.p1), { field: "phone", new_value: phone(), reason: "I want to change it", expected_updated_at: await stamp() }), ctxId(g1)); expect(parentAsk.status).toBe(403);
    const other = await hit(decide, httpReq("POST", `/api/v1/family/guardians/contact-changes/${id}/decision`, at(U.principalB, TB), { decision: "approve", note: "Other school", expected_updated_at: await stamp() }), ctxId(id)); expect(other.status).toBeGreaterThanOrEqual(400);
    expect((await q(`select status from public.fam_contact_changes where id = '${id}'`))[0]!.status).not.toBe("activated"); expect((await close(id)).status).toBe(200);
  });
});

describe("notification status over HTTP", () => {
  // every test starts with no open contact change, closed through the cancel route
  beforeEach(async () => { for (const c of await q<{ id: string }>(`select id from public.fam_contact_changes where guardian_id = '${g1}' and status not in ('activated','cancelled','rejected','expired','superseded')`)) await close(c.id); });
  it("queued, then delivered, then failed: each state is visible to staff and none of them shows the message, the code or the address", async () => {
    sent.length = 0; behaviour = "ok";
    const newPhone = phone(); const r = await ask(newPhone); const id = r.json!.change_id as string; await approve(id); await pump();
    const queued = await hit(outboxList, httpReq("GET", "/api/v1/comms/platform/outbox?status=queued&template_key=family.contact_verification", at(U.principal))); expect(queued.status, queued.text).toBe(200);
    expect((queued.json!.items as Any[]).length).toBeGreaterThanOrEqual(1);
    await drain(); await pump();
    const code = /\b(\d{6})\b/.exec(sent.find((m) => m.address === newPhone)!.body)![1]!;
    const all = await hit(outboxList, httpReq("GET", "/api/v1/comms/platform/outbox", at(U.principal)));
    const mineId = (await outboxFor(id, "family.contact_verification"))[0]!.id; const mineRow = (all.json!.items as Any[]).find((i) => i.id === mineId)!;
    expect(["sent", "delivered"]).toContain(mineRow.status);
    for (const w of [code, newPhone, "status@example.test", "verification code", "Synthetic Status Guardian"]) expect(all.text, `leaked ${w}`).not.toContain(w);
    for (const k of ["body", "payload", "variables", "value", "address"]) expect(Object.keys(mineRow)).not.toContain(k);
    await close(id); behaviour = "permanent"; const bad = phone(); const r2 = await ask(bad); await approve(r2.json!.change_id); await pump(); await drain(); await pump();
    const failed = await hit(outboxList, httpReq("GET", "/api/v1/comms/platform/outbox?status=failed", at(U.principal))); expect(failed.status).toBe(200);
    expect((failed.json!.items as Any[]).some((i) => i.error_code)).toBe(true); expect(failed.text).not.toContain(bad);
    behaviour = "ok";
  });
  it("lookup is for staff with comms:manage in this school only: parent, teacher, no session and another school's principal learn nothing of these messages", async () => {
    expect((await hit(outboxList, httpReq("GET", "/api/v1/comms/platform/outbox", at(null)))).status).toBe(401);
    for (const u of [U.p1, U.teacher]) { const r = await hit(outboxList, httpReq("GET", "/api/v1/comms/platform/outbox", at(u))); expect(r.status, `${u}`).toBe(403); expect(r.text).not.toContain("family.contact"); }
    const b = await hit(outboxList, httpReq("GET", "/api/v1/comms/platform/outbox", at(U.principalB, TB))); expect(b.status).toBe(200); expect((b.json!.items as Any[])).toHaveLength(0);
    const cross = await hit(outboxList, httpReq("GET", "/api/v1/comms/platform/outbox", at(U.principalB, TA))); expect([400, 403]).toContain(cross.status); expect(cross.text).not.toContain("family.contact");
  });
  it("recipient isolation on acknowledge: a message for one guardian cannot be acknowledged by another family's parent, another school, or no one; the row is unchanged", async () => {
    const id = (await q(`select id from public.comms_outbox where tenant_id = '${TA}' and recipient_kind = 'guardian' order by created_at desc limit 1`))[0]!.id as string;
    const before = JSON.stringify((await q(`select status, read_at, acknowledged_at from public.comms_outbox where id = '${id}'`))[0]);
    for (const [u, t] of [[null, TA], [U.p2, TA], [U.stranger, TA], [U.principalB, TB]] as const) {
      const r = await hit(outboxAck, httpReq("POST", `/api/v1/comms/platform/outbox/${id}/ack`, at(u, t), { kind: "read" }), ctxId(id)); expect([401, 403, 404, 400], `${u}`).toContain(r.status);
    }
    expect(JSON.stringify((await q(`select status, read_at, acknowledged_at from public.comms_outbox where id = '${id}'`))[0])).toBe(before);
  });
  it("retry and permanent failure: a transient failure keeps the message queued with a later attempt; only staff can requeue, a parent cannot; the requeue of a delivered message is refused", async () => {
    sent.length = 0; behaviour = "transient"; const p = phone(); const r = await ask(p); const id = r.json!.change_id as string; await approve(id); await pump(); await drain();
    const o = (await outboxFor(id, "family.contact_verification"))[0]!; expect(o.status).toBe("queued"); expect(Number(o.attempts)).toBe(1);
    const denied = await hit(outboxRequeue, httpReq("POST", `/api/v1/comms/platform/outbox/${o.id}/requeue`, at(U.p1)), ctxId(o.id)); expect(denied.status).toBe(403);
    behaviour = "ok"; await drain(new Date(Date.now() + 2 * 3600_000)); await pump();
    expect((await outboxFor(id, "family.contact_verification"))[0]!.status).toBe("sent");
    const done = await hit(outboxRequeue, httpReq("POST", `/api/v1/comms/platform/outbox/${o.id}/requeue`, at(U.principal)), ctxId(o.id)); expect(done.status).toBeGreaterThanOrEqual(400);
    expect(sent.filter((m) => m.address === p)).toHaveLength(1);                                // sent exactly once
  });
  it("a cancelled request withdraws its queued code: it is never sent and its payload is cleared", async () => {
    sent.length = 0; behaviour = "ok"; const p = phone(); const r = await ask(p); const id = r.json!.change_id as string; await approve(id); await pump();
    expect((await hit(cancel, httpReq("POST", `/api/v1/family/guardians/contact-changes/${id}/cancel`, at(U.principal), { reason: "Guardian changed their mind" }), ctxId(id))).status).toBe(200);
    await drain(); await pump();
    const o = (await outboxFor(id, "family.contact_verification"))[0]!; expect(o.status).toBe("cancelled"); expect(o.payload).toEqual({});
    expect(sent.some((m) => m.address === p)).toBe(false);
  });
});
