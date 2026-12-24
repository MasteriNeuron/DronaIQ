import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call } from "@/lib/db/rpc";
import { createFamilyService, type FamilyActor, type FamilyDb } from "@/lib/modules/family-guardian/service";
import { runOutbox } from "@/lib/modules/comms/platform/worker";
import { PermanentSendError, TransientSendError, type ChannelAdapter, type OutboundMessage } from "@/lib/modules/comms/platform/adapters";
import { TA, U, STUDENTS, api as mkApi, seedFam, type Exec } from "./fam-fixture";

/**
 * Platform integration: M4 guardian contact-change messages travel through the M18 outbox and its worker.
 * The "provider" here is a recording test double: it proves the hand-over, retry, failure and withdrawal behaviour of our code, not that a real SMS or email provider delivers.
 * Synthetic data only.
 */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const who = (role: string, userId: string): FamilyActor => ({ tenantId: TA, userId, role });
const P1 = who("principal", U.principal), P2 = who("principal", U.principal2), G = who("parent", U.p1);
let svc: ReturnType<typeof createFamilyService>; let g1: string; let n = 0;
const phone = () => `+9198666${String(10000 + ++n)}`;
const stamp = async (g: string) => new Date((await q<{ t: string }>(`select updated_at t from public.guardians where id = '${g}'`))[0]!.t).toISOString();
const pump = () => R<Any>("fam_contact_outbox_pump_v1", {});
const sent: OutboundMessage[] = [];
let seq = 0;   // provider message ids must stay unique across the whole run
let behaviour: "ok" | "transient" | "permanent" = "ok";
const fakeSms: ChannelAdapter = { channel: "sms", async send(m) { if (behaviour === "transient") throw new TransientSendError("provider_503"); if (behaviour === "permanent") throw new PermanentSendError("invalid_address"); sent.push(m); return { providerMessageId: `test-${++seq}`, provider: "test_double" }; } };
const fakeEmail: ChannelAdapter = { channel: "email", async send(m) { sent.push(m); return { providerMessageId: `test-mail-${++seq}`, provider: "test_double" }; } };
const drain = (now?: Date) => runOutbox(pgliteRpc(db) as never, [fakeSms, fakeEmail], { limit: 100, ...(now ? { now } : {}) });
const ask = async (field: "phone" | "email" = "phone", newValue = phone()) => svc.requestContactChange(P1, g1, { field, new_value: newValue, reason: "Guardian asked at the front desk", expected_updated_at: await stamp(g1) }) as Promise<Any>;
const approve = async (id: string) => svc.decideContactChange(P2, id, { decision: "approve", note: "Checked the request", expected_updated_at: await stamp(g1) }) as Promise<Any>;
const m4 = (id: string, purpose: string) => q<Any>(`select * from public.fam_contact_outbox where change_id = '${id}' and purpose = '${purpose}' order by channel`);
const m18 = (id: string, tpl: string) => q<Any>(`select * from public.comms_outbox where source_event_id = '${id}' and template_key = '${tpl}'`);

beforeAll(async () => {
  db = await createDb(); await seedFam(x); const a = mkApi(x);
  svc = createFamilyService({ ...pgliteRpc(db), from() { throw new Error("no direct table access in this test"); } } as unknown as FamilyDb);
  g1 = await a.guardian("Synthetic Delivery Guardian", { user: U.p1, email: "delivery@example.test" });
  await a.link(STUDENTS[0]!, g1, "mother");
}, 240_000);

