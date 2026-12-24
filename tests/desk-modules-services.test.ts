import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "./helpers/fake-db";
import { createCredentialsService } from "@/lib/modules/credentials/service";
import { createComplaintsService } from "@/lib/modules/complaints/service";
import { createLostFoundService } from "@/lib/modules/lost-found/service";
import { createAlumniService } from "@/lib/modules/alumni/service";
import { createClassroomLinksService } from "@/lib/modules/classroom-links/service";
import { createPushService } from "@/lib/modules/push/service";
import { createBusAlertsService } from "@/lib/modules/transport-operations/bus-alerts";
import type { NotifyRequest } from "@/core/notifications/types";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";

const T = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const actor = (role: CampusOpsActor["role"], n = 900): CampusOpsActor => ({ tenantId: T, userId: id(n), role });
const admin = actor("admin_staff", 901), principal = actor("principal", 902), teacher = actor("teacher", 903), parent = actor("parent", 904), other = actor("parent", 905);
const clock = (iso: string) => { let t = Date.parse(iso); return { now: () => new Date(t), tick: (ms: number) => { t += ms; } }; };

describe("credentials service", () => {
  const seed = () => fakeDb({
    students: [{ id: id(1), tenant_id: T, full_name: "Riya Sharma", class_label: "8", section: "A", status: "active" }, { id: id(2), tenant_id: T, full_name: "Left Kid", class_label: "8", section: "A", status: "left" }],
  }, { campus_credentials: [["tenant_id", "kind", "serial"]] });

  it("issues one live card per student, and a replacement revokes the old one", async () => {
    const { db, tables } = seed();
    const svc = createCredentialsService(db);
    const first = await svc.issue(admin, { subject_type: "student", subject_id: id(1) });
    expect(first.code).toMatch(/^S[0-9]{7}[0-9A-Z]$/);
    await expect(svc.issue(admin, { subject_type: "student", subject_id: id(1) })).rejects.toMatchObject({ status: 409, code: "card_already_active" });
    const second = await svc.issue(admin, { subject_type: "student", subject_id: id(1), replace: true });
    expect(second.serial).toBe(2);
    expect(tables.campus_credentials!.find((r) => r.id === first.id)!.status).toBe("revoked");
  });

  it("refuses a subject from another school", async () => {
    const { db } = seed();
    await expect(createCredentialsService(db).issue(admin, { subject_type: "student", subject_id: id(77) })).rejects.toMatchObject({ status: 404 });
  });

  it("scan: valid, then a duplicate inside 60 s that is not logged twice, then the next direction", async () => {
    const { db, tables } = seed();
    const c = clock("2026-12-09T03:30:00Z");
    const svc = createCredentialsService(db, { now: c.now });
    const card = await svc.issue(admin, { subject_type: "student", subject_id: id(1) });
    const a = await svc.scan(teacher, { code: card.code, source: "usb_scanner" });
    expect(a).toMatchObject({ verdict: "valid", duplicate: false, direction: "in" });
    expect(a.subject).toMatchObject({ name: "Riya Sharma", class_label: "8-A" });
    c.tick(20_000);
    expect((await svc.scan(teacher, { code: card.code, source: "usb_scanner" })).duplicate).toBe(true);
    expect(tables.credential_scans).toHaveLength(1);
    c.tick(6 * 3600_000);
    expect((await svc.scan(teacher, { code: card.code, source: "usb_scanner" }))).toMatchObject({ direction: "out" });
  });

  it("scan: unknown, revoked and left-school cards are refused, and a bad code never throws", async () => {
    const { db } = seed();
    const svc = createCredentialsService(db);
    expect((await svc.scan(teacher, { code: "garbage", source: "gate_app" })).verdict).toBe("unknown");
    const card = await svc.issue(admin, { subject_type: "student", subject_id: id(1) });
    await svc.setStatus(admin, card.id as string, { status: "lost" });
    expect((await svc.scan(teacher, { code: card.code, source: "gate_app" })).verdict).toBe("lost");
    const gone = await svc.issue(admin, { subject_type: "student", subject_id: id(2) });
    expect((await svc.scan(teacher, { code: gone.code, source: "gate_app" })).verdict).toBe("revoked");
  });

  it("public verify returns name, class and role only, and nothing for a bad card", async () => {
    const { db } = seed();
    const svc = createCredentialsService(db);
    const card = await svc.issue(admin, { subject_type: "student", subject_id: id(1) });
    const ok = await svc.publicVerify(T, `https://x.dronaiq.in/v/${card.code}`);
    expect(ok.verdict).toBe("valid");
    expect(Object.keys(ok.subject!).sort()).toEqual(["class_label", "has_photo", "name", "role_label"].sort());
    await svc.setStatus(admin, card.id as string, { status: "revoked" });
    expect((await svc.publicVerify(T, card.code as string)).subject).toBeNull();
    expect((await svc.publicVerify("22222222-2222-4222-8222-222222222222", card.code as string)).verdict).toBe("unknown");
  });
});

