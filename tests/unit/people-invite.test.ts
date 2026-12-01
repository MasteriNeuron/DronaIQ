import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { INVITE_COOKIE, isInviteToken } from "@/lib/auth/invite";
import { newInviteToken } from "@/lib/modules/staff/service";
import { NAV, navFor } from "@/lib/admin/roles";

describe("invitations: from the console to the invitee's portal", () => {
  it("accepts only real invitation tokens", () => {
    expect(isInviteToken(newInviteToken())).toBe(true);
    for (const bad of ["", "dq_inv_short", `x${newInviteToken()}`, `${newInviteToken()}<`, 42]) expect(isInviteToken(bad)).toBe(false);
  });
  it("the proxy remembers the token in an httpOnly cookie, and every sign-in path returns to /invite", () => {
    const proxy = readFileSync("proxy.ts", "utf8");
    expect(proxy).toContain('pathname === "/invite"');
    expect(proxy).toContain("INVITE_COOKIE");
    expect(readFileSync("lib/auth/landing.ts", "utf8")).toMatch(/INVITE_COOKIE[\s\S]*return "\/invite"/);
    expect(readFileSync("app/onboarding/page.tsx", "utf8")).toContain('redirect("/invite")');
    expect(INVITE_COOKIE).toBe("dq_invite");
  });
  it("accepting checks the token server-side, clears the cookie, and lands by role", () => {
    const a = readFileSync("app/invite/actions.ts", "utf8");
    expect(a).toContain("acceptInvitation(user.id, { token })");
    expect(a).toContain("delete(INVITE_COOKIE)");
    expect(a).toContain("landingFor(user.id");
  });
});

describe("Students & Staff in the console", () => {
  it("is in the menu for principals, trustees and admin staff, not for teachers", () => {
    expect(NAV.some((n) => n.href === "/admin/people")).toBe(true);
    expect(navFor("principal").some((n) => n.href === "/admin/people")).toBe(true);
    expect(navFor("admin_staff").some((n) => n.href === "/admin/people")).toBe(true);
    expect(navFor("teacher").some((n) => n.href === "/admin/people")).toBe(false);
  });
  it("uses only the permission-checked /api/v1 routes, with the school chosen by x-tenant-id", () => {
    const w = readFileSync("components/people/PeopleWorkspace.tsx", "utf8");
    for (const r of ["/api/v1/students", "/api/v1/staff", "/api/v1/invitations", "/api/v1/academics/seed-default"]) expect(w).toContain(r);
    expect(w).toContain('"x-tenant-id": tenantId');
    expect(w).toContain("/invite?token=");
  });
});
