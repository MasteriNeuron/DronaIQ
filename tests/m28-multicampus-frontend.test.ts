import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  campusFilter,
  canAtCampus,
  canReadCampus,
  canWriteCampus,
} from "@/lib/modules/multicampus/access";
import {
  resolveCampusCode,
  type CampusAccess,
  type CampusRef,
} from "@/lib/modules/multicampus/contract";
import {
  describeCampusMode,
  isAggregateTrustReportSafe,
} from "@/app/admin/(console)/multicampus/_lib/helpers";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

const MC_UI_DIR = "app/admin/(console)/multicampus";

describe("M28 Multi-Campus & Trust Frontend — Security, CSP & Server Authority", () => {
  const uiFiles = walk(MC_UI_DIR)
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => /\.(ts|tsx)$/.test(f));

  it("enforces server-side requireAdmin() on layout and all 6 Multi-Campus pages", () => {
    const pages = uiFiles.filter((f) => f.endsWith("/page.tsx") || f.endsWith("/layout.tsx"));
    expect(pages.length).toBe(7);
    for (const p of pages) {
      const content = readFileSync(p, "utf8");
      expect(content, p).toContain("requireAdmin(");
      expect(content, p).not.toMatch(/^\s*["']use client["']/);
    }
  });

  it("derives tenantId and userId strictly from requireAdmin() in actions.ts (never client input)", () => {
    const actionsSrc = readFileSync(`${MC_UI_DIR}/actions.ts`, "utf8");
    expect(actionsSrc).toContain('requireAdmin("/admin/multicampus")');
    expect(actionsSrc).toContain("tenantId: ctx.tenantId");
    expect(actionsSrc).toContain("userId: ctx.userId");
    expect(actionsSrc).not.toMatch(/f\.get\(["']actor_id["']\)/);
    expect(actionsSrc).not.toMatch(/f\.get\(["']p_tenant["']\)/);
  });

  it("contains zero inline style attributes or <style> tags (strict CSP)", () => {
    for (const f of uiFiles) {
      const content = readFileSync(f, "utf8");
      expect(content, f).not.toMatch(/\bstyle=\{\{/);
      expect(content, f).not.toMatch(/<style[\s>]/i);
    }
  });

  it("never logs sensitive data or renders secrets/tokens", () => {
    for (const f of uiFiles) {
      const content = readFileSync(f, "utf8");
      expect(content, f).not.toMatch(/access_token|refresh_token|ciphertext|password/i);
      expect(content, f).not.toMatch(/console\.(log|debug|info|warn|error)\(/);
    }
  });
});

describe("M28 Multi-Campus & Trust — Synthetic Multi-School / Multi-Campus Isolation", () => {
  const SCHOOL_A_MAIN = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
  const SCHOOL_A_NORTH = "aaaaaaaa-aaaa-4aaa-8aaa-000000000002";
  const SCHOOL_B_MAIN = "bbbbbbbb-bbbb-4bbb-8bbb-000000000001";

  const schoolWidePrincipal: CampusAccess = {
    mode: "school_wide",
    campus_ids: [SCHOOL_A_MAIN, SCHOOL_A_NORTH],
    suspended_ids: [],
    designations: {},
  };

  const mainScopedManager: CampusAccess = {
    mode: "scoped",
    campus_ids: [SCHOOL_A_MAIN],
    suspended_ids: [],
    designations: { [SCHOOL_A_MAIN]: "receptionist" },
  };

  const suspendedCampusManager: CampusAccess = {
    mode: "scoped",
    campus_ids: [SCHOOL_A_NORTH],
    suspended_ids: [SCHOOL_A_NORTH],
    designations: {},
  };

  const unresolvedLegacyUser: CampusAccess = {
    mode: "unresolved",
    reason: "legacy_campus_label_not_mapped",
    campus_ids: [],
    suspended_ids: [],
    designations: {},
  };

  const unassignedStrictUser: CampusAccess = {
    mode: "none",
    reason: "strict_scope_unassigned",
    campus_ids: [],
    suspended_ids: [],
    designations: {},
  };

  it("enforces strict campus read/write isolation across two campuses and two schools", () => {
    expect(canReadCampus(schoolWidePrincipal, SCHOOL_A_MAIN)).toBe(true);
    expect(canReadCampus(schoolWidePrincipal, SCHOOL_A_NORTH)).toBe(true);
    expect(campusFilter(schoolWidePrincipal)).toBeNull();

    expect(canReadCampus(mainScopedManager, SCHOOL_A_MAIN)).toBe(true);
    expect(canReadCampus(mainScopedManager, SCHOOL_A_NORTH)).toBe(false);
    expect(canReadCampus(mainScopedManager, SCHOOL_B_MAIN)).toBe(false);
    expect(canReadCampus(mainScopedManager, null)).toBe(false);
    expect(campusFilter(mainScopedManager)).toEqual([SCHOOL_A_MAIN]);

    // Suspended campus is readable but never writable
    expect(canReadCampus(suspendedCampusManager, SCHOOL_A_NORTH)).toBe(true);
    expect(canWriteCampus(suspendedCampusManager, SCHOOL_A_NORTH)).toBe(false);
  });

  it("fails closed for unresolved legacy labels and unassigned strict-scope users", () => {
    for (const acc of [unresolvedLegacyUser, unassignedStrictUser]) {
      expect(canReadCampus(acc, SCHOOL_A_MAIN)).toBe(false);
      expect(canWriteCampus(acc, SCHOOL_A_MAIN)).toBe(false);
      expect(campusFilter(acc)).toEqual([]);
      expect(describeCampusMode(acc).isException).toBe(true);
    }
  });

  it("resolves legacy campus codes without guessing unknown labels", () => {
    const campuses: CampusRef[] = [
      { id: SCHOOL_A_MAIN, code: "main", status: "active", is_primary: true },
      { id: SCHOOL_A_NORTH, code: "north", status: "active", is_primary: false },
    ];
    expect(resolveCampusCode("MAIN", campuses)).toBe(SCHOOL_A_MAIN);
    expect(resolveCampusCode("old-north", campuses, { "old-north": SCHOOL_A_NORTH })).toBe(SCHOOL_A_NORTH);
    expect(resolveCampusCode("", campuses)).toBe(SCHOOL_A_MAIN);
    expect(resolveCampusCode("unknown-wing", campuses)).toBeNull();
  });

  it("checks campus-scoped RBAC permission with canAtCampus", () => {
    expect(
      canAtCampus({ role: "admin_staff", designation: null }, mainScopedManager, "sis:read", SCHOOL_A_MAIN),
    ).toBe(true);
    expect(
      canAtCampus({ role: "admin_staff", designation: null }, mainScopedManager, "sis:read", SCHOOL_A_NORTH),
    ).toBe(false);
  });

  it("enforces aggregate-only privacy boundary on trust reports (no student PII, min_group_size >= 5)", () => {
    expect(
      isAggregateTrustReportSafe({
        schools: [{ tenant_id: "t1", suppressed: false, students: 120 }],
        suppressed_schools: 0,
        totals: { students: 120 },
        min_group_size: 5,
      }),
    ).toBe(true);

    expect(
      isAggregateTrustReportSafe({
        schools: [{ tenant_id: "t1", suppressed: false, students: 3 }],
        min_group_size: 2,
      }),
    ).toBe(false);

    expect(
      isAggregateTrustReportSafe({
        schools: [{ tenant_id: "t1", student_name: "Aarav Sharma" }],
        min_group_size: 5,
      }),
    ).toBe(false);
  });
});
