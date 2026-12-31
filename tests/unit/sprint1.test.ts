import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { PERMISSIONS, ROLES, RBAC_MATRIX, assertPermission, can, pickMembership, PermissionError, INVITABLE_ROLES } from "@/lib/auth/rbac";
import { CORE_PLUGINS, PluginDisabledError, createPluginRegistry } from "@/lib/plugins/registry";
import { csvCell, CsvError, parseCsv, toCsv, toRecords, MAX_CSV_ROWS } from "@/lib/modules/bulk-import/csv";
import { normalizeIndianMobile } from "@/lib/modules/common";
import { studentCreate, studentPatch } from "@/lib/modules/sis/schemas";
import { invitationCreate } from "@/lib/modules/staff/schemas";
import { ACADEMIC_KINDS, KIND_BY_SEGMENT } from "@/lib/modules/academics/schemas";
import { defaultSessionWindow } from "@/lib/modules/academics/service";
import { hashInviteToken, newInviteToken, createStaffService } from "@/lib/modules/staff/service";
import { ApiError, errorResponse, isSameOriginWrite } from "@/lib/api/errors";
import { RpcError, type Rpc } from "@/lib/db/rpc";

describe("RBAC matrix", () => {
  it("covers every role and only known permissions", () => {
    expect(Object.keys(RBAC_MATRIX).sort()).toEqual([...ROLES].sort());
    for (const perms of Object.values(RBAC_MATRIX)) for (const p of perms) expect(PERMISSIONS).toContain(p);
  });
  it("keeps existing roles compatible and adds accountant and student", () => {
    for (const r of ["super_admin", "trustee", "principal", "admin_staff", "teacher", "parent", "accountant", "student"]) expect(ROLES).toContain(r);
  });
  it("gives each role exactly the access it should", () => {
    expect(can("principal", "academics:manage")).toBe(true);
    expect(can("admin_staff", "bulk_import:run")).toBe(true);
    expect(can("teacher", "sis:read")).toBe(true);
    expect(can("teacher", "sis:write")).toBe(false);
    expect(can("teacher", "academics:manage")).toBe(false);
    expect(can("accountant", "staff:manage")).toBe(false);
    expect(can("trustee", "sis:write")).toBe(false);
    expect(can("parent", "sis:read_own_children")).toBe(true);
    expect(can("parent", "sis:read")).toBe(false);
    expect(can("student", "sis:read_self")).toBe(true);
    expect(can("student", "sis:read_own_children")).toBe(false);
  });
  it("denies unknown roles", () => {
    expect(can("hacker", "sis:read")).toBe(false);
    expect(() => assertPermission({ role: "parent" }, "invites:manage")).toThrow(PermissionError);
    expect(() => assertPermission({ role: "principal" }, "invites:manage")).not.toThrow();
  });
  it("never lets an invitation hand out a platform role", () => {
    expect(INVITABLE_ROLES).not.toContain("super_admin");
    expect(INVITABLE_ROLES).not.toContain("trustee");
  });
  it("resolves the acting school only from real, active memberships", () => {
    const m = [{ tenantId: "a", role: "principal", status: "active" }, { tenantId: "b", role: "teacher", status: "active" }, { tenantId: "c", role: "parent", status: "suspended" }];
    expect(pickMembership(m, "b")?.tenantId).toBe("b");
    expect(pickMembership(m, "c")).toBeNull();
    expect(pickMembership(m, "zzz")).toBeNull();
    expect(pickMembership(m, null)).toBeNull(); // ambiguous
    expect(pickMembership([m[0]!], null)?.tenantId).toBe("a");
    expect(pickMembership([{ tenantId: "x", role: "root", status: "active" }], null)).toBeNull();
  });
});

