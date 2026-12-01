import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { PERMISSIONS, RBAC_MATRIX, ROLES, can } from "@/lib/auth/rbac";
import { CORE_PLUGINS, createPluginRegistry } from "@/lib/plugins/registry";
import { applicantInput, applicationCreate, applicationPatch, enrollInput, documentEntry } from "@/lib/modules/admissions-enroll/schemas";
import { chronicQuery, mappingInput, markInput, pulseQuery, reconcileInput, staffListQuery, staffMarkInput } from "@/lib/modules/attendance/schemas";
import { createAttendanceService, istDate } from "@/lib/modules/attendance/service";
import { createAdmissionsService } from "@/lib/modules/admissions-enroll/service";
import { ApiError, errorResponse } from "@/lib/api/errors";
import { RpcError, type Rpc } from "@/lib/db/rpc";

const id = () => crypto.randomUUID();

describe("RBAC for admissions and attendance", () => {
  it("declares every new permission and keeps the matrix well-formed", () => {
    for (const p of ["admissions:manage", "admissions:enroll", "attendance:mark", "attendance:read", "attendance:override", "attendance:read_own_children", "attendance:read_self", "staff_attendance:manage", "biometric:manage"]) {
      expect(PERMISSIONS).toContain(p);
    }
    for (const r of ROLES) for (const p of RBAC_MATRIX[r]) expect(PERMISSIONS).toContain(p);
  });
  it("gives each role exactly the attendance access it should", () => {
    for (const r of ["principal", "admin_staff", "super_admin"] as const) for (const p of ["admissions:manage", "admissions:enroll", "attendance:mark", "attendance:override", "staff_attendance:manage", "biometric:manage"] as const) expect(can(r, p), `${r} ${p}`).toBe(true);
    expect(can("teacher", "attendance:mark")).toBe(true);
    expect(can("teacher", "attendance:read")).toBe(true);
    for (const p of ["attendance:override", "admissions:manage", "admissions:enroll", "staff_attendance:manage", "biometric:manage"] as const) expect(can("teacher", p), p).toBe(false);
    expect(can("trustee", "attendance:read")).toBe(true);
    expect(can("trustee", "attendance:mark")).toBe(false);
    expect(can("accountant", "attendance:read")).toBe(false);
    expect(can("parent", "attendance:read_own_children")).toBe(true);
    expect(can("parent", "attendance:mark")).toBe(false);
    expect(can("parent", "attendance:read")).toBe(false);
    expect(can("student", "attendance:read_self")).toBe(true);
    expect(can("student", "attendance:read_own_children")).toBe(false);
  });
});

describe("plugin manifests", () => {
  it("registers core.admissions_enroll and core.attendance, always enabled, with consistent permissions and events", async () => {
    const keys = CORE_PLUGINS.map((p) => p.key);
    expect(keys).toContain("core.admissions_enroll");
    expect(keys).toContain("core.attendance");
    // the ERP is sold in plans: only the school_erp entitlement is consulted for these core modules
    const reg = createPluginRegistry({ requireEntitlement: async (_t, k) => { if (k !== "school_erp") throw new Error(`unexpected entitlement ${k}`); } });
    await expect(reg.assertPluginEnabled("t", "core.admissions_enroll")).resolves.toBeUndefined();
    await expect(reg.assertPluginEnabled("t", "core.attendance")).resolves.toBeUndefined();
    expect(reg.get("core.attendance")!.emitsEvents).toContain("attendance.absent_marked");
    expect(reg.get("core.admissions_enroll")!.emitsEvents).toContain("student.enrolled");
    expect(reg.get("core.attendance")!.dependencies).toEqual(expect.arrayContaining(["core.sis", "core.academics"]));
  });
});

