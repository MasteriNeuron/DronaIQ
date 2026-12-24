import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, type Rpc } from "@/lib/db/rpc";
import { processEvents } from "@/core/events/processor";
import { buildCommsEventHandlers, NOTICE_EVENTS } from "@/lib/modules/comms/platform/events";
import { T, U, seedMulticampus } from "./multicampus-fixture";

const TA = T.A, TB = T.B;
let db: PGlite, rpc: Rpc, stu: (n: number) => string;
const q = async <T = Record<string, string>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const emit = async (type: string, payload: object, key: string, tenant = TA) => {
  await call(rpc, "emit_domain_event", { p_tenant_id: tenant, p_event_type: type, p_payload: payload, p_idempotency_key: key });
  return (await q("select id from public.domain_events where tenant_id=$1 and idempotency_key=$2", [tenant, key]))[0]!.id!;
};
const sent = (eventId: string) => q("select recipient_kind, recipient_id, channel, status from public.comms_outbox where source_event_id=$1 order by recipient_kind, recipient_id", [eventId]);
const drain = () => processEvents(rpc, buildCommsEventHandlers(rpc), 100);

beforeAll(async () => {
  db = await createDb();
  ({ stu } = await seedMulticampus(db));
  rpc = pgliteRpc(db);
  await db.query("delete from public.domain_events");
}, 240_000);

describe("priority event notices", () => {
  it("handles each listed event type", () => {
    expect(Object.keys(buildCommsEventHandlers(rpc))).toEqual(expect.arrayContaining([...NOTICE_EVENTS]));
  });

  it("tells the school's admissions staff once, in-app, however often the event is delivered", async () => {
    const id = await emit("admission.application.submitted", { application_id: stu(1), version: 1 }, "adm-1");
    expect(await drain()).toMatchObject({ failed: 0 });
    const first = await sent(id);
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((r) => r.recipient_kind === "user" && r.channel === "in_app" && r.status === "queued")).toBe(true);
    const staff = await q("select user_id from public.tenant_memberships where tenant_id=$1 and status='active' and role::text in ('super_admin','principal','admin_staff')", [TA]);
    expect(first.map((r) => r.recipient_id).sort()).toEqual(staff.map((s) => s.user_id).sort());
    await db.query("update public.domain_events set status='pending', attempts=0 where id=$1", [id]);
    await drain();
    expect(await sent(id)).toEqual(first);
    expect((await q("select id from public.comms_outbox where tenant_id=$1", [TB]))).toEqual([]);
  });

  it("tells only guardians whom the custody rules allow", async () => {
    const [g] = await q("insert into public.guardians (tenant_id, full_name, phone) values ($1,'Asha','+919800000001') returning id", [TA]);
    const [h] = await q("insert into public.guardians (tenant_id, full_name, phone) values ($1,'Ravi','+919800000002') returning id", [TA]);
    for (const [gid, state] of [[g!.id, "active"], [h!.id, "suspended"]]) {
      await db.query("insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, verification_status, access_state, receives_alerts) values ($1,$2,$3,'mother','verified',$4,true)", [TA, stu(2), gid, state]);
    }
    await db.query("insert into public.fam_access_grants (tenant_id, link_id, category, allowed) select tenant_id, id, 'transport', true from public.student_guardians where student_id=$1 on conflict do nothing", [stu(2)]);
    const id = await emit("transport.seat.allocated", { student_id: stu(2) }, "seat-1");
    expect(await drain()).toMatchObject({ failed: 0 });
    const to = (await sent(id)).map((r) => r.recipient_id);
    expect(to).toContain(g!.id);
    expect(to).not.toContain(h!.id);
  });

  it("does not announce events that sat unclaimed for more than a week", async () => {
    const id = await emit("admission.application.submitted", { application_id: stu(3), version: 1 }, "adm-old");
    await db.query("update public.domain_events set created_at = now() - interval '8 days' where id=$1", [id]);
    expect(await drain()).toMatchObject({ failed: 0 });
    expect(await sent(id)).toEqual([]);
  });

  it("runs the exam schedule and results queries against the real tables", async () => {
    const none = "00000000-0000-4000-8000-00000000dead";
    await emit("examination.schedule.published", { exam_term_id: none }, "ex-1");
    await emit("examination.schedule.changed", { exam_schedule_id: none }, "ex-2");
    const ready = await emit("examination.results.handoff_completed", { handoff_id: none }, "ex-3");
    expect(await drain()).toMatchObject({ claimed: 3, failed: 0 });
    expect((await sent(ready)).map((r) => r.recipient_id)).toContain(U.pA);
  });

  it("is callable by the service role only", async () => {
    const [p] = await q<{ anon: boolean; authed: boolean }>("select has_function_privilege('anon','public.platform_m18_event_notice_v1(uuid,uuid,timestamptz)','execute') anon, has_function_privilege('authenticated','public.platform_m18_event_notice_v1(uuid,uuid,timestamptz)','execute') authed");
    expect(p).toEqual({ anon: false, authed: false });
  });
});
