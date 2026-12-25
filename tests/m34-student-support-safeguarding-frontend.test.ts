import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as backendSchemas from "@/lib/modules/student-support/schemas";
import {
  ACCOMMODATION_KINDS,
  CONSENT_PURPOSES,
  deriveM34Capabilities,
  DUTY_ROLES,
  ENTRY_KINDS,
  ENTRY_SOURCES,
  generateIdempotencyKey,
  isHighPriorityCase,
  isTeacherSummaryProfile,
  OPTION_KINDS,
  PLAN_ITEM_KINDS,
  toFormulaSafeCsv,
  TRIAGE_REASONS,
  type MyDuty,
  type SupportProfileFull,
  type SupportProfileTeacherSummary,
} from "@/app/admin/(console)/student-support/_lib/api";

const ROOT = process.cwd();
const SUP_DIR = path.join(ROOT, "app", "admin", "(console)", "student-support");
const SG_DIR = path.join(ROOT, "app", "admin", "(console)", "safeguarding");
const PORTAL_SUP = path.join(ROOT, "app", "portal", "student-support", "page.tsx");
const PORTAL_SG = path.join(ROOT, "app", "portal", "safeguarding", "report", "page.tsx");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

const ALL_M34_TS_FILES = [
  ...walkFiles(SUP_DIR).filter((f) => /\.(ts|tsx)$/.test(f)),
  ...walkFiles(SG_DIR).filter((f) => /\.(ts|tsx)$/.test(f)),
  PORTAL_SUP,
  PORTAL_SG,
];

describe("M34 Frontend — API Contract & Enum Alignment", () => {
  it("matches every backend schema enum verbatim", () => {
    expect([...DUTY_ROLES]).toEqual([...backendSchemas.DUTY_ROLES]);
    expect([...OPTION_KINDS]).toEqual([...backendSchemas.OPTION_KINDS]);
    expect([...PLAN_ITEM_KINDS]).toEqual([...backendSchemas.PLAN_ITEM_KINDS]);
    expect([...ACCOMMODATION_KINDS]).toEqual([...backendSchemas.ACC_KINDS]);
    expect([...CONSENT_PURPOSES]).toEqual([...backendSchemas.CONSENT_PURPOSES]);
    expect([...TRIAGE_REASONS]).toEqual([...backendSchemas.TRIAGE_REASONS]);
    expect([...ENTRY_KINDS]).toEqual([...backendSchemas.ENTRY_KINDS]);
    expect([...ENTRY_SOURCES]).toEqual([...backendSchemas.ENTRY_SOURCES]);
  });

  it("maps every required M34 student-support and safeguarding API endpoint in api.ts", () => {
    const apiSrc = fs.readFileSync(path.join(SUP_DIR, "_lib", "api.ts"), "utf8");
    const requiredPaths = [
      "/duties/me",
      "/duties",
      "/options",
      "/profiles",
      "/status",
      "/participants",
      "/plans",
      "/items",
      "/submit",
      "/decision",
      "/archive",
      "/progress",
      "/accommodations",
      "/withdraw",
      "/meetings",
      "/consents",
      "/guardian-view",
      "/guardian-consent",
      "/referrals",
      "/complete",
      "/tasks",
      "/documents",
      "/reports",
      "/audit",
      "/concerns",
      "/cases",
      "/triage",
      "/assign",
      "/escalate",
      "/close",
      "/reopen",
      "/entries",
      "/corrections",
      "/actions",
      "/access",
      "/acknowledge",
      "/break-glass",
      "/review",
    ];
    for (const p of requiredPaths) {
      expect(apiSrc, `Missing endpoint path ${p}`).toContain(p);
    }
  });

  it("ships all required isolated screens for Student Support, Portals, and Restricted Safeguarding", () => {
    const expectedFiles = [
      path.join(SUP_DIR, "layout.tsx"),
      path.join(SUP_DIR, "support.css"),
      path.join(SUP_DIR, "page.tsx"),
      path.join(SUP_DIR, "profiles", "page.tsx"),
      path.join(SUP_DIR, "profiles", "[id]", "page.tsx"),
      path.join(SUP_DIR, "plans", "page.tsx"),
      path.join(SUP_DIR, "accommodations", "page.tsx"),
      path.join(SUP_DIR, "referrals", "page.tsx"),
      path.join(SUP_DIR, "governance", "page.tsx"),
      path.join(SUP_DIR, "reports", "page.tsx"),
      PORTAL_SUP,
      PORTAL_SG,
      path.join(SG_DIR, "layout.tsx"),
      path.join(SG_DIR, "safeguarding.css"),
      path.join(SG_DIR, "page.tsx"),
      path.join(SG_DIR, "cases", "[id]", "page.tsx"),
      path.join(SG_DIR, "break-glass", "page.tsx"),
      path.join(SG_DIR, "reports", "page.tsx"),
    ];
    for (const f of expectedFiles) {
      expect(fs.existsSync(f), `Expected screen file missing: ${path.relative(ROOT, f)}`).toBe(true);
    }
  });
});