describe("plugin registry", () => {
  const entitled = new Set<string>();
  const reg = createPluginRegistry({ requireEntitlement: async (t, k) => { if (!entitled.has(`${t}:${k}`)) throw new Error("plugin_not_entitled"); } });
  it("registers the core plugins with consistent manifests", () => {
    expect(CORE_PLUGINS.map((p) => p.key)).toEqual([
      "core.rbac", "core.academics", "core.sis", "core.bulk_import", "core.admissions_enroll", "core.attendance",
      "core.calendar", "core.announcements", "core.certificates", "core.timetable", "core.homework", "core.exams", "core.results", "core.promotion",
      "core.payments_refunds", "core.fees", "core.messaging", "core.mis_reports", "core.academic_intelligence", "core.accounting", "core.reconciliation", "core.budgets", "core.procurement", "core.financial_intelligence", "core.campus_ops", "core.hr", "core.campus_life", "core.chatbot", "core.ai_orchestrator", "core.billing", "core.ops_intelligence", "core.portals", "core.multicampus",
    ]);
    for (const p of CORE_PLUGINS) { expect(p.tier).toBe("core"); expect(reg.get(p.key)).toBeDefined(); }
    expect(reg.get("core.sis")!.emitsEvents).toContain("student.enrolled");
    expect(reg.get("core.academics")!.emitsEvents).toContain("academic_session.activated");
    expect(reg.get("core.rbac")!.emitsEvents).toEqual(expect.arrayContaining(["invite.created", "staff.created"]));
  });
  it("opens a core plugin with no entitlement row unless it is sold in a plan (then its add-on decides, through dependencies too)", async () => {
    // a core plugin is free when neither it nor anything it depends on (all the way down) is sold in a plan
    const byKey = new Map(CORE_PLUGINS.map((p) => [p.key, p]));
    const sold = (k: string): boolean => { const p = byKey.get(k)!; return Boolean(p.requires) || p.dependencies.some(sold); };
    const free = CORE_PLUGINS.filter((p) => !sold(p.key));
    expect(free.map((p) => p.key)).toEqual(expect.arrayContaining(["core.rbac", "core.billing"]));
    for (const p of free) await expect(reg.assertPluginEnabled("tenant-x", p.key)).resolves.toBeUndefined();
    await expect(reg.assertPluginEnabled("tenant-x", "core.rbac")).resolves.toBeUndefined();
    await expect(reg.assertPluginEnabled("tenant-x", "core.billing")).resolves.toBeUndefined();
    await expect(reg.assertPluginEnabled("tenant-x", "core.sis")).rejects.toBeInstanceOf(PluginDisabledError);
    entitled.add("tenant-x:school_erp");
    await expect(reg.assertPluginEnabled("tenant-x", "core.sis")).resolves.toBeUndefined();
    await expect(reg.assertPluginEnabled("tenant-x", "core.ai_orchestrator")).rejects.toBeInstanceOf(PluginDisabledError);
    entitled.add("tenant-x:ai_suite");
    await expect(reg.assertPluginEnabled("tenant-x", "core.ai_orchestrator")).resolves.toBeUndefined();
  });
  it("checks add-ons against entitlements and denies unknown plugins", async () => {
    await expect(reg.assertPluginEnabled("t1", "fee_recovery")).rejects.toBeInstanceOf(PluginDisabledError);
    entitled.add("t1:fee_recovery");
    await expect(reg.assertPluginEnabled("t1", "fee_recovery")).resolves.toBeUndefined();
    await expect(reg.assertPluginEnabled("t2", "fee_recovery")).rejects.toBeInstanceOf(PluginDisabledError);
    await expect(reg.assertPluginEnabled("t1", "nope")).rejects.toBeInstanceOf(PluginDisabledError);
  });
  it("rejects duplicate keys, unknown permissions and missing dependencies", () => {
    const base = { name: "x", tier: "core" as const, emitsEvents: [] };
    const make = (...m: Parameters<typeof createPluginRegistry>[0]["manifests"] & object) => createPluginRegistry({ requireEntitlement: async () => {}, manifests: m });
    expect(() => make({ ...base, key: "a", dependencies: [], permissions: [] }, { ...base, key: "a", dependencies: [], permissions: [] })).toThrow(/already registered/);
    expect(() => make({ ...base, key: "a", dependencies: [], permissions: ["made:up"] })).toThrow(/unknown permission/);
    expect(() => make({ ...base, key: "a", dependencies: ["b"], permissions: [] })).toThrow(/unknown plugin/);
  });
  it("checks dependencies before the plugin itself", async () => {
    const r = createPluginRegistry({
      requireEntitlement: async (_t, k) => { if (k === "addon.b") throw new Error("plugin_not_entitled"); },
      manifests: [{ key: "addon.b", name: "b", tier: "addon", dependencies: [], permissions: [], emitsEvents: [] }, { key: "core.c", name: "c", tier: "core", dependencies: ["addon.b"], permissions: [], emitsEvents: [] }],
    });
    await expect(r.assertPluginEnabled("t", "core.c")).rejects.toBeInstanceOf(PluginDisabledError);
  });
});

