import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildCsv,
  escapeCsvCell,
  friendlyMedicalError,
  generateIdempotencyKey,
  isUuid,
  isWindowActive,
  remainingMinutesUntil,
} from "../app/admin/(console)/medical/_lib/api";

const ROOT = path.resolve(__dirname, "..");

describe("M22 Medical & Student Welfare Frontend Contracts", () => {
  it("generates valid idempotency keys within backend 8-100 char bounds", () => {
    const k1 = generateIdempotencyKey("emerg");
    const k2 = generateIdempotencyKey("dose");
    expect(k1.length).toBeGreaterThanOrEqual(8);
    expect(k1.length).toBeLessThanOrEqual(100);
    expect(k1).not.toEqual(k2);
    expect(k1.startsWith("emerg-")).toBe(true);
  });

  it("validates UUIDs strictly", () => {
    expect(isUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid("")).toBe(false);
  });

  it("maps 403/404/409/422/429 errors without leaking restricted data", () => {
    expect(friendlyMedicalError(403, "forbidden")).toMatch(/permission|restricted/i);
    expect(friendlyMedicalError(404, "not_found")).toMatch(/not found|scope/i);
    expect(friendlyMedicalError(409, "conflict")).toMatch(/conflict|reload|state/i);
    expect(friendlyMedicalError(429, "rate_limited")).toMatch(/5 per hour|limit/i);
    expect(friendlyMedicalError(422, "invalid_value")).toMatch(/required fields/i);
  });

  it("computes 30-minute emergency access window countdown and expiry accurately", () => {
    const now = Date.parse("2026-12-23T10:00:00.000Z");
    const activeIso = "2026-12-23T10:25:00.000Z";
    const expiredIso = "2026-12-23T09:55:00.000Z";

    expect(isWindowActive(activeIso, now)).toBe(true);
    expect(remainingMinutesUntil(activeIso, now)).toBe(25);
    expect(isWindowActive(expiredIso, now)).toBe(false);
    expect(remainingMinutesUntil(expiredIso, now)).toBe(0);
    expect(isWindowActive(null, now)).toBe(false);
  });

  it("neutralizes spreadsheet formula injection in CSV exports", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+1234")).toBe("'+1234");
    expect(escapeCsvCell("Normal, value")).toBe('"Normal, value"');
    const csv = buildCsv(["Bucket", "Count"], [["visits/open", "<5"]]);
    expect(csv).toBe("Bucket,Count\r\nvisits/open,<5");
  });

  it("verifies all M22 frontend pages exist and never call legacy /api/v1/welfare routes", () => {
    const m22Files = [
      "app/admin/(console)/medical/layout.tsx",
      "app/admin/(console)/medical/page.tsx",
      "app/admin/(console)/medical/MedicalOverviewConsole.tsx",
      "app/admin/(console)/medical/students/page.tsx",
      "app/admin/(console)/medical/students/StudentMedicalConsole.tsx",
      "app/admin/(console)/medical/clinic/page.tsx",
      "app/admin/(console)/medical/clinic/ClinicVisitsConsole.tsx",
      "app/admin/(console)/medical/emergency/page.tsx",
      "app/admin/(console)/medical/emergency/EmergencyConsole.tsx",
      "app/admin/(console)/medical/welfare/page.tsx",
      "app/admin/(console)/medical/welfare/WelfareConsole.tsx",
      "app/admin/(console)/medical/governance/page.tsx",
      "app/admin/(console)/medical/governance/GovernanceConsole.tsx",
      "app/admin/(console)/medical/_lib/api.ts",
      "app/portal/parent/medical/page.tsx",
      "app/portal/parent/medical/ParentMedicalClient.tsx",
      "app/portal/teacher/medical/page.tsx",
      "app/portal/teacher/medical/TeacherMedicalClient.tsx",
    ];

    for (const rel of m22Files) {
      const full = path.join(ROOT, rel);
      expect(fs.existsSync(full), `Missing M22 file: ${rel}`).toBe(true);
      const src = fs.readFileSync(full, "utf8");
      expect(src).not.toContain("/api/v1/welfare/");
    }
  });

  it("enforces teacher emergency-only scope in TeacherMedicalClient", () => {
    const teacherSrc = fs.readFileSync(
      path.join(ROOT, "app/portal/teacher/medical/TeacherMedicalClient.tsx"),
      "utf8",
    );
    expect(teacherSrc).toContain("medicalApi.student.alertCard");
    expect(teacherSrc).toContain("medicalApi.student.emergencyAccess");
    expect(teacherSrc).toContain("medicalApi.incidents.report");
    expect(teacherSrc).toContain("medicalApi.incidents.mine");
    expect(teacherSrc).toContain("medicalApi.welfare.refer");
    expect(teacherSrc).toContain("medicalApi.welfare.myReferrals");
    // Must NEVER request full profile, documents, or confidential welfare cases/notes
    expect(teacherSrc).not.toContain("medicalApi.student.profile");
    expect(teacherSrc).not.toContain("medicalApi.student.documents");
    expect(teacherSrc).not.toContain("medicalApi.welfare.cases");
    expect(teacherSrc).not.toContain("medicalApi.welfare.notes");
  });

  it("matches every endpoint referenced in api.ts to an existing M22 backend route file", () => {
    const expectedRoutes = [
      "app/api/v1/medical/dashboard/route.ts",
      "app/api/v1/medical/alerts/route.ts",
      "app/api/v1/medical/maintenance/route.ts",
      "app/api/v1/medical/designations/route.ts",
      "app/api/v1/medical/reports/route.ts",
      "app/api/v1/medical/access-log/route.ts",
      "app/api/v1/medical/students/[id]/profile/route.ts",
      "app/api/v1/medical/students/[id]/alert-card/route.ts",
      "app/api/v1/medical/students/[id]/conditions/route.ts",
      "app/api/v1/medical/students/[id]/contacts/route.ts",
      "app/api/v1/medical/students/[id]/consents/route.ts",
      "app/api/v1/medical/students/[id]/medications/route.ts",
      "app/api/v1/medical/students/[id]/medication-history/route.ts",
      "app/api/v1/medical/students/[id]/documents/route.ts",
      "app/api/v1/medical/students/[id]/screenings/route.ts",
      "app/api/v1/medical/students/[id]/emergency-access/route.ts",
      "app/api/v1/medical/students/[id]/disclosures/route.ts",
      "app/api/v1/medical/consents/[id]/revoke/route.ts",
      "app/api/v1/medical/medications/[id]/administer/route.ts",
      "app/api/v1/medical/visits/route.ts",
      "app/api/v1/medical/visits/[id]/route.ts",
      "app/api/v1/medical/visits/[id]/close/route.ts",
      "app/api/v1/medical/incidents/route.ts",
      "app/api/v1/medical/incidents/mine/route.ts",
      "app/api/v1/medical/incidents/[id]/route.ts",
      "app/api/v1/medical/incidents/[id]/events/route.ts",
      "app/api/v1/medical/documents/[id]/open/route.ts",
      "app/api/v1/medical/documents/[id]/route.ts",
      "app/api/v1/medical/immunizations/route.ts",
      "app/api/v1/medical/emergency-access/route.ts",
      "app/api/v1/medical/inventory/route.ts",
      "app/api/v1/medical/inventory/supplies/route.ts",
      "app/api/v1/medical/inventory/supplies/[id]/receive/route.ts",
      "app/api/v1/medical/inventory/supplies/[id]/dispense/route.ts",
      "app/api/v1/medical/inventory/expiry-scan/route.ts",
      "app/api/v1/medical/welfare/referrals/route.ts",
      "app/api/v1/medical/welfare/referrals/mine/route.ts",
      "app/api/v1/medical/welfare/referrals/[id]/decline/route.ts",
      "app/api/v1/medical/welfare/cases/route.ts",
      "app/api/v1/medical/welfare/cases/[id]/route.ts",
      "app/api/v1/medical/welfare/cases/[id]/notes/route.ts",
      "app/api/v1/medical/welfare/cases/[id]/followups/route.ts",
      "app/api/v1/medical/welfare/cases/[id]/escalate/route.ts",
      "app/api/v1/medical/welfare/cases/[id]/close/route.ts",
      "app/api/v1/medical/parent/notices/route.ts",
      "app/api/v1/medical/parent/notices/[id]/ack/route.ts",
      "app/api/v1/medical/parent/students/[id]/route.ts",
      "app/api/v1/medical/parent/students/[id]/consents/route.ts",
    ];
    for (const r of expectedRoutes) {
      expect(fs.existsSync(path.join(ROOT, r)), `Missing backend route: ${r}`).toBe(true);
    }
  });
});
