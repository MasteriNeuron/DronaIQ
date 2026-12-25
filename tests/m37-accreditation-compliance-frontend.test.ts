import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  CMP_CLASSIFICATIONS,
  CMP_DUTY_ROLES,
  CMP_OBLIGATION_ALL_STATUSES,
  CMP_OBLIGATION_MANUAL_STATUSES,
  CMP_REPORT_KINDS,
  CmpApiError,
  cleanStrictPayload,
  cmpApi,
  csvSafeCell,
  deriveCmpCapabilities,
  formatLabel,
  formatShortId,
  makeCmpIdempotencyKey,
  toFormulaSafeCsv,
  type CmpDuty,
} from "../app/admin/(console)/compliance/_lib/api";
import {
  CLASSIFICATIONS,
  DUTY_ROLES,
  REPORT_KINDS,
  actionCreate,
  assessmentCreate,
  dutyAssign,
  evidenceCreate,
  findingCreate,
  frameworkCreate,
  obligationCreate,
  riskCreate,
  standardAdd,
  versionCreate,
} from "../lib/modules/compliance/schemas";

const ROOT = process.cwd();
const CMP_UI_DIR = path.join(ROOT, "app", "admin", "(console)", "compliance");
const CMP_API_DIR = path.join(ROOT, "app", "api", "v1", "compliance");
// A screen is its page.tsx plus the client component beside it (and it may sit in a route group).
const screenSrc = (dir: string, rel: string) =>
  [rel, rel.replace(/page\.tsx$/, "PageClient.tsx")].map((r) => path.join(dir, r)).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8")).join("\n");


