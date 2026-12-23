import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Rpc } from "@/lib/db/rpc";

vi.mock("server-only", () => ({}));
const rpcMock = vi.fn();
const aalMock = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: rpcMock }) }));
vi.mock("@/lib/auth/session", () => ({ getAssuranceLevel: () => aalMock(), getAuthenticatedUser: vi.fn() }));

import { createIamService } from "@/lib/modules/iam/service";
import { enforceMfa, widenedAccess } from "@/lib/modules/iam/gate";
import * as s from "@/lib/modules/iam/schemas";
import type { TenantContext } from "@/lib/auth/rbac";

const U1 = "11111111-1111-4111-8111-111111111111", U2 = "22222222-2222-4222-8222-222222222222", T = "33333333-3333-4333-8333-333333333333";
const actor = { tenantId: T, userId: U1 };
const calls: { fn: string; args: Record<string, unknown> }[] = [];
const svc = () => createIamService({ async rpc(fn, args) { calls.push({ fn, args: args ?? {} }); return { data: { ok: true }, error: null }; } } as Rpc);
const ctx: TenantContext = { userId: U1, tenantId: T, role: "teacher", designation: null };

beforeEach(() => { calls.length = 0; rpcMock.mockReset(); aalMock.mockReset(); });

describe("M27 service: shapes in, database functions out", () => {
  it("passes the actor and tenant from the session, never from the body", async () => {
    await svc().setStatus(actor, U2, { action: "suspend", reason: "left the school" });
    expect(calls[0]).toEqual({ fn: "iam_member_status_v1", args: { p_tenant_id: T, p_actor_id: U1, p_membership_id: U2, p_action: "suspend", p_reason: "left the school" } });
    await expect(svc().setStatus(actor, U2, { action: "suspend", reason: "left the school", actor_id: U2 })).rejects.toThrow();
    await expect(svc().setStatus(actor, U2, { action: "delete", reason: "left the school" })).rejects.toThrow();
    await expect(svc().setStatus(actor, U2, { action: "suspend", reason: "x" })).rejects.toThrow();
  });
  it("only the assignable roles pass; super_admin, trustee and unknown roles never reach the database", async () => {
    for (const role of ["super_admin", "trustee", "root", ""]) await expect(svc().setRole(actor, U2, { role, reason: "promotion" })).rejects.toThrow();
    await svc().setRole(actor, U2, { role: "accountant", reason: "moved to accounts", expected_role: "teacher" });
    expect(calls[0]!.args).toMatchObject({ p_role: "accountant", p_expected_role: "teacher", p_designation: null });
    await expect(svc().addExtraRole(actor, U2, { role: "principal", reason: "escalation" })).rejects.toThrow();
  });
  it("permission names must exist in the catalogue, for grants and requests", async () => {
    await expect(svc().createGrant(actor, { membership_id: U2, permission: "made:up", days: 3, reason: "cover duty" })).rejects.toMatchObject({ status: 422 });
    await expect(svc().createRequest(actor, { kind: "permission", permission: "made:up", days: 3, reason: "need it" })).rejects.toMatchObject({ status: 422 });
    await svc().createGrant(actor, { membership_id: U2, permission: "sis:write", days: 3, reason: "cover duty" });
    expect(calls[0]!.fn).toBe("iam_grant_create_v1");
    await expect(svc().createGrant(actor, { membership_id: U2, permission: "sis:write", days: 120, reason: "cover duty" })).rejects.toThrow();
  });
  it("requests carry only their own fields into the payload", async () => {
    await svc().createRequest(actor, { kind: "campus_scope", campus_id: U2, reason: "covering a campus" });
    expect(calls[0]!.args).toMatchObject({ p_kind: "campus_scope", p_payload: { campus_id: U2 }, p_reason: "covering a campus" });
    await expect(svc().createRequest(actor, { kind: "campus_scope", campus_id: U2, reason: "covering a campus", role: "principal" })).rejects.toThrow();
  });
  it("query strings are validated; unknown keys and bad values are refused", async () => {
    await expect(svc().members(actor, { role: "teacher", limit: "500" })).rejects.toThrow();
    await expect(svc().members(actor, { sql: "1=1" })).rejects.toThrow();
    await svc().members(actor, { role: "teacher", limit: "25", inactive_days: "60" });
    expect(calls[0]!.args.p).toEqual({ role: "teacher", limit: 25, inactive_days: 60 });
    expect(s.eventsQuery.safeParse({ from: "yesterday" }).success).toBe(false);
  });
  it("security events accept only the four known actions and drop nothing silently into a free-form field", () => {
    expect(s.securityEvent.safeParse({ action: "security.password_changed" }).success).toBe(false);
    expect(s.securityEvent.safeParse({ action: "security.mfa_required", meta: { route: "/x" } }).success).toBe(true);
  });
});

describe("M27 gate: extra roles, grants and MFA at request time", () => {
  const ctxRow = (o: Record<string, unknown>) => rpcMock.mockResolvedValue({ data: { role: "teacher", status: "active", extra_roles: [], grants: [], mfa_required: false, ...o }, error: null });
  it("an extra role widens access to what that role has; a grant to the one permission; neither to anything else", async () => {
    ctxRow({ extra_roles: ["parent"] });
    expect(await widenedAccess(ctx, ["portal:read"])).toBe(true);
    expect(await widenedAccess(ctx, ["finance:journal_post"])).toBe(false);
    ctxRow({ grants: ["mis:read"] });
    expect(await widenedAccess(ctx, ["mis:read"])).toBe(true);
    expect(await widenedAccess(ctx, ["staff:manage", "console:roles.manage"])).toBe(false);
    ctxRow({});
    expect(await widenedAccess(ctx, ["mis:read"])).toBe(false);
  });
  it("a database without the identity functions has neither feature; any other failure refuses the request", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    expect(await widenedAccess(ctx, ["mis:read"])).toBe(false);
    rpcMock.mockResolvedValue({ data: null, error: { code: "08006", message: "down" } });
    await expect(widenedAccess(ctx, ["mis:read"])).rejects.toMatchObject({ status: 500 });
  });
  it("MFA: required and not verified is refused; verified or not required passes; the answer is remembered briefly", async () => {
    const c = { ...ctx, userId: "44444444-4444-4444-8444-444444444441" };
    ctxRow({ mfa_required: true });
    aalMock.mockResolvedValue({ current: "aal1", next: "aal2" });
    await expect(enforceMfa(c)).rejects.toMatchObject({ status: 403, message: expect.stringContaining("mfa_required") });
    aalMock.mockResolvedValue({ current: "aal2", next: "aal2" });
    await expect(enforceMfa(c)).resolves.toBeUndefined();
    expect(rpcMock).toHaveBeenCalledTimes(1);
    const free = { ...ctx, userId: "44444444-4444-4444-8444-444444444442" };
    ctxRow({ mfa_required: false });
    aalMock.mockResolvedValue(null);
    await expect(enforceMfa(free)).resolves.toBeUndefined();
    const unknown = { ...ctx, userId: "44444444-4444-4444-8444-444444444443" };
    ctxRow({ mfa_required: true });
    aalMock.mockResolvedValue(null);
    await expect(enforceMfa(unknown)).rejects.toMatchObject({ status: 403 });
  });
});
