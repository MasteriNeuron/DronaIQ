import { describe, expect, it } from "vitest";
import { schoolNext, postLoginDestination } from "@/lib/auth/routing";
import { resolveAuthorizedWorkspaces } from "@/components/portal-nav/types";
import { scrubPii, rehydratePii } from "@/lib/modules/chatbot/pii-scrubber";
import { executeScopedTools, selectToolsForQuestion, allowedToolsForRole } from "@/lib/modules/chatbot/tool-router";
import { allowedAudiencesForRole } from "@/lib/modules/chatbot/rag-engine";
import { can, ROLES, type Permission } from "@/lib/auth/rbac";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";

describe("post-login routing allows the role portals", () => {
  it("accepts /portal paths and nothing sneaky", () => {
    for (const ok of ["/portal", "/portal/parent", "/portal/teacher?x=1", "/dashboard/fees"]) expect(schoolNext(ok), ok).toBe(ok);
    for (const bad of ["/portalx", "/portal/../login", "//evil.example", "https://evil.example/portal", "/portal/%2e%2e/login", "/login"]) expect(schoolNext(bad), bad).toBeNull();
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true }, "/portal/student")).toBe("/portal/student");
    expect(postLoginDestination({ isPlatformAdmin: true, hasSchool: true }, "/portal/student")).toBe("/hq");
  });
});

describe("workspace switcher only lists what the role may open", () => {
  it("is bounded by role, and an explicit list can only narrow it", () => {
    expect(resolveAuthorizedWorkspaces({ role: "parent" }).map((w) => w.key)).toEqual(["parent"]);
    expect(resolveAuthorizedWorkspaces({ role: "principal" }).map((w) => w.key)).toEqual(["principal"]);
    expect(resolveAuthorizedWorkspaces({ role: "teacher", authorizedWorkspaces: ["principal", "teacher", "parent"] }).map((w) => w.key)).toEqual(["teacher"]);
    expect(resolveAuthorizedWorkspaces({ role: "student", authorizedWorkspaces: ["parent"] })).toEqual([]);
    expect(resolveAuthorizedWorkspaces({ role: null, authorizedWorkspaces: ["principal"] })).toEqual([]);
    expect(resolveAuthorizedWorkspaces({ role: "accountant" })).toEqual([]);
  });
});

describe("PII scrubbing before any external model", () => {
  it("removes first names, Aadhaar, PAN, phones and emails, and restores them afterwards", () => {
    const text = "How is Aarav doing? Call 9876543210 or 98765 43210? Aadhaar 1234 5678 9012, PAN ABCDE1234F, mail rohan.sharma@example.com. Guardian Rohan Sharma.";
    const { scrubbedText, tokenMap } = scrubPii(text, { studentNames: ["Aarav Kumar"], guardianNames: ["Rohan Sharma"] });
    for (const leak of ["Aarav", "9876543210", "1234 5678 9012", "ABCDE1234F", "rohan.sharma@example.com", "Rohan", "Sharma"]) expect(scrubbedText, leak).not.toContain(leak);
    expect(rehydratePii(scrubbedText, tokenMap)).toContain("Aarav");
    expect(scrubPii("ask about the uniform").scrubbedText).toBe("ask about the uniform");
  });
  it("does not swallow ordinary numbers or words", () => {
    const { scrubbedText } = scrubPii("Fees are 12000 rupees due on time", { studentNames: ["Al"] });
    expect(scrubbedText).toBe("Fees are 12000 rupees due on time");
  });
});