describe("CSV engine", () => {
  it("parses quotes, escaped quotes, embedded newlines, CRLF and BOM", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","he said ""hi"""\r\n"multi\nline",z\r\n')).toEqual([["a", "b"], ["x, y", 'he said "hi"'], ["multi\nline", "z"]]);
  });
  it("skips blank lines and keeps empty cells", () => {
    expect(parseCsv("a,b,c\n\n1,,3\n")).toEqual([["a", "b", "c"], ["1", "", "3"]]);
  });
  it("rejects unterminated quotes, oversize files and too many rows", () => {
    expect(() => parseCsv('a\n"oops')).toThrow(CsvError);
    expect(() => parseCsv("x".repeat(2_000_001))).toThrow(/too large/);
    expect(() => parseCsv("a\n" + "1\n".repeat(MAX_CSV_ROWS + 1))).toThrow(/too many rows/);
  });
  it("normalises headers and reports missing or duplicate columns", () => {
    const { records } = toRecords(parseCsv("Admission No, Full Name\nA1,Asha"), ["admission_no", "full_name"]);
    expect(records[0]).toEqual({ line: 2, data: { admission_no: "A1", full_name: "Asha" } });
    expect(() => toRecords(parseCsv("a,b\n1,2"), ["c"])).toThrow(/missing required column/);
    expect(() => toRecords(parseCsv("a,a\n1,2"), [])).toThrow(/duplicate column/);
    expect(() => toRecords([], [])).toThrow(/empty/);
  });
  it("neutralises spreadsheet formulas but leaves phone numbers and numbers alone", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("+919876543210")).toBe("+919876543210");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(null)).toBe("");
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe("a,b\r\n1,x\r\n");
  });
});

describe("validation", () => {
  it("normalises Indian mobile numbers", () => {
    for (const v of ["9876543210", "09876543210", "+91 98765-43210", "919876543210"]) expect(normalizeIndianMobile(v)).toBe("+919876543210");
    for (const v of ["12345", "5876543210", "+1 4155550100", ""]) expect(normalizeIndianMobile(v)).toBeNull();
  });
  const guardian = { full_name: "G", phone: "9876543210" };
  it("treats APAAR as voluntary, PEN as 11 digits, and refuses Aadhaar fields", () => {
    const ok = (student: object) => studentCreate.safeParse({ student: { admission_no: "A1", full_name: "S", ...student }, guardian }).success;
    expect(ok({})).toBe(true); // no APAAR, no PEN: admission still works
    expect(ok({ apaar_status: "refused" })).toBe(true);
    expect(ok({ apaar_status: "generated", apaar_id: "123456789012" })).toBe(true);
    expect(ok({ apaar_id: "123456789012" })).toBe(false);
    expect(ok({ apaar_status: "verified", apaar_id: "12345" })).toBe(false);
    expect(ok({ pen_number: "12345678901" })).toBe(true);
    expect(ok({ pen_number: "1234567890" })).toBe(false);
    expect(ok({ aadhaar: "123412341234" })).toBe(false);
    expect(ok({ aadhaar_number: "123412341234" })).toBe(false);
  });
  it("requires a guardian contact and never adds defaults to a patch", () => {
    expect(studentCreate.safeParse({ student: { admission_no: "A", full_name: "S" }, guardian: { full_name: "G" } }).success).toBe(false);
    expect(studentPatch.parse({ full_name: "New" })).toEqual({ full_name: "New" });
    expect(studentPatch.parse({})).toEqual({});
    expect(studentPatch.safeParse({ admission_no: "X" }).success).toBe(false);
  });
  it("validates invitations", () => {
    const base = { email: "A@B.in", role: "teacher" };
    expect(invitationCreate.parse(base).email).toBe("a@b.in");
    expect(invitationCreate.safeParse({ role: "teacher" }).success).toBe(false);
    expect(invitationCreate.safeParse({ ...base, role: "super_admin" }).success).toBe(false);
    expect(invitationCreate.safeParse({ ...base, target_entity_type: "student", target_entity_id: "00000000-0000-4000-8000-000000000001" }).success).toBe(false);
    expect(invitationCreate.safeParse({ ...base, target_entity_type: "staff" }).success).toBe(false);
    expect(invitationCreate.safeParse({ ...base, expires_in_days: 90 }).success).toBe(false);
  });
  it("validates academic inputs and maps URL segments", () => {
    expect(ACADEMIC_KINDS.session.create.safeParse({ name: "2026-27", starts_on: "2026-04-01", ends_on: "2026-03-31" }).success).toBe(false);
    expect(ACADEMIC_KINDS.class.create.safeParse({ name: "C", code: "bad code" }).success).toBe(false);
    expect(ACADEMIC_KINDS.teacher_assignment.create.safeParse({ academic_session_id: crypto.randomUUID(), staff_id: crypto.randomUUID(), section_id: crypto.randomUUID(), subject_id: crypto.randomUUID(), is_class_teacher: true }).success).toBe(false);
    expect(ACADEMIC_KINDS.section.patch.safeParse({ class_id: crypto.randomUUID() }).success).toBe(false); // immutable
    expect(Object.values(KIND_BY_SEGMENT).sort()).toEqual(Object.keys(ACADEMIC_KINDS).sort());
  });
  it("picks April-March academic years", () => {
    expect(defaultSessionWindow(new Date("2026-06-10"))).toEqual({ name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
    expect(defaultSessionWindow(new Date("2027-02-10")).name).toBe("2026-27");
  });
});

describe("invitation tokens and API errors", () => {
  it("issues unguessable single-use tokens and stores only their hash", async () => {
    const a = newInviteToken(), b = newInviteToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(40);
    expect(hashInviteToken(a)).toMatch(/^[0-9a-f]{64}$/);
    const calls: Record<string, unknown>[] = [];
    const db: Rpc = { async rpc(_fn, args) { calls.push(args ?? {}); return { data: { id: "i1", tenant_id: "t", role: "teacher", expires_at: "x" }, error: null }; } };
    const svc = createStaffService(db, { token: () => "dq_inv_fixed", now: () => new Date("2026-01-01T00:00:00Z") });
    const r = await svc.createInvitation({ tenantId: "t", userId: "u" }, { email: "a@b.in", role: "teacher", expires_in_days: 2 });
    expect(r.token).toBe("dq_inv_fixed");
    expect(calls[0]!.p_token_hash).toBe(hashInviteToken("dq_inv_fixed"));
    expect(JSON.stringify(calls[0])).not.toContain("dq_inv_fixed");
    expect(calls[0]!.p_expires_at).toBe("2026-01-03T00:00:00.000Z");
  });
  it("maps errors to safe responses without leaking internals", async () => {
    const body = async (e: unknown) => ({ status: errorResponse(e).status, json: await errorResponse(e).json() });
    expect(await body(new PermissionError("x"))).toEqual({ status: 403, json: { error: "forbidden" } });
    expect(await body(new PluginDisabledError("p", "r"))).toEqual({ status: 403, json: { error: "forbidden" } });
    expect(await body(new ApiError(401, "unauthenticated"))).toEqual({ status: 401, json: { error: "unauthenticated" } });
    expect((await body(new ZodError([]))).status).toBe(400);
    expect((await body(new CsvError("bad"))).status).toBe(400);
    expect((await body(new RpcError("f", "23505", "duplicate key value violates unique constraint secret_idx"))).status).toBe(409);
    expect((await body(new RpcError("f", "P0404", "x"))).status).toBe(404);
    expect((await body(new RpcError("f", "P0411", "x"))).status).toBe(410);
    const boom = await body(new RpcError("f", "XX000", "relation secret_table does not exist"));
    expect(boom).toEqual({ status: 500, json: { error: "server_error" } });
    expect(JSON.stringify(await body(new RpcError("f", "23505", "secret_idx")))).not.toContain("secret");
  });
  it("accepts only same-origin writes", () => {
    const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null });
    expect(isSameOriginWrite(h({ origin: "https://a.in", host: "a.in" }))).toBe(true);
    expect(isSameOriginWrite(h({ origin: "https://evil.com", host: "a.in" }))).toBe(false);
    expect(isSameOriginWrite(h({ "sec-fetch-site": "cross-site", host: "a.in" }))).toBe(false);
    expect(isSameOriginWrite(h({ origin: "not a url", host: "a.in" }))).toBe(false);
    expect(isSameOriginWrite(h({ host: "a.in" }))).toBe(true);
  });
});
