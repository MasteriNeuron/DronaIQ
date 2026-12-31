import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  hasRequiredM34Duty,
  M34_PAGE_DUTIES,
  type M34AdminRoute,
} from "@/app/admin/(console)/student-support/_lib/duty-policy";
import type { DutyRole } from "@/app/admin/(console)/student-support/_lib/api";

const ROOT = process.cwd();
const SUP_DIR = path.join(ROOT, "app", "admin", "(console)", "student-support");
const SG_DIR = path.join(ROOT, "app", "admin", "(console)", "safeguarding");
const PORTAL_SUP = path.join(ROOT, "app", "portal", "student-support", "page.tsx");
const PORTAL_SG = path.join(ROOT, "app", "portal", "safeguarding", "report", "page.tsx");

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsx(full));
    else if (full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const M34_ADMIN_PAGES: { file: string; route: M34AdminRoute }[] = [
  { file: path.join(SUP_DIR, "page.tsx"), route: "/admin/student-support" },
  { file: path.join(SUP_DIR, "profiles", "page.tsx"), route: "/admin/student-support/profiles" },
  { file: path.join(SUP_DIR, "profiles", "[id]", "page.tsx"), route: "/admin/student-support/profiles" },
  { file: path.join(SUP_DIR, "plans", "page.tsx"), route: "/admin/student-support/plans" },
  { file: path.join(SUP_DIR, "accommodations", "page.tsx"), route: "/admin/student-support/accommodations" },
  { file: path.join(SUP_DIR, "referrals", "page.tsx"), route: "/admin/student-support/referrals" },
  { file: path.join(SUP_DIR, "reports", "page.tsx"), route: "/admin/student-support/reports" },
  { file: path.join(SUP_DIR, "governance", "page.tsx"), route: "/admin/student-support/governance" },
  { file: path.join(SG_DIR, "page.tsx"), route: "/admin/safeguarding" },
  { file: path.join(SG_DIR, "cases", "[id]", "page.tsx"), route: "/admin/safeguarding/cases" },
  { file: path.join(SG_DIR, "break-glass", "page.tsx"), route: "/admin/safeguarding/break-glass" },
  { file: path.join(SG_DIR, "reports", "page.tsx"), route: "/admin/safeguarding/reports" },
];

describe("M34 Security — Server-Side Auth & Duty Guards", () => {
  it("guards all 12 M34 admin pages server-side with requireAdmin and checkM34Duty", () => {
    for (const { file, route } of M34_ADMIN_PAGES) {
      const src = fs.readFileSync(file, "utf8");
      const rel = path.relative(ROOT, file);
      expect(src, `${rel} must be a Server Component`).not.toMatch(/["']use client["']/);
      expect(src, `${rel} must call requireAdmin("${route}")`).toContain(`requireAdmin("${route}")`);
      expect(src, `${rel} must call checkM34Duty`).toContain("checkM34Duty");
    }
  });

  it("guards both M34 admin layouts server-side with requireAdmin", () => {
    const supLayout = fs.readFileSync(path.join(SUP_DIR, "layout.tsx"), "utf8");
    const sgLayout = fs.readFileSync(path.join(SG_DIR, "layout.tsx"), "utf8");
    expect(supLayout).not.toMatch(/["']use client["']/);
    expect(supLayout).toContain('requireAdmin("/admin/student-support")');
    expect(sgLayout).not.toMatch(/["']use client["']/);
    expect(sgLayout).toContain('requireAdmin("/admin/safeguarding")');
  });

  it("keeps portal routes free of admin-only requireAdmin redirects", () => {
    const portalSup = fs.readFileSync(PORTAL_SUP, "utf8");
    const portalSg = fs.readFileSync(PORTAL_SG, "utf8");
    expect(portalSup).not.toContain("requireAdmin");
    expect(portalSg).not.toContain("requireAdmin");
  });

  it("fails closed in server-guard.ts and supports break-glass single-case verification", () => {
    const guardSrc = fs.readFileSync(path.join(SUP_DIR, "_lib", "server-guard.ts"), "utf8");
    expect(guardSrc).toContain('import "server-only"');
    expect(guardSrc).toContain("myDuties");
    expect(guardSrc).toContain("getCase");
    expect(guardSrc).toContain("allowed: false");
  });
});

describe("M34 Negative Permission Matrix — Zero Implicit Role Access", () => {
  const allRoutes = Object.keys(M34_PAGE_DUTIES) as M34AdminRoute[];
  const mk = (...roles: DutyRole[]) => roles.map((role) => ({ role }));

  it("denies principal, admin_staff, and teacher with no explicit M34 duties on every route", () => {
    for (const route of allRoutes) {
      expect(hasRequiredM34Duty([], M34_PAGE_DUTIES[route]), `${route} empty duties`).toBe(false);
      expect(hasRequiredM34Duty(null, M34_PAGE_DUTIES[route]), `${route} null duties`).toBe(false);
      expect(hasRequiredM34Duty(undefined, M34_PAGE_DUTIES[route]), `${route} undefined duties`).toBe(false);
    }
  });

  it("blocks support-only duties from every restricted safeguarding route", () => {
    const sgRoutes: M34AdminRoute[] = [
      "/admin/safeguarding",
      "/admin/safeguarding/cases",
      "/admin/safeguarding/break-glass",
      "/admin/safeguarding/reports",
    ];
    for (const role of ["support_coordinator", "special_educator", "counsellor", "support_auditor"] as DutyRole[]) {
      for (const route of sgRoutes) {
        expect(hasRequiredM34Duty(mk(role), M34_PAGE_DUTIES[route]), `${role} -> ${route}`).toBe(false);
      }
    }
  });

  it("blocks safeguarding-only duties from student support operational routes", () => {
    const supOpRoutes: M34AdminRoute[] = [
      "/admin/student-support",
      "/admin/student-support/profiles",
      "/admin/student-support/plans",
      "/admin/student-support/accommodations",
      "/admin/student-support/referrals",
      "/admin/student-support/reports",
    ];
    for (const role of ["safeguarding_lead", "safeguarding_officer", "safeguarding_auditor"] as DutyRole[]) {
      for (const route of supOpRoutes) {
        expect(hasRequiredM34Duty(mk(role), M34_PAGE_DUTIES[route]), `${role} -> ${route}`).toBe(false);
      }
    }
  });

  it("restricts safeguarding reports to safeguarding_lead and safeguarding_auditor (denying safeguarding_officer)", () => {
    expect(hasRequiredM34Duty(mk("safeguarding_officer"), M34_PAGE_DUTIES["/admin/safeguarding/reports"])).toBe(false);
    expect(hasRequiredM34Duty(mk("safeguarding_lead"), M34_PAGE_DUTIES["/admin/safeguarding/reports"])).toBe(true);
    expect(hasRequiredM34Duty(mk("safeguarding_auditor"), M34_PAGE_DUTIES["/admin/safeguarding/reports"])).toBe(true);
  });

  it("restricts support reports to support_coordinator and support_auditor (denying special_educator and counsellor)", () => {
    expect(hasRequiredM34Duty(mk("special_educator"), M34_PAGE_DUTIES["/admin/student-support/reports"])).toBe(false);
    expect(hasRequiredM34Duty(mk("counsellor"), M34_PAGE_DUTIES["/admin/student-support/reports"])).toBe(false);
    expect(hasRequiredM34Duty(mk("support_coordinator"), M34_PAGE_DUTIES["/admin/student-support/reports"])).toBe(true);
    expect(hasRequiredM34Duty(mk("support_auditor"), M34_PAGE_DUTIES["/admin/student-support/reports"])).toBe(true);
  });
});

describe("M34 CSP Compliance — Zero Inline Styles", () => {
  const allM34Tsx = [
    ...walkTsx(SUP_DIR),
    ...walkTsx(SG_DIR),
    PORTAL_SUP,
    PORTAL_SG,
  ];

  it("contains zero inline style attributes or <style> tags across all M34 TSX files", () => {
    expect(allM34Tsx.length).toBeGreaterThanOrEqual(25);
    for (const f of allM34Tsx) {
      const src = fs.readFileSync(f, "utf8");
      const rel = path.relative(ROOT, f);
      expect(src, `Inline style prop found in ${rel}`).not.toMatch(/\bstyle=\{\{/);
      expect(src, `Inline style tag found in ${rel}`).not.toMatch(/<style[\s>]/i);
    }
  });
});