describe("the school assistant never widens what a role may read", () => {
  it("staff-only material is for staff only, and the public gets public tools only", () => {
    expect(allowedAudiencesForRole("public")).toEqual(["public"]);
    expect(allowedAudiencesForRole("parent")).toEqual(["public", "students_parents"]);
    expect(allowedAudiencesForRole("student")).not.toContain("staff_only");
    expect(allowedAudiencesForRole("teacher")).toContain("staff_only");
    expect(allowedToolsForRole("public")).toEqual(["get_upcoming_holidays", "get_recent_notices"]);
    expect(selectToolsForQuestion("homework and timetable and exam dates please", "public")).toEqual([]);
    expect(selectToolsForQuestion("homework due", "teacher")).toEqual([]);
    expect(selectToolsForQuestion("homework due", "parent")).toEqual(["get_student_homework"]);
  });

  it("only quotes published circulars", async () => {
    const calls: Array<[string, unknown[]]> = [];
    const chain = (): unknown => new Proxy({}, {
      get: (_t, prop: string) => {
        if (prop === "then") return (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
        return (...args: unknown[]) => { calls.push([prop, args]); return chain(); };
      },
    });
    const db = { from: () => chain() } as never;
    await executeScopedTools({ db, tenantId: "t1", role: "public", tools: ["get_recent_notices"] });
    expect(calls).toContainEqual(["eq", ["status", "published"]]);
    expect(calls).toContainEqual(["eq", ["tenant_id", "t1"]]);
  });
});

describe("the unified permissions keep each module's old role boundaries", () => {
  const who = (p: Permission) => ROLES.filter((r) => can(r, p)).sort();
  const sorted = (xs: readonly string[]) => [...xs].sort();
  it("campus operations", () => {
    expect(who("campus_ops:read")).toEqual(sorted(["super_admin", "principal", "admin_staff", "accountant", "teacher"]));
    expect(who("campus_ops:write")).toEqual(sorted(["super_admin", "principal", "admin_staff", "accountant"]));
    expect(who("campus_ops:gate")).toEqual(sorted(["super_admin", "principal", "admin_staff"]));
    expect(who("campus_ops:approve")).toEqual(sorted(["super_admin", "principal"]));
    expect(who("campus_ops:self_service")).toEqual(sorted(ROLES));
  });
  it("HR and payroll", () => {
    expect(who("hr:office")).toEqual(sorted(["super_admin", "principal", "admin_staff"]));
    expect(who("hr:approve")).toEqual(sorted(["super_admin", "principal"]));
    expect(who("payroll:manage")).toEqual(sorted(["super_admin", "principal", "accountant"]));
    expect(who("hr:staff")).toEqual(sorted(["super_admin", "principal", "admin_staff", "accountant", "teacher"]));
  });
  it("campus life and the assistant", () => {
    expect(who("campus_life:read")).toEqual(sorted(["super_admin", "principal", "admin_staff", "accountant", "teacher", "parent", "student"]));
    expect(who("campus_life:record")).toEqual(sorted(["super_admin", "principal", "admin_staff", "accountant", "teacher"]));
    expect(who("campus_life:manage")).toEqual(sorted(["super_admin", "principal", "admin_staff"]));
    expect(who("campus_life:approve")).toEqual(sorted(["super_admin", "principal"]));
    expect(who("chatbot:ask")).toEqual(sorted(ROLES));
    expect(who("chatbot:admin")).toEqual(sorted(["super_admin", "principal", "admin_staff"]));
  });
});

describe("audit IP hashing", () => {
  it("does not let a client choose its own address", () => {
    const h = (xff: string) => extractAndHashClientIp(new Request("http://x/", { headers: { "x-forwarded-for": xff } }));
    expect(h("1.2.3.4")).toBe(h("9.9.9.9"));
    expect(h("1.2.3.4")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("landing by role (families never reach the staff console)", () => {
  it("parents go to the parent portal, students to the student portal, whatever next says", () => {
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true, roles: ["parent"] })).toBe("/portal/parent");
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true, roles: ["parent"] }, "/dashboard/fees")).toBe("/portal/parent");
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true, roles: ["parent"] }, "/portal/parent/fees")).toBe("/portal/parent/fees");
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true, roles: ["student"] }, "/portal/parent")).toBe("/portal/student");
  });
  it("staff (including the accountant) go to the console, a super_admin to the principal portal; a staff role wins over parent", () => {
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true, roles: ["super_admin"] })).toBe("/portal/principal");
    for (const r of ["principal", "trustee", "admin_staff", "accountant", "teacher"]) expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true, roles: [r] })).toBe("/dashboard");
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true, roles: ["parent", "teacher"] }, "/dashboard/fees")).toBe("/dashboard/fees");
  });
});