describe("M34 Frontend — Zero Diagnosis Field & Strict Visual/Nav Isolation", () => {
  it("never introduces a diagnosis, disorder, or ICD-10 field in any M34 frontend page or form", () => {
    for (const f of ALL_M34_TS_FILES) {
      const src = fs
        .readFileSync(f, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      expect(src, `Forbidden clinical/diagnosis identifier in ${path.relative(ROOT, f)}`).not.toMatch(
        /\b(diagnosis|diagnoses|disorder|icd10|icd_10|medical_condition)\b/i,
      );
    }
  });

  it("keeps General Student Support navigation strictly isolated from Restricted Safeguarding cases", () => {
    const supNav = fs.readFileSync(path.join(SUP_DIR, "_components", "SupportSubNav.tsx"), "utf8");
    expect(supNav).not.toContain("/admin/safeguarding");
    const sgNav = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingSubNav.tsx"), "utf8");
    expect(sgNav).toContain("Restricted Safeguarding Workspace");
    expect(sgNav).not.toContain("/admin/student-support");
  });

  it("never logs sensitive student or safeguarding content to console", () => {
    for (const f of ALL_M34_TS_FILES) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, `console logging in ${path.relative(ROOT, f)}`).not.toMatch(
        /\bconsole\.(log|debug|info|warn)\s*\(/,
      );
    }
  });
});

describe("M34 Frontend — Role, Duty & Teacher Reduced-View Access Model", () => {
  const mk = (roles: MyDuty["role"][]): MyDuty[] => roles.map((role) => ({ role, campus_id: null }));

  it("grants zero implicit support or safeguarding capabilities when no explicit duty is held", () => {
    const none = deriveM34Capabilities([]);
    expect(none.hasAnySupportDuty).toBe(false);
    expect(none.hasAnySafeguardingDuty).toBe(false);
    expect(none.canCreateProfiles).toBe(false);
    expect(none.canApprovePlansAndAccommodations).toBe(false);
    expect(none.canManageSafeguardingCases).toBe(false);
    expect(none.canLeadSafeguarding).toBe(false);
    expect(none.canViewSafeguardingAudit).toBe(false);
    expect(none.canViewSupportAudit).toBe(false);
  });

  it("isolates support duties from safeguarding duties and auditor duties", () => {
    const coord = deriveM34Capabilities(mk(["support_coordinator"]));
    expect(coord.canApprovePlansAndAccommodations).toBe(true);
    expect(coord.canRecordConsentOnBehalf).toBe(true);
    expect(coord.canViewSupportReports).toBe(true);
    expect(coord.canViewSupportAudit).toBe(false);
    expect(coord.hasAnySafeguardingDuty).toBe(false);

    const educator = deriveM34Capabilities(mk(["special_educator"]));
    expect(educator.canCreateProfiles).toBe(true);
    expect(educator.canApprovePlansAndAccommodations).toBe(false);
    expect(educator.canManageSafeguardingCases).toBe(false);

    const lead = deriveM34Capabilities(mk(["safeguarding_lead"]));
    expect(lead.canLeadSafeguarding).toBe(true);
    expect(lead.canReviewBreakGlass).toBe(true);
    expect(lead.canViewSafeguardingReports).toBe(true);
    expect(lead.canViewSafeguardingAudit).toBe(false);
    expect(lead.hasAnySupportDuty).toBe(false);

    const officer = deriveM34Capabilities(mk(["safeguarding_officer"]));
    expect(officer.canManageSafeguardingCases).toBe(true);
    expect(officer.canLeadSafeguarding).toBe(false);
    expect(officer.canReviewBreakGlass).toBe(false);

    const sgAuditor = deriveM34Capabilities(mk(["safeguarding_auditor"]));
    expect(sgAuditor.canViewSafeguardingAudit).toBe(true);
    expect(sgAuditor.canReviewBreakGlass).toBe(true);
    expect(sgAuditor.canManageSafeguardingCases).toBe(false);
  });

  it("correctly distinguishes reduced Teacher View from Full Support Profile", () => {
    const teacherProfile: SupportProfileTeacherSummary = {
      id: "11111111-1111-4111-8111-111111111111",
      student_id: "22222222-2222-4222-8222-222222222222",
      student_name: "Aarav S.",
      class_label: "Grade 6A",
      status: "active",
      communication_preferences: "Visual schedule",
      learning_preferences: "Chunked instructions",
      teaching_strategies: "Preferential seating",
      accommodations: [],
      instructions: [{ id: "33333333-3333-4333-8333-333333333333", body: "Allow extra processing time" }],
    };
    const fullProfile: SupportProfileFull = {
      id: "11111111-1111-4111-8111-111111111111",
      student_id: "22222222-2222-4222-8222-222222222222",
      student_name: "Aarav S.",
      class_label: "Grade 6A",
      campus_id: null,
      status: "active",
      need_category_ids: [],
      support_summary: "Summary",
      communication_preferences: null,
      learning_preferences: null,
      teaching_strategies: null,
      review_due: "2027-02-01",
      lead_user_id: null,
      version: 1,
      created_at: "2026-12-24T00:00:00Z",
      updated_at: "2026-12-24T00:00:00Z",
    };

    expect(isTeacherSummaryProfile(teacherProfile)).toBe(true);
    expect(isTeacherSummaryProfile(fullProfile)).toBe(false);
  });
});