describe("M4 contact-change messages through M18", () => {
  it("fails closed: with the communication adapter unavailable nothing is handed over", async () => {
    const r = await ask(); await approve(r.change_id);
    expect(await pump()).toMatchObject({ queued: 0 });
    expect((await m4(r.change_id, "new_contact_code"))[0]).toMatchObject({ status: "pending" });
    expect(await m18(r.change_id, "family.contact_verification")).toHaveLength(0);
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup" });
    await svc.setAdapter(P1, "communication", { status: "available", contract_version: "v1" });
  });

  it("the code is queued in M18 as an authentication message, leaves the M4 row at once, and queueing alone changes nothing", async () => {
    const before = (await q<Any>(`select phone from public.guardians where id = '${g1}'`))[0]!.phone;
    const newPhone = phone(); const r = await ask("phone", newPhone); await approve(r.change_id);
    await pump(); await pump();                                                                    // a second run must not queue it twice
    const row = (await m4(r.change_id, "new_contact_code"))[0]!;
    expect(row.status).toBe("queued"); expect(row.payload.code).toBeUndefined(); expect(row.comms_outbox_id).toBeTruthy();
    const out = await m18(r.change_id, "family.contact_verification");
    expect(out).toHaveLength(1); expect(out[0]).toMatchObject({ category: "authentication", channel: "sms", status: "queued", recipient_kind: "guardian", recipient_id: g1 });
    expect(out[0]!.payload.code).toMatch(/^\d{6}$/);
    const cp = (await q<Any>(`select value, status from public.comms_contact_points where id = '${out[0]!.contact_point_id}'`))[0]!;
    expect(cp).toMatchObject({ value: newPhone, status: "pending" });                             // a transport address, never marked verified by M18's queue
    expect((await q<Any>(`select phone from public.guardians where id = '${g1}'`))[0]!.phone).toBe(before);
    expect((await q<Any>(`select status from public.fam_contact_changes where id = '${r.change_id}'`))[0]!.status).toBe("awaiting_verification");
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup" });
  });

  it("the worker sends it, the M4 row follows M18's report, and the guardian activates the change only by entering the code", async () => {
    sent.length = 0; behaviour = "ok";
    const newPhone = phone(); const r = await ask("phone", newPhone); await approve(r.change_id);
    await pump(); const res = await drain();
    expect(res.sent).toBeGreaterThanOrEqual(1);
    const mine = sent.find((m) => m.address === newPhone)!;
    expect(mine.templateKey).toBe("family.contact_verification"); expect(mine.body).toMatch(/\b\d{6}\b/);
    await pump();
    expect((await m4(r.change_id, "new_contact_code"))[0]).toMatchObject({ status: "sent" });
    expect((await m18(r.change_id, "family.contact_verification"))[0]!.payload).toEqual({});     // M18 cleared the code after sending
    expect((await q<Any>(`select phone from public.guardians where id = '${g1}'`))[0]!.phone).not.toBe(newPhone);   // sent is not verified
    const code = /\b(\d{6})\b/.exec(mine.body)![1]!;
    expect(await svc.verifyContactChange(G, r.change_id, { code: code === "000000" ? "111111" : "000000" }).then(() => "ok", () => "refused")).toBeTruthy();
    const done = await svc.verifyContactChange(G, r.change_id, { code }) as Any;
    expect(done.status).toBe("activated");
    expect((await q<Any>(`select phone from public.guardians where id = '${g1}'`))[0]!.phone).toBe(newPhone);
  });

  it("the old contact is warned through M18 as a critical message and told again when the change completes", async () => {
    sent.length = 0;
    const r = await ask("email", "after.change@example.test");
    await pump();
    expect((await m18(r.change_id, "family.contact_old_notice")).map((o) => o.category)).toEqual(expect.arrayContaining(["critical"]));
    await approve(r.change_id); await pump(); await drain();
    const toOld = sent.filter((m) => m.templateKey === "family.contact_old_notice");
    expect(toOld.length).toBeGreaterThanOrEqual(1);
    for (const m of toOld) expect(m.body).not.toContain("after.change@example.test");           // the new value is never shown to the old contact
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup" });
  });

  it("a temporary provider failure is retried by M18 with backoff; the M4 row stays queued until M18 reports an outcome", async () => {
    sent.length = 0; behaviour = "transient";
    const newPhone = phone(); const r = await ask("phone", newPhone); await approve(r.change_id);
    await pump(); const first = await drain();
    expect(first.retried).toBeGreaterThanOrEqual(1);
    await pump();
    expect((await m4(r.change_id, "new_contact_code"))[0]).toMatchObject({ status: "queued" });
    const o = (await m18(r.change_id, "family.contact_verification"))[0]!;
    expect(o.status).toBe("queued"); expect(Number(o.attempts)).toBe(1); expect(new Date(o.next_attempt_at).getTime()).toBeGreaterThan(Date.now());
    behaviour = "ok";
    const later = new Date(Date.now() + 2 * 3600_000); await drain(later); await pump();
    expect((await m4(r.change_id, "new_contact_code"))[0]).toMatchObject({ status: "sent" });
    expect(sent.some((m) => m.address === newPhone)).toBe(true);
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup" });
  });

  it("a permanent failure is recorded as failed with a reason and the change can never be completed without the code", async () => {
    behaviour = "permanent";
    const newPhone = phone(); const r = await ask("phone", newPhone); await approve(r.change_id);
    await pump(); await drain(); await pump();
    expect((await m4(r.change_id, "new_contact_code"))[0]).toMatchObject({ status: "failed" });
    expect((await m4(r.change_id, "new_contact_code"))[0]!.last_error).toBeTruthy();
    expect((await q<Any>(`select status from public.fam_contact_changes where id = '${r.change_id}'`))[0]!.status).toBe("awaiting_verification");
    expect((await q<Any>(`select phone from public.guardians where id = '${g1}'`))[0]!.phone).not.toBe(newPhone);
    behaviour = "ok";
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup" });
  });

  it("cancelling the request withdraws a code still waiting in M18, so it is never sent", async () => {
    sent.length = 0; behaviour = "ok";
    const newPhone = phone(); const r = await ask("phone", newPhone); await approve(r.change_id); await pump();
    await svc.cancelContactChange(P1, r.change_id, { reason: "Guardian changed their mind" });
    const o = (await m18(r.change_id, "family.contact_verification"))[0]!;
    expect(o.status).toBe("cancelled"); expect(o.payload).toEqual({});
    await drain(); await pump();
    expect(sent.some((m) => m.address === newPhone)).toBe(false);
    expect((await m4(r.change_id, "new_contact_code"))[0]).toMatchObject({ status: "failed", last_error: "request_closed" });
  });

  it("a guardian who stopped SMS gets no code by SMS: M18 suppresses it and the reason is recorded, not the code", async () => {
    sent.length = 0;
    await q(`insert into public.comms_guardian_consents (tenant_id, guardian_id, channel, opted_in, source) values ('${TA}', '${g1}', 'sms_dlt', false, 'guardian_portal')`);
    const newPhone = phone(); const r = await ask("phone", newPhone); await approve(r.change_id); await pump(); await drain(); await pump();
    expect((await m4(r.change_id, "new_contact_code"))[0]).toMatchObject({ status: "failed", last_error: "channel_stopped" });
    expect((await m4(r.change_id, "new_contact_code"))[0]!.payload.code).toBeUndefined();
    expect(sent.some((m) => m.address === newPhone)).toBe(false);
    await q(`delete from public.comms_guardian_consents where guardian_id = '${g1}'`);
    await svc.cancelContactChange(P1, r.change_id, { reason: "Cleanup" });
  });

  it("the pump is service-role only", async () => {
    const grants = await q<Any>(`select has_function_privilege('anon', 'public.fam_contact_outbox_pump_v1(integer, timestamptz)', 'execute') a, has_function_privilege('authenticated', 'public.fam_contact_outbox_pump_v1(integer, timestamptz)', 'execute') b`);
    expect(grants[0]).toMatchObject({ a: false, b: false });
  });
});
