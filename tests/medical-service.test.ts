import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createMedicalService } from "@/lib/modules/medical/service";

const C = { tenantId: "a0000000-0000-4000-8000-000000000001", userId: "b0000000-0000-4000-8000-000000000001", role: "teacher" };
const uuid = "c0000000-0000-4000-8000-000000000009";
const rpcOf = (impl: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: { code?: string; message: string } }) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: Rpc = { async rpc(fn, args = {}) { calls.push({ fn, args }); const r = impl(fn, args); return { data: r.data ?? null, error: r.error ?? null }; } };
  return { db, calls };
};
/** The route wrapper turns a ZodError into a 422, so a shape error counts as 422 here. */
const fail = async (f: () => unknown) => { try { await f(); } catch (e) { if (e instanceof ApiError) return e; if ((e as Error).name === "ZodError") return { status: 422 } as ApiError; throw e; } throw new Error("expected an error"); };

describe("medical service", () => {
  it("maps database refusals to safe API errors and never leaks the reason for a 403 or 500", async () => {
    for (const [code, status] of [["42501", 403], ["P0404", 404], ["P0409", 409], ["P0414", 429], ["22023", 422], ["XX000", 500]] as const) {
      const { db } = rpcOf(() => ({ error: { code, message: "medical_access: counsellor designation missing for allergy ward 7" } }));
      const e = await fail(() => createMedicalService(db).student.profile(C, uuid));
      expect(e.status).toBe(status);
      if (status === 403 || status === 500) expect(JSON.stringify({ m: e.message, c: e.code })).not.toMatch(/counsellor|designation|allergy/);
    }
  });
  it("always sends the school and person from the session, and refuses a body that tries to set them", async () => {
    const { db, calls } = rpcOf(() => ({ data: {} }));
    const svc = createMedicalService(db);
    await svc.student.saveProfile(C, uuid, { blood_group: "O+", expected_version: 2 });
    expect(calls[0]!.args).toMatchObject({ p_tenant_id: C.tenantId, p_actor_id: C.userId, p_student_id: uuid, p_expected_version: 2, p: { blood_group: "O+" } });
    expect((await fail(() => svc.student.saveProfile(C, uuid, { blood_group: "O+", tenant_id: "evil" }))).status).toBe(422);
    expect((await fail(() => svc.student.saveProfile(C, uuid, { actor_id: "evil" }))).status).toBe(422);
    expect(calls).toHaveLength(1);
  });
  it("validates shapes before the database is called", async () => {
    const { db, calls } = rpcOf(() => ({ data: {} }));
    const svc = createMedicalService(db);
    for (const bad of [
      () => svc.student.emergencyAccess(C, uuid, { idempotency_key: "short", reason: "A real emergency reason" }),
      () => svc.student.emergencyAccess(C, uuid, { idempotency_key: "long-enough-key", reason: "short" }),
      () => svc.medications.administer(C, uuid, { outcome: "given" }),
      () => svc.welfare.refer(C, { student_id: uuid, route: "gossip", reason: "A long enough reason here" }),
      () => svc.student.recordConsent(C, uuid, { guardian_id: "nope", kind: "screening" }),
      () => svc.student.linkDocument(C, uuid, { doc_kind: "report", document_ref: "https://example.test/file.pdf" }),
      () => svc.incidents.report(C, { student_id: uuid, kind: "injury", description: "" }),
      () => svc.student.profile(C, "not-a-uuid"),
    ]) expect((await fail(bad)).status).toBe(422);
    expect(calls).toHaveLength(0);
  });
  it("passes idempotency keys through so a retry is the same record", async () => {
    const { db, calls } = rpcOf(() => ({ data: { id: uuid } }));
    const svc = createMedicalService(db);
    await svc.medications.administer(C, uuid, { idempotency_key: "retry-safe-key-1" });
    await svc.student.emergencyAccess(C, uuid, { idempotency_key: "retry-safe-key-2", reason: "Child collapsed, nurse unreachable" });
    expect(calls.map((c) => (c.args.p as Record<string, unknown>).idempotency_key)).toEqual(["retry-safe-key-1", "retry-safe-key-2"]);
  });
  it("hands the case, note and follow-up calls the right function names", async () => {
    const { db, calls } = rpcOf(() => ({ data: {} }));
    const svc = createMedicalService(db);
    await svc.welfare.addNote(C, uuid, { body: "Session notes here" }); await svc.welfare.escalate(C, uuid, { reason: "Disclosure of risk at home" }); await svc.welfare.close(C, uuid, { note: "Resolved with the family", expected_version: 4 });
    expect(calls.map((c) => c.fn)).toEqual(["welfare_note_add_v1", "welfare_escalate_v1", "welfare_case_close_v1"]);
    expect(calls[2]!.args).toMatchObject({ p_expected_version: 4 });
  });
});

describe("medical routes", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith("route.ts") ? [p] : []; });
  const files = walk(join(process.cwd(), "app", "api", "v1", "medical"));
  it("every route is a tenant route with the staff permission, and takes no tenant or person from the request", () => {
    expect(files.length).toBeGreaterThanOrEqual(45);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toMatch(/tenantRoute(<\{ id: string \}>)?\("campus_life:read", "core\.campus_life"/);
      expect(src, f).not.toMatch(/createAdminClient|tenantId:\s*[^c]|searchParams\.get\("(tenant|actor)/);
    }
  });
});