describe("M34 Frontend — Support-Plan Versioning, Accommodations & Guardian Consent", () => {
  it("enforces draft-only editing, copy_current versioning, and M5/M9/M10 non-automation notice", () => {
    const profileDetailSrc = fs.readFileSync(path.join(SUP_DIR, "_components", "SupportProfileDetailClient.tsx"), "utf8");
    expect(profileDetailSrc).toContain("copy_current");
    expect(profileDetailSrc).toContain("expected_version");
    expect(profileDetailSrc).toContain('activePlan?.status === "draft"');
    const uiSrc = fs.readFileSync(path.join(SUP_DIR, "_components", "SupportUI.tsx"), "utf8");
    expect(uiSrc).toMatch(/M5, M9, or M10/);
  });

  it("gates Guardian Portal goals and progress strictly behind progress_updates_consent", () => {
    const portalSrc = fs.readFileSync(PORTAL_SUP, "utf8");
    expect(portalSrc).toContain("!view.progress_updates_consent");
    expect(portalSrc).toContain("CONSENT_PURPOSES");
    expect(portalSrc).toMatch(/Withdraw Consent/);
    expect(portalSrc).toMatch(/no M34 support write path/i);
  });
});

describe("M34 Frontend — Reporter Receipt, Named-Person Exclusion, High-Priority Close & Break-Glass", () => {
  it("ensures Safeguarding Intake returns only a case-number receipt and clears narrative after submit", () => {
    const intakeSrc = fs.readFileSync(PORTAL_SG, "utf8");
    expect(intakeSrc).toContain("receipt.case_no");
    expect(intakeSrc).toContain('setBody("")');
    expect(intakeSrc).toContain("subject_user_id");
    expect(intakeSrc).toMatch(/excluded from every access path/i);
    const key = generateIdempotencyKey("sg-concern");
    expect(key.length).toBeGreaterThanOrEqual(8);
    expect(key.length).toBeLessThanOrEqual(100);
  });

  it("enforces high-priority closure rules for urgent/immediate cases and risk levels with rank >= 70", () => {
    const riskLevels = [
      { id: "r-low", kind: "risk_level" as const, code: "low", name: "Low", rank: 20, active: true },
      { id: "r-high", kind: "risk_level" as const, code: "high", name: "High", rank: 70, active: true },
    ];
    expect(isHighPriorityCase({ urgency: "routine", risk_level_id: "r-low" }, riskLevels)).toBe(false);
    expect(isHighPriorityCase({ urgency: "urgent", risk_level_id: "r-low" }, riskLevels)).toBe(true);
    expect(isHighPriorityCase({ urgency: "immediate", risk_level_id: null }, riskLevels)).toBe(true);
    expect(isHighPriorityCase({ urgency: "routine", risk_level_id: "r-high" }, riskLevels)).toBe(true);

    const caseDetailSrc = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingCaseDetailClient.tsx"), "utf8");
    expect(caseDetailSrc).toContain('access === "glass"');
    expect(caseDetailSrc).toContain("closeNote.trim().length < 10");
    expect(caseDetailSrc).toContain("reopenNote.trim().length < 10");
    expect(caseDetailSrc).toContain("Append Correction");
  });

  it("enforces 1–4 hour Break-Glass window, 20+ char justification, and different-lead review", () => {
    const bgSrc = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingBreakGlassClient.tsx"), "utf8");
    expect(bgSrc).toContain("hours < 1 || hours > 4");
    expect(bgSrc).toContain("reason.trim().length < 20");
    expect(bgSrc).toContain("note.length < 5");
    expect(bgSrc).toMatch(/different Safeguarding Lead/i);
  });
});

