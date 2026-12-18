import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { HQ_PERMISSIONS, HQ_ROLES, hqCan, type HqPermission } from "@/lib/authz/org";

/**
 * Audit finding H1: HQ roles must be controls, not labels. Every HQ page, server action and API route has to ask for a
 * named HQ permission; the plain "any platform admin" gate is allowed in exactly two places (the layout that only
 * checks that you are staff, and the read-only team page that shows your own role).
 */
const ROOT = process.cwd();
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = [...walk(join(ROOT, "app", "hq")), ...walk(join(ROOT, "app", "api", "v1", "hq"))]
  .filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => relative(ROOT, f).split("\\").join("/"));
const entryPoints = files.filter((f) => /(^|\/)(page\.tsx|route\.ts|actions\.ts)$/.test(f));
const PLAIN_GATE_ALLOWED = new Set(["app/hq/layout.tsx", "app/hq/team/page.tsx"]);
const src = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("HQ gates", () => {
  it("finds the HQ surface", () => { expect(entryPoints.length).toBeGreaterThan(15); });

  it("no HQ file uses the plain platform-admin gate except the two allowed ones", () => {
    const offenders = files.filter((f) => /\brequirePlatformAdmin(Api)?\s*\(/.test(src(f)) && !PLAIN_GATE_ALLOWED.has(f));
    expect(offenders).toEqual([]);
  });

  it("every page, action file and route asks for a named HQ permission", () => {
    const missing = entryPoints.filter((f) => !PLAIN_GATE_ALLOWED.has(f) && !/requireHqPermission(Api)?\(\s*"hq:[a-z_.]+"/.test(src(f)));
    expect(missing).toEqual([]);
  });

  it("every permission named in the code exists in the matrix", () => {
    const used = new Set<string>();
    for (const f of entryPoints) for (const m of src(f).matchAll(/"(hq:[a-z_.]+)"/g)) used.add(m[1]!);
    for (const p of used) expect(HQ_PERMISSIONS as readonly string[], p).toContain(p);
  });

  it("privileged operations are named with the permission that matches them", () => {
    const expectUse = (file: string, perm: string) => expect(src(file), `${file} ${perm}`).toContain(`"${perm}"`);
    expectUse("app/hq/actions.ts", "hq:schools.suspend");
    expectUse("app/hq/actions.ts", "hq:billing.manage");
    expectUse("app/hq/actions.ts", "hq:aira.manage");
    expectUse("app/api/v1/hq/billing/config/route.ts", "hq:billing.manage");
    expectUse("app/api/v1/hq/billing/plans/[planKey]/route.ts", "hq:billing.manage");
    expectUse("app/api/v1/hq/billing/trials/route.ts", "hq:billing.manage");
    // suspending is chosen from the submitted status, not left to the general "manage" permission
    expect(src("app/hq/actions.ts")).toMatch(/"suspended" \? "hq:schools\.suspend" : "hq:schools\.manage"/);
  });

  it("roles without a permission cannot reach the operations behind it", () => {
    const denied: Array<[HqPermission, string[]]> = [
      ["hq:schools.suspend", ["auditor", "support", "billing", "platform_admin", "technical"]],
      ["hq:billing.manage", ["auditor", "support", "platform_admin", "technical", "security"]],
      ["hq:aira.manage", ["auditor", "support", "billing", "technical", "security"]],
      ["hq:site.edit", ["auditor", "support", "billing", "technical", "security"]],
      ["hq:admins.manage", HQ_ROLES.filter((r) => r !== "owner")],
      ["hq:platform.configure", ["auditor", "support", "billing", "platform_admin", "security"]],
    ];
    for (const [perm, roles] of denied) for (const r of roles) expect(hqCan(r, perm), `${r} ${perm}`).toBe(false);
    expect(HQ_ROLES.filter((r) => hqCan(r, "hq:admins.manage"))).toEqual(["owner"]);
  });

  it("a row from before migration 061 (no role) keeps the platform-admin set and nothing more", () => {
    // A role that is present but unknown (typo, later version) gets nothing; only an absent role takes the legacy default.
    for (const bad of ["billng", "OWNER", "", " owner", "superuser", "unrecognised"]) for (const p of ["hq:schools.read", "hq:billing.read", "hq:site.edit", "hq:admins.manage"] as const) expect(hqCan(bad, p), `${JSON.stringify(bad)} ${p}`).toBe(false);
    expect(hqCan(null, "hq:billing.manage")).toBe(false);
    expect(hqCan(undefined, "hq:schools.manage")).toBe(true);
    expect(hqCan("garbage", "hq:admins.manage")).toBe(false);
  });
});

describe("hqRoleOf refuses a role value it does not know", () => {
  it("never turns an unknown role into owner or platform admin, even for a super admin row", () => {
    const src = readFileSync("lib/hq/server.ts", "utf8");
    expect(src).toMatch(/row\.role !== null && row\.role !== undefined\) return "unrecognised"/);
    expect(src.match(/!isHqRole\(role\) \|\| !hqCan\(role, permission\)/g)?.length).toBe(2);
  });
});