function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe("M37 Accreditation & Compliance Frontend — Inventory & Design System", () => {
  it("contains all 12 required operational screens and shared foundation modules", () => {
    const requiredFiles = [
      "compliance.css",
      "(accreditation)/layout.tsx",
      "(accreditation)/accreditation/page.tsx",
      "_lib/api.ts",
      "_components/ComplianceUI.tsx",
      "_components/ComplianceSubNav.tsx",
      "_components/ComplianceDashboardClient.tsx",
      "(accreditation)/frameworks/page.tsx",
      "(accreditation)/standards/page.tsx",
      "(accreditation)/register/page.tsx",
      "(accreditation)/evidence/page.tsx",
      "(accreditation)/assessments/page.tsx",
      "(accreditation)/assessment-workspace/page.tsx",
      "(accreditation)/findings/page.tsx",
      "(accreditation)/risks/page.tsx",
      "(accreditation)/calendar/page.tsx",
      "(accreditation)/responsibilities/page.tsx",
      "(accreditation)/reports/page.tsx",
    ];
    for (const rel of requiredFiles) {
      expect(fs.existsSync(path.join(CMP_UI_DIR, rel)), `missing ${rel}`).toBe(true);
    }
  });

  it("enforces DronaIQ design tokens and responsive breakpoints in compliance.css", () => {
    const css = fs.readFileSync(path.join(CMP_UI_DIR, "compliance.css"), "utf8");
    expect(css).toMatch(/#10243d/i);
    expect(css).toMatch(/#0a2142/i);
    expect(css).toMatch(/#d2a64a/i);
    expect(css).toContain("Manrope");
    expect(css).toContain("Inter");
    expect(css).toContain("tabular-nums");
    expect(css).toMatch(/@media\s*\(max-width:\s*960px\)/);
    expect(css).toMatch(/@media\s*\(max-width:\s*640px\)/);
  });

  it("preserves phase6 server-component auth & entitlement gate on /admin/compliance", () => {
    const pageSrc = fs.readFileSync(path.join(CMP_UI_DIR, "page.tsx"), "utf8");
    expect(pageSrc).toContain('requireAdmin("/admin/compliance", "cbse.view")');
    expect(pageSrc).toContain("cbse_disclosure");
    expect(pageSrc).toContain("dpdp_vault");
    expect(pageSrc).toContain("<Locked");
  });
});

describe("M37 Accreditation & Compliance Frontend — Backend Contract Alignment", () => {
  it("matches backend DUTY_ROLES, CLASSIFICATIONS, and REPORT_KINDS verbatim", () => {
    expect([...CMP_DUTY_ROLES]).toEqual([...DUTY_ROLES]);
    expect([...CMP_CLASSIFICATIONS]).toEqual([...CLASSIFICATIONS]);
    expect([...CMP_REPORT_KINDS]).toEqual([...REPORT_KINDS]);
    expect(CMP_OBLIGATION_ALL_STATUSES).toEqual([
      ...CMP_OBLIGATION_MANUAL_STATUSES,
      "expired",
      "overdue",
    ]);
  });

  it("maps every cmpApi endpoint to an existing M37 backend route handler", () => {
    const expectedRoutes = [
      "dashboard/route.ts",
      "duties/route.ts",
      "duties/me/route.ts",
      "duties/[id]/route.ts",
      "frameworks/route.ts",
      "frameworks/[id]/route.ts",
      "frameworks/[id]/versions/route.ts",
      "versions/[id]/route.ts",
      "versions/[id]/submit/route.ts",
      "versions/[id]/publish/route.ts",
      "versions/[id]/return/route.ts",
      "versions/[id]/retire/route.ts",
      "versions/[id]/standards/route.ts",
      "versions/[id]/score-levels/route.ts",
      "versions/[id]/scopes/route.ts",
      "versions/[id]/applicability/route.ts",
      "versions/[id]/adopt/route.ts",
      "standards/[id]/route.ts",
      "standards/[id]/requirements/route.ts",
      "requirements/[id]/route.ts",
      "adoptions/route.ts",
      "adoptions/[id]/renew/route.ts",
      "adoptions/[id]/withdraw/route.ts",
      "adoptions/[id]/external-record/route.ts",
      "obligations/route.ts",
      "obligations/[id]/route.ts",
      "obligations/[id]/status/route.ts",
      "obligations/[id]/requirements/route.ts",
      "obligations/[id]/submissions/route.ts",
      "submissions/[id]/route.ts",
      "signoffs/route.ts",
      "evidence/route.ts",
      "evidence/[id]/route.ts",
      "evidence/[id]/document/route.ts",
      "evidence/[id]/versions/route.ts",
      "evidence/[id]/submit/route.ts",
      "evidence/[id]/review/route.ts",
      "evidence/[id]/links/route.ts",
      "evidence/[id]/reassign/route.ts",
      "evidence/[id]/replace/route.ts",
      "evidence/[id]/archive/route.ts",
      "evidence-links/[id]/route.ts",
      "templates/route.ts",
      "templates/[id]/retire/route.ts",
      "schedules/route.ts",
      "schedules/[id]/end/route.ts",
      "assessments/route.ts",
      "assessments/[id]/route.ts",
      "assessments/[id]/open/route.ts",
      "assessments/[id]/complete/route.ts",
      "assessments/[id]/cancel/route.ts",
      "assessments/[id]/approve/route.ts",
      "assessments/[id]/comments/route.ts",
      "assessments/compare/route.ts",
      "assessment-items/[id]/assign/route.ts",
      "assessment-items/[id]/respond/route.ts",
      "assessment-items/[id]/review/route.ts",
      "findings/route.ts",
      "findings/[id]/route.ts",
      "findings/[id]/root-causes/route.ts",
      "findings/[id]/escalate/route.ts",
      "findings/[id]/close/route.ts",
      "findings/[id]/reopen/route.ts",
      "findings/[id]/actions/route.ts",
      "actions/route.ts",
      "actions/[id]/route.ts",
      "actions/[id]/progress/route.ts",
      "actions/[id]/complete/route.ts",
      "actions/[id]/verify/route.ts",
      "actions/[id]/extend/route.ts",
      "actions/[id]/cancel/route.ts",
      "risks/route.ts",
      "risks/[id]/route.ts",
      "risks/[id]/decision/route.ts",
      "risks/[id]/links/route.ts",
      "calendar/route.ts",
      "sources/route.ts",
      "sources/[module]/summary/route.ts",
      "reports/route.ts",
      "audit-trail/route.ts",
    ];
    for (const route of expectedRoutes) {
      expect(fs.existsSync(path.join(CMP_API_DIR, route)), `missing backend route ${route}`).toBe(true);
    }
  });

  it("produces strict Zod-valid payloads via cleanStrictPayload for core M37 forms", () => {
    const uid = "11111111-1111-4111-8111-111111111111";

    expect(
      frameworkCreate.safeParse(
        cleanStrictPayload({
          code: "CBSE-SQAAF",
          name: "CBSE SQAAF 2026",
          body_name: "CBSE",
          kind: "accreditation",
          country: "IN",
          description: "",
        }),
      ).success,
    ).toBe(true);

    expect(
      versionCreate.safeParse(
        cleanStrictPayload({
          label: "2026 Edition",
          scoring_mode: "maturity",
          pass_mark: 75,
          effective_from: "2026-04-01",
          effective_to: "",
          change_note: "",
        }),
      ).success,
    ).toBe(true);

    expect(
      standardAdd.safeParse(
        cleanStrictPayload({
          parent_id: "",
          level: "domain",
          code: "D1",
          title: "Curriculum & Pedagogy",
          mandatory: true,
          weight: 20,
          max_score: 4,
        }),
      ).success,
    ).toBe(true);

    expect(
      obligationCreate.safeParse(
        cleanStrictPayload({
          code: "OBL-FIRE-01",
          title: "Annual Fire Safety NOC",
          category: "safety",
          level: "campus",
          campus_id: uid,
          department: "Facilities",
          next_due_on: "2026-09-30",
          owner_user_id: uid,
          description: "",
          idempotency_key: makeCmpIdempotencyKey("obl"),
        }),
      ).success,
    ).toBe(true);

    expect(
      evidenceCreate.safeParse(
        cleanStrictPayload({
          title: "Fire NOC 2026",
          classification: "certificate",
          source_kind: "m25_document",
          document_id: uid,
          provenance: "Uploaded via M25 fire safety folder",
          valid_from: "2026-04-01",
          valid_to: "2027-03-31",
          description: "",
          idempotency_key: makeCmpIdempotencyKey("ev"),
        }),
      ).success,
    ).toBe(true);

    expect(
      assessmentCreate.safeParse(
        cleanStrictPayload({
          template_id: uid,
          title: "Annual SQAAF Self-Assessment",
          campus_id: "",
          due_on: "2026-11-30",
          idempotency_key: makeCmpIdempotencyKey("asm"),
        }),
      ).success,
    ).toBe(true);

    expect(
      findingCreate.safeParse(
        cleanStrictPayload({
          kind: "non_conformity",
          severity: "high",
          title: "Lab ventilation log incomplete",
          owner_user_id: uid,
          due_on: "2026-10-15",
          description: "",
          idempotency_key: makeCmpIdempotencyKey("fnd"),
        }),
      ).success,
    ).toBe(true);

    expect(
      actionCreate.safeParse(
        cleanStrictPayload({
          kind: "corrective",
          title: "Install automated daily ventilation log",
          owner_user_id: uid,
          target_on: "2026-10-01",
          description: "",
        }),
      ).success,
    ).toBe(true);

    expect(
      riskCreate.safeParse(
        cleanStrictPayload({
          title: "Delayed fire safety renewal",
          category: "safety",
          owner_user_id: uid,
          likelihood: 3,
          impact: 4,
          mitigation: "Start renewal 90 days ahead",
          review_on: "2026-08-01",
          description: "",
          idempotency_key: makeCmpIdempotencyKey("rsk"),
        }),
      ).success,
    ).toBe(true);

    expect(
      dutyAssign.safeParse(
        cleanStrictPayload({
          user_id: uid,
          role: "campus_coordinator",
          campus_id: uid,
          department: "",
          framework_id: "",
        }),
      ).success,
    ).toBe(true);

    const key = makeCmpIdempotencyKey("cmp-sub");
    expect(key.startsWith("cmp-sub-")).toBe(true);
    expect(key.length).toBeGreaterThanOrEqual(12);
  });
});

describe("M37 Accreditation & Compliance Frontend — Duty-Based Capabilities (Zero Implicit Access)", () => {
  const mkDuty = (role: CmpDuty["role"], status = "active"): CmpDuty => ({
    id: `duty-${role}`,
    user_id: "11111111-1111-4111-8111-111111111111",
    role,
    campus_id: null,
    department: null,
    framework_id: null,
    status,
    expires_at: null,
  });

  it("grants zero capabilities when duties are empty or inactive", () => {
    const empty = deriveCmpCapabilities([]);
    expect(empty.hasAnyDuty).toBe(false);
    expect(empty.isComplianceAdmin).toBe(false);
    expect(empty.canManageFrameworks).toBe(false);
    expect(empty.canWriteObligations).toBe(false);
    expect(empty.canViewReports).toBe(false);
    expect(empty.canViewAuditTrail).toBe(false);

    const revoked = deriveCmpCapabilities([mkDuty("compliance_admin", "revoked")]);
    expect(revoked.hasAnyDuty).toBe(false);
    expect(revoked.isComplianceAdmin).toBe(false);
  });

  it("restricts external_assessor to read-only assessment scope with zero internal powers", () => {
    const caps = deriveCmpCapabilities([mkDuty("external_assessor")]);
    expect(caps.hasAnyDuty).toBe(true);
    expect(caps.isExternalAssessorOnly).toBe(true);
    expect(caps.canManageFrameworks).toBe(false);
    expect(caps.canWriteObligations).toBe(false);
    expect(caps.canWriteEvidence).toBe(false);
    expect(caps.canViewSources).toBe(false);
    expect(caps.canViewReports).toBe(false);
    expect(caps.canExportReports).toBe(false);
    expect(caps.canViewAuditTrail).toBe(false);
    expect(caps.canViewDuties).toBe(false);
  });

  it("separates compliance_admin, internal_auditor, evidence_owner, and signatory powers", () => {
    const admin = deriveCmpCapabilities([mkDuty("compliance_admin")]);
    expect(admin.isComplianceAdmin).toBe(true);
    expect(admin.canPublishVersion).toBe(true);
    expect(admin.canViewAuditTrail).toBe(true);
    expect(admin.canViewDuties).toBe(true);

    const auditor = deriveCmpCapabilities([mkDuty("internal_auditor")]);
    expect(auditor.canViewAuditTrail).toBe(true);
    expect(auditor.canViewDuties).toBe(true);
    expect(auditor.canViewSources).toBe(true);
    expect(auditor.canExportReports).toBe(true);
    expect(auditor.canPublishVersion).toBe(false);
    expect(auditor.canManageFrameworks).toBe(false);

    const owner = deriveCmpCapabilities([mkDuty("evidence_owner")]);
    expect(owner.canWriteEvidence).toBe(true);
    expect(owner.canWriteRisks).toBe(true);
    expect(owner.canViewSources).toBe(true);
    expect(owner.canReviewEvidence).toBe(false);
    expect(owner.canViewAuditTrail).toBe(false);

    const signatory = deriveCmpCapabilities([mkDuty("signatory")]);
    expect(signatory.canRecordExternalOutcome).toBe(true);
    expect(signatory.canApproveAssessments).toBe(true);
    expect(signatory.canSignoff).toBe(true);
    expect(signatory.canDecideRisks).toBe(true);
    expect(signatory.canExportReports).toBe(true);
    expect(signatory.canViewAuditTrail).toBe(false);
  });
});

describe("M37 Accreditation & Compliance Frontend — Critical Product & M34 Boundaries", () => {
  it("never displays prohibited external certification or regulator-delivery claims", () => {
    const prohibitedPatterns = [
      /regulator-certified/i,
      /officially accredited/i,
      /regulatory approval verified/i,
      /submission successfully delivered to a regulator/i,
    ];
    const files = walkFiles(CMP_UI_DIR).filter((f) => /\.(ts|tsx|css)$/.test(f));
    expect(files.length).toBeGreaterThanOrEqual(15);

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const rx of prohibitedPatterns) {
        const matches = content.match(new RegExp(`.{0,12}${rx.source}`, "gi")) ?? [];
        for (const m of matches) {
          expect(
            /\bnot\b/i.test(m),
            `Prohibited affirmative claim "${m}" found in ${path.relative(ROOT, file)}`,
          ).toBe(true);
        }
      }
    }
  });

  it("explicitly renders internal self-assessment framing and never queries M34", () => {
    const uiSrc = fs.readFileSync(path.join(CMP_UI_DIR, "_components", "ComplianceUI.tsx"), "utf8");
    expect(uiSrc).toMatch(/Internal Self-Assessment/i);
    expect(uiSrc).toContain("Regulator Certified: No");

    const reportsSrc = screenSrc(CMP_UI_DIR, "(accreditation)/reports/page.tsx");
    expect(reportsSrc).toContain("M34");

    const files = walkFiles(CMP_UI_DIR).filter((f) => /\.(ts|tsx)$/.test(f));
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toMatch(/sourceSummary\(["']m34["']\)/i);
      expect(content).not.toMatch(/\/api\/v1\/compliance\/sources\/m34/i);
    }
  });
});

describe("M37 Accreditation & Compliance Frontend — Formula-Safe CSV & Safe Error Handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("neutralizes spreadsheet formula injection prefixes and escapes quotes", () => {
    expect(csvSafeCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(csvSafeCell("+2+3")).toBe(`"'+2+3"`);
    expect(csvSafeCell("-10")).toBe(`"'-10"`);
    expect(csvSafeCell("@SUM(A1:A5)")).toBe(`"'@SUM(A1:A5)"`);
    expect(csvSafeCell("\thidden")).toBe(`"'\thidden"`);
    expect(csvSafeCell('Quoted "text"')).toBe(`"Quoted ""text"""`);
    expect(csvSafeCell(null)).toBe(`""`);

    const csv = toFormulaSafeCsv(
      ["Code", "Title"],
      [
        ["OBL-1", '=HYPERLINK("http://evil")'],
        ["OBL-2", "Fire Safety NOC"],
      ],
    );
    expect(csv).toBe(
      `"Code","Title"\r\n"OBL-1","'=HYPERLINK(""http://evil"")"\r\n"OBL-2","Fire Safety NOC"`,
    );
  });

  it("maps 403 and 404 responses to safe non-leaking CmpApiError messages", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 403,
        text: async () => JSON.stringify({ error: "internal rls detail" }),
      }),
    );

    await expect(cmpApi.dashboard()).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof CmpApiError &&
        err.status === 403 &&
        /current compliance duty/i.test(err.message) &&
        !err.message.includes("internal rls detail")
      );
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: "row missing in campus B" }),
      }),
    );

    await expect(cmpApi.obligation("missing-id")).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof CmpApiError &&
        err.status === 404 &&
        /outside your permitted scope/i.test(err.message) &&
        !err.message.includes("campus B")
      );
    });
  });

  it("formats labels and short IDs cleanly", () => {
    expect(formatLabel("pending_evidence")).toBe("Pending Evidence");
    expect(formatLabel(null)).toBe("—");
    expect(formatShortId("11111111-1111-4111-8111-111111111111")).toBe("11111111…");
    expect(formatShortId("short")).toBe("short");
  });
});