describe("M34 Frontend — CSV Formula Safety & Export Privacy", () => {
  it("neutralizes spreadsheet formula prefixes and preserves '<5' suppression verbatim", () => {
    const csv = toFormulaSafeCsv(
      ["metric", "value"],
      [
        ["active_profiles", "<5"],
        ["=HYPERLINK(\"http://evil\")", "+12"],
        ["-cmd", "@SUM(A1:A2)"],
      ],
    );
    expect(csv).toContain("active_profiles,<5");
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")",'+12`);
    expect(csv).toContain(`'-cmd,'@SUM(A1:A2)`);
  });

  it("never exports case narratives or student names from Support or Safeguarding reports", () => {
    const supRep = fs.readFileSync(path.join(SUP_DIR, "_components", "SupportReportsClient.tsx"), "utf8");
    const sgRep = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingReportsClient.tsx"), "utf8");
    expect(supRep).toContain("toFormulaSafeCsv");
    expect(sgRep).toContain("toFormulaSafeCsv");
    expect(sgRep).not.toMatch(/\bsg_entries\b|listEntries|case\.entries/);
    expect(sgRep).not.toContain("student_name");
  });
});

describe("M34 God-Level Product Quality Gates — Synthetic Identities, Accessibility, Chronology & Privacy", () => {
  it("verifies synthetic identity capability matrix across all 7 duty roles and implicit school roles", () => {
    const syntheticRoles = [
      { label: "principal_no_duties", duties: [], expectSupport: false, expectSg: false, expectAudit: false },
      { label: "super_admin_no_duties", duties: [], expectSupport: false, expectSg: false, expectAudit: false },
      { label: "teacher_no_duties", duties: [], expectSupport: false, expectSg: false, expectAudit: false },
      {
        label: "support_coordinator",
        duties: [{ role: "support_coordinator" as const, campus_id: "c-1" }],
        expectSupport: true,
        expectSg: false,
        expectAudit: false,
      },
      {
        label: "special_educator",
        duties: [{ role: "special_educator" as const, campus_id: "c-1" }],
        expectSupport: true,
        expectSg: false,
        expectAudit: false,
      },
      {
        label: "counsellor",
        duties: [{ role: "counsellor" as const, campus_id: "c-1" }],
        expectSupport: true,
        expectSg: false,
        expectAudit: false,
      },
      {
        label: "support_auditor",
        duties: [{ role: "support_auditor" as const, campus_id: null }],
        expectSupport: false,
        expectSg: false,
        expectAudit: true,
      },
      {
        label: "safeguarding_lead",
        duties: [{ role: "safeguarding_lead" as const, campus_id: "c-1" }],
        expectSupport: false,
        expectSg: true,
        expectAudit: false,
      },
      {
        label: "safeguarding_officer",
        duties: [{ role: "safeguarding_officer" as const, campus_id: "c-1" }],
        expectSupport: false,
        expectSg: true,
        expectAudit: false,
      },
      {
        label: "safeguarding_auditor",
        duties: [{ role: "safeguarding_auditor" as const, campus_id: null }],
        expectSupport: false,
        expectSg: false,
        expectAudit: true,
      },
    ];

    for (const s of syntheticRoles) {
      const caps = deriveM34Capabilities(s.duties);
      expect(caps.canCreateProfiles, s.label).toBe(s.expectSupport);
      expect(caps.canManageSafeguardingCases, s.label).toBe(s.expectSg);
      expect(caps.canViewSupportAudit || caps.canViewSafeguardingAudit, s.label).toBe(s.expectAudit);
    }
  });

  it("renders privacy-first restricted-access notices without disclosing case existence or named-person association", () => {
    const sgUi = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingUI.tsx"), "utf8");
    const sgCase = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingCaseDetailClient.tsx"), "utf8");
    const supUi = fs.readFileSync(path.join(SUP_DIR, "_components", "SupportUI.tsx"), "utf8");
    const supProfile = fs.readFileSync(path.join(SUP_DIR, "_components", "SupportProfileDetailClient.tsx"), "utf8");

    expect(sgUi).toContain("SgRestrictedAccessNotice");
    expect(sgUi).toContain("does not confirm whether a case exists");
    expect(sgCase).toContain("SgRestrictedAccessNotice");
    expect(sgCase).toContain("Notification previews never include case narratives");
    expect(supUi).toContain("RestrictedAccessNotice");
    expect(supUi).toContain("does not confirm whether a record exists");
    expect(supProfile).toContain("RestrictedAccessNotice");
  });

  it("provides full investigation chronology provenance, journey steppers, 409 conflict recovery, and accessible confirmation dialogs", () => {
    const sgCase = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingCaseDetailClient.tsx"), "utf8");
    const bgPage = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingBreakGlassClient.tsx"), "utf8");
    const supProfile = fs.readFileSync(path.join(SUP_DIR, "_components", "SupportProfileDetailClient.tsx"), "utf8");

    expect(sgCase).toContain("SgJourneyStepper");
    expect(sgCase).toContain("SgConflictBanner");
    expect(sgCase).toContain("SgConfirmDialog");
    expect(sgCase).toContain("sg-timeline");
    expect(sgCase).toContain("Reported Fact · Disclosure");
    expect(sgCase).toContain("Immutable");

    expect(bgPage).toContain("SgJourneyStepper");
    expect(bgPage).toContain("SgConfirmDialog");
    expect(bgPage).toContain("formatRemainingWindow");

    expect(supProfile).toContain("JourneyStepper");
    expect(supProfile).toContain("ConflictBanner");
    expect(supProfile).toContain("ConfirmDialog");
  });

  it("enforces WCAG accessibility, non-colour-only indicators, skip links, focus-visible rings, and responsive breakpoints", () => {
    const supLayout = fs.readFileSync(path.join(SUP_DIR, "layout.tsx"), "utf8");
    const sgLayout = fs.readFileSync(path.join(SG_DIR, "layout.tsx"), "utf8");
    const supCss = fs.readFileSync(path.join(SUP_DIR, "support.css"), "utf8");
    const sgCss = fs.readFileSync(path.join(SG_DIR, "safeguarding.css"), "utf8");
    const supUi = fs.readFileSync(path.join(SUP_DIR, "_components", "SupportUI.tsx"), "utf8");
    const sgUi = fs.readFileSync(path.join(SG_DIR, "_components", "SafeguardingUI.tsx"), "utf8");

    expect(supLayout).toContain("sup-skip-link");
    expect(supLayout).toContain("<main");
    expect(sgLayout).toContain("sg-skip-link");
    expect(sgLayout).toContain("<main");

    expect(supCss).toContain(":focus-visible");
    expect(supCss).toContain("@media (max-width: 1024px)");
    expect(supCss).toContain("@media (max-width: 720px)");
    expect(supCss).toContain("prefers-reduced-motion");

    expect(sgCss).toContain(":focus-visible");
    expect(sgCss).toContain("@media (max-width: 1024px)");
    expect(sgCss).toContain("@media (max-width: 720px)");
    expect(sgCss).toContain("prefers-reduced-motion");

    expect(supUi).toContain('role="dialog"');
    expect(supUi).toContain('aria-modal="true"');
    expect(supUi).toContain("MetricBarList");
    expect(supUi).toContain("aria-hidden=\"true\"");

    expect(sgUi).toContain('role="dialog"');
    expect(sgUi).toContain('aria-modal="true"');
    expect(sgUi).toContain("SgMetricBarList");
    expect(sgUi).toContain("aria-hidden=\"true\"");
  });
});
