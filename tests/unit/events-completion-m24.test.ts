import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import {
  createEventSchema,
  eventAuditQuerySchema,
  eventBudgetDecisionSchema,
  eventGuestSchema,
  eventResourceDecisionSchema,
  eventResourceSchema,
  eventSupportSchema,
  patchEventSchema,
} from "@/lib/modules/activities/schemas";
import { createActivitiesEventsV1 } from "@/lib/modules/activities/events-v1";

const SESSION = "40000000-0000-4000-8000-000000000001";
const ACTOR = { tenantId: "00000000-0000-4000-8000-000000000001", userId: "10000000-0000-4000-8000-000000000001", role: "principal" as const };
const EVENT = "50000000-0000-4000-8000-000000000001";

type Call = { name: string; args: Record<string, unknown> };
function fakeDb(respond: (c: Call) => { data?: unknown; error?: { code: string } | null }) {
  const calls: Call[] = [];
  const db = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      const r = respond({ name, args });
      return { data: r.data ?? null, error: r.error ?? null };
    },
    from: () => { throw new Error("no direct table reads expected in this path"); },
  } as unknown as SupabaseClient;
  return { db, calls };
}

describe("M24 schemas", () => {
  it("loads, and a partial update does not reset fields it did not name", () => {
    const patch = patchEventSchema.parse({ description: "bring a pen" });
    expect(patch).toEqual({ description: "bring a pen" });
    expect(patchEventSchema.safeParse({}).success).toBe(false);
  });

  it("applies defaults only to a new event, and validates dates and times", () => {
    const base = { academic_session_id: SESSION, title: "Science fair", event_type: "exhibition", starts_on: "2027-01-10", ends_on: "2027-01-10" };
    const created = createEventSchema.parse(base);
    expect(created).toMatchObject({ waitlist_enabled: true, requires_guardian_consent: true, fee_amount_paise: 0, visibility: "school", calendar_type: "cultural", category: "other" });
    expect(createEventSchema.safeParse({ ...base, ends_on: "2027-01-09" }).success).toBe(false);
    expect(createEventSchema.safeParse({ ...base, starts_at: "10:00", ends_at: "09:00" }).success).toBe(false);
    expect(createEventSchema.safeParse({ ...base, visibility: "everyone" }).success).toBe(false);
    expect(createEventSchema.safeParse({ ...base, reminder_days: [1, 9] }).success).toBe(false);
    expect(createEventSchema.safeParse({ ...base, reminder_days: [1, 7] }).success).toBe(true);
    expect(patchEventSchema.safeParse({ starts_on: "2027-02-02", ends_on: "2027-02-01" }).success).toBe(false);
  });

  it("validates the resource, budget, support, guest and audit inputs", () => {
    expect(eventResourceSchema.safeParse({ label: "Projector" }).success).toBe(false);
    expect(eventResourceSchema.safeParse({ kind: "equipment", label: "Projector", quantity: 2 }).success).toBe(true);
    expect(eventResourceDecisionSchema.safeParse({ decision: "reject" }).success).toBe(false);
    expect(eventBudgetDecisionSchema.safeParse({ action: "reject", note: "no" }).success).toBe(false);
    expect(eventSupportSchema.safeParse({ kind: "transport", idempotency_key: "abcdefgh" }).success).toBe(false);
    expect(eventGuestSchema.safeParse({ full_name: "A", phone: "123", idempotency_key: "abcdefgh" }).success).toBe(false);
    expect(eventAuditQuerySchema.parse({ limit: "50", offset: "0" })).toEqual({ limit: 50, offset: 0 });
  });
});