describe("complaints service", () => {
  const seed = () => fakeDb({
    guardians: [{ id: id(10), tenant_id: T, user_id: parent.userId }],
    student_guardians: [{ id: id(11), tenant_id: T, guardian_id: id(10), student_id: id(1) }],
    staff_profiles: [{ id: id(20), tenant_id: T }],
  }, { feedback_tickets: [["tenant_id", "ticket_no"]] });

  it("a parent can file for their own child only", async () => {
    const { db } = seed();
    const svc = createComplaintsService(db);
    const t = await svc.create(parent, { kind: "complaint", category: "fees", subject: "Wrong fee", body: "Charged twice", student_id: id(1) });
    expect(t.ticket_no).toMatch(/^FB\/\d{4}-\d{2}-\d{2}\/001$/);
    await expect(svc.create(other, { kind: "complaint", category: "fees", subject: "Not mine", body: "Another child", student_id: id(1) })).rejects.toMatchObject({ status: 403 });
  });

  it("bullying is forced to urgent, confidential, and hidden from office staff", async () => {
    const { db } = seed();
    const svc = createComplaintsService(db);
    const t = await svc.create(parent, { kind: "complaint", category: "bullying", priority: "low", subject: "Bullied", body: "Someone hit my child" });
    expect(t).toMatchObject({ priority: "urgent", confidential: true });
    await expect(svc.get(admin, t.id as string)).rejects.toMatchObject({ status: 404 });
    expect((await svc.get(principal, t.id as string)).ticket.id).toBe(t.id);
    expect(await svc.list(admin)).toHaveLength(0);
    expect(await svc.list(principal)).toHaveLength(1);
  });

  it("parents never see internal notes and cannot read other people's tickets", async () => {
    const { db } = seed();
    const svc = createComplaintsService(db);
    const t = await svc.create(parent, { kind: "feedback", category: "food", subject: "Canteen", body: "Needs more variety" });
    await svc.comment(admin, t.id as string, { note: "Check with vendor", internal: true });
    await svc.comment(admin, t.id as string, { note: "We are looking into it" });
    const view = await svc.get(parent, t.id as string);
    expect(view.events.map((e) => e.note).filter(Boolean)).toEqual(["We are looking into it"]);
    await expect(svc.get(other, t.id as string)).rejects.toMatchObject({ status: 404 });
    expect(await svc.list(other)).toHaveLength(0);
  });

  it("status flow: staff resolve with a note, parent can reopen or close, nothing else", async () => {
    const { db } = seed();
    const svc = createComplaintsService(db);
    const t = await svc.create(parent, { kind: "complaint", category: "facilities", subject: "Fan broken", body: "Class 8A fan" });
    const id_ = t.id as string;
    await expect(svc.changeStatus(parent, id_, { status: "resolved", note: "done" })).rejects.toMatchObject({ status: 403 });
    await expect(svc.changeStatus(admin, id_, { status: "closed" })).rejects.toMatchObject({ code: "invalid_transition" });
    await svc.changeStatus(admin, id_, { status: "in_progress" });
    await expect(svc.changeStatus(admin, id_, { status: "resolved" })).rejects.toMatchObject({ code: "resolution_note_required" });
    await svc.changeStatus(admin, id_, { status: "resolved", note: "Fan replaced" });
    expect((await svc.changeStatus(parent, id_, { status: "in_progress" })).status).toBe("in_progress");
    await svc.changeStatus(admin, id_, { status: "resolved", note: "Fixed again" });
    expect((await svc.changeStatus(parent, id_, { status: "closed" })).status).toBe("closed");
    await expect(svc.comment(parent, id_, { note: "thanks" })).rejects.toMatchObject({ code: "ticket_closed" });
  });

  it("overdue: lists open tickets past their SLA with an escalation level", async () => {
    const { db, tables } = seed();
    const c = clock("2026-12-09T05:00:00Z");
    const svc = createComplaintsService(db, { now: c.now });
    await svc.create(parent, { kind: "complaint", category: "transport", subject: "Bus late", body: "Every day late" });
    // The database stamps created_at; the fake one uses the wall clock, which would make the SLA window depend on today's date.
    tables.feedback_tickets![0]!.created_at = c.now().toISOString();
    expect(await svc.overdue(principal)).toHaveLength(0);
    c.tick(80 * 3600_000);
    const late = await svc.overdue(principal);
    expect(late).toHaveLength(1);
    expect(late[0]!.escalation).toBe("overdue");
    await expect(svc.overdue(parent)).rejects.toMatchObject({ status: 403 });
  });
});

