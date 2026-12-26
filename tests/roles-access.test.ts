import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decideDesignation } from "@/lib/admin/roleAssign";
import { can as consoleCan, navFor } from "@/lib/admin/roles";
import { canAs } from "@/lib/auth/rbac";

/** The "Roles and access" screen: who may hand out roles, and what can be handed out. */
const me = "u-me";
const t = (role: string, status = "active", userId = "u-other") => ({ userId, role, status });

describe("who may open Roles and access", () => {
  it("the principal may; office staff, accountants, teachers and trustees may not", () => {
    expect(consoleCan("principal", "roles.manage")).toBe(true);
    for (const r of ["admin_staff", "accountant", "teacher", "trustee"] as const) expect(consoleCan(r, "roles.manage")).toBe(false);
    expect(navFor("principal").map((n) => n.label)).toContain("Roles and access");
    expect(navFor("admin_staff").map((n) => n.label)).not.toContain("Roles and access");
  });
  it("a vice principal may not hand out roles", () => {
    expect(canAs({ role: "principal", designation: "vice_principal" }, "console:roles.manage")).toBe(false);
    expect(navFor("principal", "vice_principal").map((n) => n.label)).not.toContain("Roles and access");
  });
});

describe("what can be handed out", () => {
  it("gives a teacher the class teacher role and clears it again", () => {
    expect(decideDesignation({ actorUserId: me, target: t("teacher"), designation: "class_teacher" })).toEqual({ ok: true, value: "class_teacher" });
    expect(decideDesignation({ actorUserId: me, target: t("teacher"), designation: "" })).toEqual({ ok: true, value: null });
  });
  it("refuses a role that belongs to another base (a teacher cannot become vice principal or librarian)", () => {
    for (const d of ["vice_principal", "librarian", "principal", "fee_manager"]) expect(decideDesignation({ actorUserId: me, target: t("teacher"), designation: d }).ok).toBe(false);
  });
  it("refuses platform and group roles and unknown names", () => {
    for (const d of ["head_commander", "platform_super_admin", "group_owner", "auditor", "no_such_role"]) expect(decideDesignation({ actorUserId: me, target: t("principal"), designation: d }).ok).toBe(false);
  });
  it("a principal cannot change their own role", () => {
    expect(decideDesignation({ actorUserId: me, target: t("principal", "active", me), designation: "vice_principal" })).toMatchObject({ ok: false });
  });
  it("accounts set up by DronaIQ (super admin, trustee) and inactive accounts are left alone", () => {
    expect(decideDesignation({ actorUserId: me, target: t("super_admin"), designation: "" }).ok).toBe(false);
    expect(decideDesignation({ actorUserId: me, target: t("trustee"), designation: "school_owner" }).ok).toBe(false);
    expect(decideDesignation({ actorUserId: me, target: t("teacher", "invited"), designation: "class_teacher" }).ok).toBe(false);
  });
});

describe("the server action stays inside the school", () => {
  const src = readFileSync("app/admin/(console)/roles/actions.ts", "utf8");
  it("reads and writes the membership only with the school from the session, needs roles.manage and writes the audit log", () => {
    expect(src).toContain('runAdminAction("roles.manage"');
    // every database statement in the actions names the school from the session (never one from the form)
    const statements = src.split("db.from(").slice(1).map((x) => x.slice(0, x.indexOf(";")));
    expect(statements.length).toBeGreaterThanOrEqual(10);
    for (const st of statements) expect(st).toContain("ctx.tenantId");
    expect(src).not.toMatch(/f\.get\("tenant/);
    expect(src).toContain("writeAuditLog(");
  });
});