describe("M24 events service contract", () => {
  it("lists and reads events only through the database functions with the viewer's id", async () => {
    const { db, calls } = fakeDb((c) => ({ data: c.name === "activities_event_list_v1" ? [{ id: EVENT }] : { id: EVENT } }));
    const svc = createActivitiesEventsV1(db);
    await svc.listEvents(ACTOR.tenantId, ACTOR.userId, { campus_id: "c1", from: "2027-01-01" });
    await svc.getEvent(ACTOR.tenantId, EVENT, ACTOR.userId);
    expect(calls[0]).toMatchObject({ name: "activities_event_list_v1", args: { p_tenant_id: ACTOR.tenantId, p_actor_id: ACTOR.userId, p: { campus_id: "c1", from: "2027-01-01", limit: 500 } } });
    expect(calls[1]).toMatchObject({ name: "activities_event_get_v1", args: { p_event_id: EVENT, p_actor_id: ACTOR.userId } });
  });

  it("checks event access before returning the roster, history, approvals or report", async () => {
    const { db, calls } = fakeDb(() => ({ error: { code: "P0404" } }));
    const svc = createActivitiesEventsV1(db);
    await expect(svc.eventHistory(ACTOR, EVENT)).rejects.toMatchObject({ status: 404 });
    await expect(svc.eventApprovals(ACTOR, EVENT)).rejects.toMatchObject({ status: 404 });
    await expect(svc.eventReport(ACTOR, EVENT)).rejects.toMatchObject({ status: 404 });
    await expect(svc.listEventParticipations(ACTOR, EVENT)).rejects.toMatchObject({ status: 404 });
    expect(calls.map((c) => c.name)).toEqual(Array(4).fill("activities_event_access_v1"));
    expect(calls.map((c) => c.args.p_mode)).toEqual(["roster", "roster", "roster", "view"]);
  });

  it("maps database refusals to the API's codes", async () => {
    const cases: [string, number][] = [["42501", 403], ["P0404", 404], ["P0409", 409], ["P0413", 409], ["P0415", 422], ["P0451", 409], ["22023", 422], ["P0503", 503]];
    for (const [code, status] of cases) {
      const { db } = fakeDb(() => ({ error: { code } }));
      const err = await createActivitiesEventsV1(db).cancelEvent(ACTOR, EVENT, { reason: "Heavy rain" }).catch((e) => e);
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(status);
    }
  });

  it("passes resource, budget, support, guest and reminder requests to the right functions", async () => {
    const { db, calls } = fakeDb(() => ({ data: { ok: true } }));
    const svc = createActivitiesEventsV1(db);
    await svc.saveResource(ACTOR, EVENT, { kind: "equipment", label: "Projector" });
    await svc.decideResource(ACTOR, "60000000-0000-4000-8000-000000000001", { decision: "confirm" });
    await svc.saveBudgetLine(ACTOR, EVENT, { category: "prizes", planned_paise: 5000 });
    await svc.decideBudget(ACTOR, EVENT, { action: "submit" });
    await svc.requestSupport(ACTOR, EVENT, { kind: "medical", idempotency_key: "support-key-1" });
    await svc.inviteGuest(ACTOR, EVENT, { full_name: "Chief Guest", phone: "+919800000001", idempotency_key: "guest-key-001" });
    await svc.runReminders(ACTOR, { on: "2027-03-03" });
    await svc.auditList(ACTOR, { event_id: EVENT, limit: "20" });
    expect(calls.map((c) => c.name)).toEqual([
      "activities_event_resource_save_v1", "activities_event_resource_decide_v1", "activities_event_budget_save_v1", "activities_event_budget_decide_v1",
      "activities_event_support_v1", "activities_event_guest_v1", "activities_event_reminders_v1", "activities_event_audit_list_v1",
    ]);
    expect(calls[6]!.args).toMatchObject({ p_on: "2027-03-03" });
    expect(calls[7]!.args).toMatchObject({ p: { event_id: EVENT, limit: 20 } });
    await expect(svc.saveResource(ACTOR, EVENT, { label: "no kind" })).rejects.toThrow();
  });

  it("a family member sees only their own children's registrations", async () => {
    const seen: string[] = [];
    const db = {
      rpc: async (fn: string) => ({ data: fn === "family_student_ids_v1" ? [] : { access: "family", role: "parent", campus_id: null }, error: null }),
      from: (table: string) => {
        seen.push(table);
        const q: Record<string, unknown> = {};
        const chain = () => q;
        for (const m of ["select", "eq", "in", "order", "range"]) q[m] = chain;
        (q as { then: unknown }).then = (res: (v: unknown) => void) => res({ data: table === "guardians" ? [] : [], error: null, count: 0 });
        return q;
      },
    } as unknown as SupabaseClient;
    const out = await createActivitiesEventsV1(db).listEventParticipations({ ...ACTOR, role: "parent" }, EVENT);
    expect(out.items).toEqual([]);
    expect(seen).toEqual(["event_participations"]);   // the query is prepared but returns early: no accessible child
    expect(seen).not.toContain("staff_profiles");
  });
});