describe("lost & found service", () => {
  const item = { kind: "found", category: "bottle", title: "Blue bottle", happened_on: "2026-12-01", colour: "blue" } as const;

  it("report → claim → verify → handover, and only office staff can hand over", async () => {
    const { db, tables } = fakeDb({}, { lost_found_items: [["tenant_id", "item_no"]] });
    const svc = createLostFoundService(db);
    const found = await svc.report(admin, item);
    expect(found.item_no).toMatch(/^LF\/F\/\d{4}-\d{2}-\d{2}\/001$/);
    const claim = await svc.claim(parent, found.id as string, { claimant_name: "Mr Sharma", proof_note: "Name on the base" });
    expect(tables.lost_found_items![0]!.status).toBe("claim_pending");
    await expect(svc.handOver(admin, claim.id as string)).rejects.toMatchObject({ code: "claim_not_verified" });
    await expect(svc.verifyClaim(teacher, claim.id as string)).rejects.toMatchObject({ status: 403 });
    await svc.verifyClaim(admin, claim.id as string);
    await expect(svc.handOver(teacher, claim.id as string)).rejects.toMatchObject({ status: 403 });
    await svc.handOver(admin, claim.id as string);
    expect(tables.lost_found_items![0]!.status).toBe("returned");
    await expect(svc.claim(other, found.id as string, { claimant_name: "Someone Else" })).rejects.toMatchObject({ code: "not_claimable" });
  });

  it("rejecting the only claim reopens the item", async () => {
    const { db, tables } = fakeDb({}, { lost_found_items: [["tenant_id", "item_no"]] });
    const svc = createLostFoundService(db);
    const found = await svc.report(admin, item);
    const claim = await svc.claim(parent, found.id as string, { claimant_name: "Not The Owner" });
    await svc.rejectClaim(admin, claim.id as string);
    expect(tables.lost_found_items![0]!.status).toBe("open");
  });

  it("matches suggests the likeliest found item to staff only", async () => {
    const { db } = fakeDb({}, { lost_found_items: [["tenant_id", "item_no"]] });
    const svc = createLostFoundService(db);
    const lost = await svc.report(parent, { ...item, kind: "lost", happened_on: "2026-12-02" });
    await svc.report(admin, item);
    await svc.report(admin, { kind: "found", category: "jewellery", title: "Gold ring", happened_on: "2026-12-02" });
    const m = await svc.matches(admin, lost.id as string);
    expect(m[0]!.item).toMatchObject({ title: "Blue bottle" });
    await expect(svc.matches(parent, lost.id as string)).rejects.toMatchObject({ status: 403 });
  });

  it("only the office can say where a found item is kept; photo keys cannot be URLs", async () => {
    const { db } = fakeDb({}, { lost_found_items: [["tenant_id", "item_no"]] });
    const svc = createLostFoundService(db);
    await expect(svc.report(parent, { ...item, held_at: "Office" })).rejects.toMatchObject({ status: 403 });
    await expect(svc.report(admin, { ...item, photo_storage_key: "https://evil.example/x.png" })).rejects.toThrow();
  });

  it("sweep marks found items older than 90 days as unclaimed", async () => {
    const { db, tables } = fakeDb({}, { lost_found_items: [["tenant_id", "item_no"]] });
    const c = clock("2026-12-09T05:00:00Z");
    const svc = createLostFoundService(db, { now: c.now });
    await svc.report(admin, { ...item, happened_on: "2026-06-01" });
    await svc.report(admin, { ...item, happened_on: "2026-12-05" });
    expect(await svc.sweepUnclaimed(admin)).toEqual({ marked: 1 });
    expect(tables.lost_found_items!.map((r) => r.status).sort()).toEqual(["open", "unclaimed"]);
  });
});

