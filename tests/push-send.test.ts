import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fakeDb } from "./helpers/fake-db";
import { createPushSender, vapidFromEnv, type PushTransport } from "@/lib/modules/push/send";
import { createBusAlertsService } from "@/lib/modules/transport-operations/bus-alerts";

const T = "11111111-1111-4111-8111-111111111111", T2 = "22222222-2222-4222-8222-222222222222";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const vapid = { publicKey: "pub", privateKey: "priv", subject: "mailto:ops@dronaiq.in" };
const sub = (endpoint: string, tenant = T, user = id(1)) => ({ tenant_id: tenant, user_id: user, endpoint, p256dh: "k", auth: "a" });
const payload = { title: "Demo School", body: "Bus is at Stop 1", url: "/portal/parent", tag: "t" };

describe("vapidFromEnv", () => {
  it("needs all three keys and a mailto: or https: subject", () => {
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VAPID_SUBJECT: "mailto:ops@dronaiq.in" })).toEqual({ publicKey: "a", privateKey: "b", subject: "mailto:ops@dronaiq.in" });
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b" })).toBeNull();
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VAPID_SUBJECT: "javascript:1" })).toBeNull();
    expect(vapidFromEnv({})).toBeNull();
  });
});

describe("push sender", () => {
  it("sends to this school's subscribers only, once per phone", async () => {
    const { db } = fakeDb({ push_subscriptions: [sub("https://fcm.googleapis.com/a"), sub("https://fcm.googleapis.com/b", T, id(2)), sub("https://fcm.googleapis.com/c", T2, id(1)), sub("https://fcm.googleapis.com/d", T, id(3))] });
    const transport = vi.fn<PushTransport>(async () => undefined);
    const r = await createPushSender(db, { vapid, transport }).sendToUsers(T, [id(1), id(2), id(1)], payload);
    expect(r).toEqual({ sent: 2, removed: 0, failed: 0 });
    expect(transport.mock.calls.map((c) => c[0].endpoint).sort()).toEqual(["https://fcm.googleapis.com/a", "https://fcm.googleapis.com/b"]);
  });
  it("removes a phone that is gone (410) and carries on past one that fails", async () => {
    const { db, tables } = fakeDb({ push_subscriptions: [sub("https://fcm.googleapis.com/gone"), sub("https://fcm.googleapis.com/bad"), sub("https://fcm.googleapis.com/ok")] });
    const transport: PushTransport = async (s) => { if (s.endpoint.endsWith("gone")) throw Object.assign(new Error("gone"), { statusCode: 410 }); if (s.endpoint.endsWith("bad")) throw new Error("boom"); };
    const r = await createPushSender(db, { vapid, transport }).sendToUsers(T, [id(1)], payload);
    expect(r).toEqual({ sent: 1, removed: 1, failed: 1 });
    expect(tables.push_subscriptions!.map((s) => s.endpoint).sort()).toEqual(["https://fcm.googleapis.com/bad", "https://fcm.googleapis.com/ok"]);
  });
  it("does nothing when push is not set up or nobody is named", async () => {
    const { db } = fakeDb({ push_subscriptions: [sub("https://fcm.googleapis.com/a")] });
    const transport = vi.fn<PushTransport>(async () => undefined);
    expect(await createPushSender(db, { vapid: null, transport }).sendToUsers(T, [id(1)], payload)).toEqual({ sent: 0, removed: 0, failed: 0 });
    expect(await createPushSender(db, { vapid, transport }).sendToUsers(T, [], payload)).toEqual({ sent: 0, removed: 0, failed: 0 });
    expect(transport).not.toHaveBeenCalled();
  });
});

describe("bus alert with phone push", () => {
  const seed = () => fakeDb({
    transport_trips: [{ id: id(50), tenant_id: T, route_id: id(51), vehicle_id: id(52), direction: "pickup", status: "in_progress" }],
    transport_vehicles: [{ id: id(52), tenant_id: T, reg_no: "MH12AB1234" }],
    transport_stops: [1, 2].map((n) => ({ id: id(60 + n), tenant_id: T, route_id: id(51), stop_order: n, name: `Stop ${n}` })),
    student_transport_assignments: [{ tenant_id: T, route_id: id(51), student_id: id(1), pickup_stop_id: id(61), drop_stop_id: id(62), status: "active" }],
    students: [{ id: id(1), tenant_id: T, full_name: "Riya Sharma" }],
    student_guardians: [{ tenant_id: T, student_id: id(1), guardian_id: id(71), receives_alerts: true }],
    guardians: [{ id: id(71), tenant_id: T, phone: "+919876543210", user_id: id(900) }],
  });
  it("also pushes to the parent's phone, with the child's first name and the stop", async () => {
    const push = vi.fn(async () => ({ sent: 1 }));
    const svc = createBusAlertsService(seed().db, { notify: async () => [{ status: "sent" as const }], schoolName: async () => "Demo School", push });
    expect(await svc.onStopReached(T, id(50), { stop_id: id(61) })).toEqual({ alerts: 2, notified: 1, skipped: 0, pushed: 1 });
    expect(push).toHaveBeenCalledWith(T, [id(900)], expect.objectContaining({ title: "Demo School", body: "MH12AB1234 is at Stop 1 for Riya.", url: "/portal/parent" }));
  });
  it("a repeat tap that WhatsApp already delivered does not push again, and a push problem never breaks the tap", async () => {
    const push = vi.fn(async () => ({ sent: 1 }));
    const dup = createBusAlertsService(seed().db, { notify: async () => [{ status: "duplicate" as const }], schoolName: async () => "Demo School", push });
    await dup.onStopReached(T, id(50), { stop_id: id(61) });
    expect(push).not.toHaveBeenCalled();
    const broken = createBusAlertsService(seed().db, { notify: async () => [{ status: "sent" as const }], schoolName: async () => "Demo School", push: async () => { throw new Error("push down"); } });
    expect(await broken.onStopReached(T, id(50), { stop_id: id(61) })).toMatchObject({ notified: 1, pushed: 0 });
  });
});

describe("service worker", () => {
  const sw = readFileSync("public/sw.js", "utf8");
  it("opens only paths on this site and has no network calls", () => {
    expect(sw).toContain("^\\/(?!\\/)");
    expect(sw).not.toMatch(/fetch\(|importScripts|eval\(/);
  });
});