describe("admission schemas", () => {
  const base = { academic_session_id: id(), target_class_id: id(), applicant: { full_name: "A", dob: "2020-01-01", gender: "female" }, guardian: { full_name: "G", phone: "98765 43210", relationship: "mother" } };
  it("normalises the guardian phone and applies safe defaults", () => {
    const a = applicationCreate.parse(base);
    expect(a.guardian.phone).toBe("+919876543210");
    expect(a).toMatchObject({ status: "submitted", application_fee_status: "waived", application_fee_amount_paise: 0, documents: [] });
  });
  it("never accepts Aadhaar or unknown fields", () => {
    for (const k of ["aadhaar", "aadhaar_number", "uid", "anything_else"]) {
      expect(applicantInput.safeParse({ ...base.applicant, [k]: "123412341234" }).success, k).toBe(false);
    }
    expect(applicationCreate.safeParse({ ...base, status: "enrolled" }).success).toBe(false);
  });
  it("validates PEN, fee amounts and document keys", () => {
    expect(applicantInput.safeParse({ ...base.applicant, pen_number: "123" }).success).toBe(false);
    expect(applicationCreate.safeParse({ ...base, application_fee_amount_paise: -1 }).success).toBe(false);
    expect(documentEntry.safeParse({ doc_type: "tc", storage_key: "tenants/a/tc.pdf" }).success).toBe(true);
    for (const k of ["../etc/passwd", "/abs/path", "https://evil.example/x"]) expect(documentEntry.safeParse({ doc_type: "tc", storage_key: k }).success, k).toBe(false);
  });
  it("only lets screening statuses be patched (enrolment is a separate action)", () => {
    expect(applicationPatch.safeParse({ status: "shortlisted" }).success).toBe(true);
    expect(applicationPatch.safeParse({ status: "enrolled" }).success).toBe(false);
    expect(applicationPatch.safeParse({ enrolled_student_id: id() }).success).toBe(false);
    expect(enrollInput.safeParse({ section_id: id(), admission_no: "ADM/2026-1" }).success).toBe(true);
    expect(enrollInput.safeParse({ section_id: id(), admission_no: "bad no!" }).success).toBe(false);
  });
});

describe("attendance schemas", () => {
  const rec = { student_id: id(), status: "present" };
  const base = { academic_session_id: id(), section_id: id(), attendance_date: "2026-12-01", records: [rec] };
  it("daily has no period, period-wise needs one", () => {
    expect(markInput.safeParse(base).success).toBe(true);
    expect(markInput.safeParse({ ...base, mode: "daily", period_no: 2 }).success).toBe(false);
    expect(markInput.safeParse({ ...base, mode: "period" }).success).toBe(false);
    expect(markInput.safeParse({ ...base, mode: "period", period_no: 3 }).success).toBe(true);
    expect(markInput.safeParse({ ...base, mode: "period", period_no: 13 }).success).toBe(false);
  });
  it("validates statuses, times, batch size and unknown keys", () => {
    expect(markInput.safeParse({ ...base, records: [{ ...rec, status: "sleeping" }] }).success).toBe(false);
    expect(markInput.safeParse({ ...base, records: [{ ...rec, arrival_time: "08:45" }] }).success).toBe(true);
    expect(markInput.safeParse({ ...base, records: [{ ...rec, arrival_time: "25:00" }] }).success).toBe(false);
    expect(markInput.safeParse({ ...base, records: [] }).success).toBe(false);
    expect(markInput.safeParse({ ...base, records: Array.from({ length: 501 }, () => rec) }).success).toBe(false);
    expect(markInput.safeParse({ ...base, tenant_id: id() }).success).toBe(false); // the tenant never comes from the body
    expect(markInput.safeParse({ ...base, override_reason: "x" }).success).toBe(false);
  });
  it("applies the CBSE and pulse defaults", () => {
    expect(chronicQuery.parse({})).toMatchObject({ threshold_pct: 75, consecutive_days: 3, min_days: 5 });
    expect(pulseQuery.parse({}).low_pct).toBe(85);
    expect(reconcileInput.parse({}).cutoff).toBe("09:15");
    expect(reconcileInput.safeParse({ cutoff: "9am" }).success).toBe(false);
  });
  it("validates staff attendance and biometric mappings", () => {
    expect(staffMarkInput.safeParse({ attendance_date: "2026-12-01", records: [{ staff_id: id(), status: "on_leave" }] }).success).toBe(true);
    expect(staffMarkInput.safeParse({ attendance_date: "2026-12-01", records: [{ staff_id: id(), status: "excused" }] }).success).toBe(false);
    expect(staffListQuery.safeParse({ date: "2026-12-01", month: "2026-12" }).success).toBe(false);
    expect(mappingInput.safeParse({ device_sn: "ESSL12345", device_user_id: "101", entity_type: "staff", entity_id: id() }).success).toBe(true);
    expect(mappingInput.safeParse({ device_sn: "x", device_user_id: "101", entity_type: "staff", entity_id: id() }).success).toBe(false);
    expect(mappingInput.safeParse({ device_sn: "ESSL12345", device_user_id: "10 1", entity_type: "parent", entity_id: id() }).success).toBe(false);
  });
});

