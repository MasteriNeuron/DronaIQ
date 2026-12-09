import { describe, expect, it } from "vitest";
import { fakeDb } from "./helpers/fake-db";
import { QUEUE_MAX, enqueue, extractCode, parseQueue, savedOfflineView, sourceFor, viewFor, type ScanReply } from "@/components/gate/logic";
import { pickScanTime } from "@/lib/modules/credentials/engine";
import { createCredentialsService } from "@/lib/modules/credentials/service";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";

const T = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const guard: CampusOpsActor = { tenantId: T, userId: id(900), role: "admin_staff" };
const who = { name: "Riya Sharma", class_label: "8", role_label: "Student" };
const reply = (r: Partial<ScanReply>): ScanReply => ({ verdict: "valid", duplicate: false, direction: "in", subject: who, ...r });

describe("gate screen logic", () => {
  it("takes the code from a typed value, a scanner burst or the QR link, and nothing else", () => {
    expect(extractCode("  s0000183q ")).toBe("S0000183Q");
    expect(extractCode("https://nalanda.dronaiq.in/v/S0000183Q")).toBe("S0000183Q");
    expect(extractCode("https://nalanda.dronaiq.in/v/S0000183Q?x=1")).toBe("S0000183Q");
    expect(extractCode("https://evil.test/v/S0000183Q/../../x")).toBe("S0000183Q");
    expect(extractCode("x".repeat(500))).toHaveLength(40);
  });
  it("each verdict has a colour, an icon and a word in English and Hindi", () => {
    const v = (verdict: ScanReply["verdict"]) => viewFor(reply({ verdict }));
    expect([v("valid").tone, v("valid").icon, v("valid").en, v("valid").hi]).toEqual(["good", "✓", "VALID", "मान्य"]);
    expect(v("expired").tone).toBe("warn");
    expect(v("not_yet_valid").tone).toBe("warn");
    expect(v("revoked").tone).toBe("bad");
    expect(v("lost")).toMatchObject({ tone: "bad", en: "REPORTED LOST" });
    expect(viewFor(reply({ verdict: "unknown", subject: null }))).toMatchObject({ tone: "none", en: "NOT FOUND", name: null });
    for (const x of ["valid", "expired", "not_yet_valid", "revoked", "lost", "unknown"] as const) expect(v(x).hi).not.toBe("");
  });
  it("shows the person and direction only for a valid scan; a repeat is neutral, never green", () => {
    expect(viewFor(reply({}))).toMatchObject({ name: "Riya Sharma", detail: "Student · Class 8", direction: { en: "IN", hi: "अंदर" } });
    expect(viewFor(reply({ direction: "out" })).direction).toEqual({ en: "OUT", hi: "बाहर" });
    expect(viewFor(reply({ verdict: "revoked" })).direction).toBeNull();
    const dup = viewFor(reply({ duplicate: true }), 12);
    expect(dup).toMatchObject({ tone: "info", en: "ALREADY SCANNED", direction: null });
    expect(dup.detail).toContain("12s ago");
  });
  it("an offline scan is saved and never shown as valid", () => {
    expect(savedOfflineView()).toMatchObject({ tone: "warn", en: "SAVED OFFLINE" });
  });
  it("the offline queue keeps order, is capped, and drops anything malformed", () => {
    let q = enqueue([], { code: "S0000001X", source: "usb_scanner", at: "2026-12-09T08:00:00.000Z" });
    q = enqueue(q, { code: "S0000002X", source: "gate_app", at: "2026-12-09T08:00:05.000Z" });
    expect(q.map((x) => x.code)).toEqual(["S0000001X", "S0000002X"]);
    let big = q;
    for (let i = 0; i < QUEUE_MAX + 20; i++) big = enqueue(big, { code: `C${i}`, source: "gate_app", at: "2026-12-09T08:00:00.000Z" });
    expect(big).toHaveLength(QUEUE_MAX);
    expect(parseQueue(JSON.stringify(q))).toEqual(q);
    expect(parseQueue("not json")).toEqual([]);
    expect(parseQueue(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(parseQueue(JSON.stringify([{ code: 5 }, { code: "S1", source: "hacker", at: "x" }, q[0]]))).toEqual([q[0]]);
    expect(parseQueue(null)).toEqual([]);
  });
  it("a burst of keys is a scanner, slow typing is a person", () => {
    expect(sourceFor(9, 90)).toBe("usb_scanner");
    expect(sourceFor(9, 4000)).toBe("gate_app");
    expect(sourceFor(3, 10)).toBe("gate_app");
  });
});

describe("offline scans keep their time, within limits", () => {
  const now = new Date("2026-12-09T12:00:00.000Z");
  it("believes a saved time from the last day, but not the future or the distant past", () => {
    expect(pickScanTime("2026-12-09T09:00:00.000Z", now).toISOString()).toBe("2026-12-09T09:00:00.000Z");
    expect(pickScanTime("2026-12-09T12:00:30.000Z", now).toISOString()).toBe("2026-12-09T12:00:00.000Z"); // 30 s of clock drift is clamped to now
    expect(pickScanTime("2026-12-09T13:00:00.000Z", now)).toBe(now);
    expect(pickScanTime("2026-12-01T09:00:00.000Z", now)).toBe(now);
    expect(pickScanTime("garbage", now)).toBe(now);
    expect(pickScanTime(null, now)).toBe(now);
  });
  it("the scan row is stamped with the saved time, and the replay keeps its order for in/out", async () => {
    const { db, tables } = fakeDb({ students: [{ id: id(1), tenant_id: T, full_name: "Riya Sharma", class_label: "8", section: "A", status: "active" }] }, { campus_credentials: [["tenant_id", "kind", "serial"]] });
    let clock = now;
    const svc = createCredentialsService(db, { now: () => clock });
    const card = await svc.issue(guard, { subject_type: "student", subject_id: id(1) });
    const a = await svc.scan(guard, { code: card.code, source: "gate_app", client_time: "2026-12-09T07:45:00.000Z" });
    const b = await svc.scan(guard, { code: card.code, source: "gate_app", client_time: "2026-12-09T11:30:00.000Z" });
    expect([a.verdict, a.direction, b.direction]).toEqual(["valid", "in", "out"]);
    expect(tables.credential_scans!.map((r) => r.scanned_at)).toEqual(["2026-12-09T07:45:00.000Z", "2026-12-09T11:30:00.000Z"]);
    clock = new Date(now.getTime() + 1000);
    const c = await svc.scan(guard, { code: card.code, source: "gate_app", client_time: "2099-01-01T00:00:00.000Z" }); // a clock in the future is ignored
    expect(c.verdict).toBe("valid");
    expect(tables.credential_scans!.at(-1)!.scanned_at).toBe(clock.toISOString());
  });
});