describe("alumni service", () => {
  const form = { full_name: "Riya Sharma", passing_year: 2018, phone: "98765 43210", occupation: "research_academia", linkedin: "riya-sharma", instagram: "@riya.s", scholar: "https://scholar.google.com/citations?user=AbCdEfGh12&hl=en", directory_consent: true };

  it("cleans phone and social links, stores them pending", async () => {
    const { db, tables } = fakeDb();
    const out = await createAlumniService(db).submit(T, form);
    expect(out.status).toBe("pending");
    expect(tables.alumni_profiles![0]).toMatchObject({ phone: "+919876543210", linkedin_url: "https://www.linkedin.com/in/riya-sharma", instagram_url: "https://www.instagram.com/riya.s/", scholar_url: "https://scholar.google.com/citations?user=AbCdEfGh12" });
  });

  it("rejects a wrong profile link, a missing contact and a future year", async () => {
    const svc = createAlumniService(fakeDb().db, { now: () => new Date("2026-12-09") });
    await expect(svc.submit(T, { ...form, linkedin: "https://evil.com/in/x" })).rejects.toMatchObject({ code: "invalid_links" });
    await expect(svc.submit(T, { ...form, phone: undefined })).rejects.toThrow();
    await expect(svc.submit(T, { ...form, passing_year: 2040 })).rejects.toMatchObject({ status: 422 });
  });

  it("the same person submitting twice updates the pending row; a verified one is refused", async () => {
    const { db, tables } = fakeDb();
    const svc = createAlumniService(db);
    await svc.submit(T, form);
    await svc.submit(T, { ...form, city: "Pune" });
    expect(tables.alumni_profiles).toHaveLength(1);
    expect(tables.alumni_profiles![0]!.city).toBe("Pune");
    tables.alumni_profiles![0]!.status = "verified";
    await expect(svc.submit(T, form)).rejects.toMatchObject({ status: 409 });
  });

  it("review needs a real student link; directory shows only verified, consenting alumni and never phone or email", async () => {
    const { db, tables } = fakeDb({ students: [{ id: id(1), tenant_id: T }] });
    const svc = createAlumniService(db);
    await svc.submit(T, form);
    await svc.submit(T, { ...form, full_name: "Private Person", phone: "9876543211", directory_consent: false });
    const [a, b] = tables.alumni_profiles!;
    await expect(svc.review(admin, a!.id as string, { status: "verified", student_id: id(99) })).rejects.toMatchObject({ status: 404 });
    await svc.review(admin, a!.id as string, { status: "verified", student_id: id(1) });
    await svc.review(admin, b!.id as string, { status: "verified" });
    const dir = await svc.directory(T);
    expect(dir).toHaveLength(1);
    expect(dir[0]).not.toHaveProperty("phone");
    expect(dir[0]).not.toHaveProperty("email");
  });

  it("an admin edit does not silently switch off consent", async () => {
    const { db, tables } = fakeDb();
    const svc = createAlumniService(db);
    await svc.submit(T, form);
    await svc.update(admin, tables.alumni_profiles![0]!.id as string, { city: "Delhi" });
    expect(tables.alumni_profiles![0]).toMatchObject({ city: "Delhi", directory_consent: true });
  });
});