describe("service behaviour (no database)", () => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const fake: Rpc = { async rpc(fn, args = {}) { calls.push({ fn, args }); return { data: fn === "attendance_can_access_section" ? false : { ok: true }, error: null }; } };
  const NOW = new Date("2026-12-01T20:30:00Z"); // 02:00 IST on 2 December
  const ctx = { tenantId: id(), userId: id(), role: "teacher" as const };

  it("computes the school day in IST", () => {
    expect(istDate(new Date("2026-12-01T05:00:00Z"))).toBe("2026-12-01");
    expect(istDate(NOW)).toBe("2026-12-02");
    expect(istDate(new Date("2026-12-01T18:29:59Z"))).toBe("2026-12-01");
    expect(istDate(new Date("2026-12-01T18:30:00Z"))).toBe("2026-12-02");
  });
  it("sends the caller's role and tenant from the session, never from the body", async () => {
    calls.length = 0;
    const att = createAttendanceService(fake, { now: () => NOW });
    const input = { academic_session_id: id(), section_id: id(), attendance_date: "2026-12-02", records: [{ student_id: id(), status: "absent" }] };
    await att.mark(ctx, input);
    expect(calls[0]).toMatchObject({ fn: "attendance_mark_batch", args: { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_actor_role: "teacher" } });
  });
  it("refuses to mark a future day", async () => {
    const att = createAttendanceService(fake, { now: () => NOW });
    await expect(att.mark(ctx, { academic_session_id: id(), section_id: id(), attendance_date: "2026-12-03", records: [{ student_id: id(), status: "present" }] })).rejects.toMatchObject({ status: 422, code: "future_date" });
    await expect(att.staffMark(ctx, { attendance_date: "2026-12-03", records: [{ staff_id: id(), status: "present" }] })).rejects.toBeInstanceOf(ApiError);
  });
  it("checks section access before returning a roster", async () => {
    const att = createAttendanceService(fake, { now: () => NOW });
    await expect(att.sectionDaily(ctx, id(), {})).rejects.toMatchObject({ status: 403 });
    calls.length = 0;
    await att.pulse(ctx.tenantId, {});
    expect(calls[0]).toMatchObject({ fn: "attendance_pulse", args: { p_date: "2026-12-02", p_low_pct: 85 } });
  });
  it("passes the thresholds through to the chronic-absentee detector and defaults reconcile to today at 09:15", async () => {
    const att = createAttendanceService({ async rpc(fn, args = {}) { calls.push({ fn, args }); return { data: fn === "attendance_chronic_absentees" ? [] : { ok: true }, error: null }; } }, { now: () => NOW });
    calls.length = 0;
    await att.chronicAbsentees(ctx.tenantId, { academic_session_id: id() });
    expect(calls[0]).toMatchObject({ fn: "attendance_chronic_absentees", args: { p_threshold: 75, p_run: 3, p_min_days: 5, p_as_of: "2026-12-02" } });
    await att.reconcileBiometricPunches(ctx, {});
    expect(calls[1]).toMatchObject({ fn: "attendance_reconcile_biometric", args: { p_date: "2026-12-02", p_cutoff: "09:15" } });
  });
  it("rejects bad input before touching the database", async () => {
    calls.length = 0;
    const adm = createAdmissionsService(fake);
    await expect(adm.create({ tenantId: ctx.tenantId, userId: ctx.userId }, { nope: true })).rejects.toBeInstanceOf(ZodError);
    await expect(adm.enroll({ tenantId: ctx.tenantId, userId: ctx.userId }, id(), { section_id: "x" })).rejects.toBeInstanceOf(ZodError);
    expect(calls).toEqual([]);
  });
});

describe("error mapping for the new SQLSTATEs", () => {
  const body = async (code: string) => { const r = errorResponse(new RpcError("f", code, "internal detail secret_idx")); return { status: r.status, json: await r.json() }; };
  it("maps section-full, locked-session and not-enrolled without leaking details", async () => {
    expect(await body("P0413")).toEqual({ status: 409, json: { error: "section_full" } });
    expect(await body("P0414")).toEqual({ status: 409, json: { error: "session_locked" } });
    expect(await body("P0415")).toEqual({ status: 422, json: { error: "student_not_enrolled" } });
    expect(await body("42501")).toEqual({ status: 403, json: { error: "forbidden" } });
  });
});