describe("classroom links service", () => {
  const seed = () => fakeDb({
    classes: [{ id: id(30), tenant_id: T }, { id: id(31), tenant_id: T }],
    sections: [{ id: id(40), tenant_id: T, class_id: id(30) }, { id: id(41), tenant_id: T, class_id: id(31) }],
    staff_profiles: [{ id: id(20), tenant_id: T, user_id: teacher.userId }],
    teacher_assignments: [{ tenant_id: T, staff_id: id(20), section_id: id(40) }],
    guardians: [{ id: id(10), tenant_id: T, user_id: parent.userId }],
    student_guardians: [{ tenant_id: T, guardian_id: id(10), student_id: id(1) }],
    student_enrollments: [{ tenant_id: T, student_id: id(1), class_id: id(30), section_id: id(40), enrollment_status: "enrolled" }],
  });

  it("accepts Google links only", async () => {
    const svc = createClassroomLinksService(seed().db);
    const ok = await svc.create(admin, { class_id: id(30), label: "Maths 8A", url: "classroom.google.com/c/abc123" });
    expect(ok).toMatchObject({ url: expect.stringMatching(/^https:\/\/classroom\.google\.com\//), link_kind: "classroom" });
    await expect(svc.create(admin, { class_id: id(30), label: "Bad", url: "https://evil.example/c/1" })).rejects.toMatchObject({ code: "invalid_link" });
  });

  it("a teacher can publish only for their own section", async () => {
    const svc = createClassroomLinksService(seed().db);
    await svc.create(teacher, { class_id: id(30), section_id: id(40), label: "Maths 8A", url: "https://meet.google.com/abc-defg-hij" });
    await expect(svc.create(teacher, { class_id: id(31), section_id: id(41), label: "Other", url: "https://meet.google.com/abc-defg-hij" })).rejects.toMatchObject({ status: 403 });
    await expect(svc.create(teacher, { class_id: id(30), label: "Whole class", url: "https://meet.google.com/abc-defg-hij" })).rejects.toMatchObject({ status: 403 });
  });

  it("a parent sees only links for their child's class", async () => {
    const svc = createClassroomLinksService(seed().db);
    await svc.create(admin, { class_id: id(30), label: "Class 8", url: "https://classroom.google.com/c/one" });
    await svc.create(admin, { class_id: id(31), label: "Class 9", url: "https://classroom.google.com/c/two" });
    expect((await svc.list(parent)).map((l) => l.label)).toEqual(["Class 8"]);
    expect(await svc.list(admin)).toHaveLength(2);
  });

  it("a teacher can delete only their own links", async () => {
    const svc = createClassroomLinksService(seed().db);
    const mine = await svc.create(teacher, { class_id: id(30), section_id: id(40), label: "Mine", url: "https://meet.google.com/aaa-bbbb-ccc" });
    const theirs = await svc.create(admin, { class_id: id(30), label: "Theirs", url: "https://classroom.google.com/c/x" });
    await expect(svc.remove(teacher, theirs.id as string)).rejects.toMatchObject({ status: 403 });
    await svc.remove(teacher, mine.id as string);
  });
});

describe("push subscriptions", () => {
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc123", keys: { p256dh: "B".repeat(40), auth: "a".repeat(16) } };
  it("stores a browser subscription once per endpoint", async () => {
    const { db, tables } = fakeDb();
    const svc = createPushService(db);
    await svc.subscribe(T, parent.userId, sub);
    await svc.subscribe(T, parent.userId, sub);
    expect(tables.push_subscriptions).toHaveLength(1);
    await svc.unsubscribe(T, parent.userId, { endpoint: sub.endpoint });
    expect(tables.push_subscriptions).toHaveLength(0);
  });
  it("refuses endpoints that are not a real push service", async () => {
    const svc = createPushService(fakeDb().db);
    await expect(svc.subscribe(T, parent.userId, { ...sub, endpoint: "https://internal.local/hook" })).rejects.toThrow();
    await expect(svc.subscribe(T, parent.userId, { ...sub, endpoint: "http://fcm.googleapis.com/x" })).rejects.toThrow();
  });
});

describe("bus arrival alerts", () => {
  const seed = () => fakeDb({
    transport_trips: [{ id: id(50), tenant_id: T, route_id: id(51), vehicle_id: id(52), direction: "pickup", status: "in_progress" }],
    transport_vehicles: [{ id: id(52), tenant_id: T, reg_no: "MH12AB1234" }],
    transport_stops: [1, 2, 3].map((n) => ({ id: id(60 + n), tenant_id: T, route_id: id(51), stop_order: n, name: `Stop ${n}` })),
    student_transport_assignments: [
      { tenant_id: T, route_id: id(51), student_id: id(1), pickup_stop_id: id(61), drop_stop_id: id(63), status: "active" },
      { tenant_id: T, route_id: id(51), student_id: id(2), pickup_stop_id: id(62), drop_stop_id: id(63), status: "active" },
      { tenant_id: T, route_id: id(51), student_id: id(3), pickup_stop_id: id(63), drop_stop_id: id(63), status: "active" },
    ],
    transport_boarding_events: [{ tenant_id: T, trip_id: id(50), student_id: id(2), event_type: "absent" }],
    students: [{ id: id(1), tenant_id: T, full_name: "Riya Sharma" }, { id: id(2), tenant_id: T, full_name: "Aman Verma" }, { id: id(3), tenant_id: T, full_name: "Zoya Khan" }],
    student_guardians: [1, 2, 3].map((n) => ({ tenant_id: T, student_id: id(n), guardian_id: id(70 + n), receives_alerts: true })),
    guardians: [{ id: id(71), tenant_id: T, phone: "+919876543210" }, { id: id(72), tenant_id: T, phone: "+919876543211" }, { id: id(73), tenant_id: T, phone: null }],
  });
  const run = (notify = vi.fn(async (...args: [NotifyRequest]) => (void args, [{ status: "sent" as const }]))) => ({ notify, svc: createBusAlertsService(seed().db, { notify, schoolName: async () => "Demo School" }) });

  it("tells the parent at the reached stop 'arrived' and the next stop 'approaching'", async () => {
    const { notify, svc } = run();
    // Stop 1 reached: child 1 is at stop 1 (arrived), child 2 is at stop 2 but absent, child 3 is at stop 3 (two away, no alert).
    expect(await svc.onStopReached(T, id(50), { stop_id: id(61) })).toEqual({ alerts: 2, notified: 1, skipped: 1 });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0]).toMatchObject({ eventType: "transport.bus_arrived", audience: "parent", recipientPhone: "+919876543210", variables: ["Demo School", "Riya", "MH12AB1234", "Stop 1"] });
  });

  it("uses a stable idempotency key so a double tap never messages twice", async () => {
    const { notify, svc } = run();
    await svc.onStopReached(T, id(50), { stop_id: id(61) });
    await svc.onStopReached(T, id(50), { stop_id: id(61) });
    const keys = notify.mock.calls.map((c) => (c[0] as { idempotencyKey: string }).idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).toContain(`bus:${id(50)}:${id(61)}:arrived:${id(1)}`);
  });

  it("a guardian without a phone is skipped, and a finished trip is refused", async () => {
    const { notify, svc } = run();
    const out = await svc.onStopReached(T, id(50), { stop_id: id(63) });
    expect(out).toMatchObject({ notified: 0 });
    expect(notify).not.toHaveBeenCalled();
    const d = seed();
    d.tables.transport_trips![0]!.status = "completed";
    await expect(createBusAlertsService(d.db, { notify, schoolName: async () => "S" }).onStopReached(T, id(50), { stop_id: id(61) })).rejects.toMatchObject({ status: 409 });
  });

  it("a stop that is not on the route is refused", async () => {
    const { svc } = run();
    await expect(svc.onStopReached(T, id(50), { stop_id: id(99) })).rejects.toMatchObject({ status: 404 });
  });
});
