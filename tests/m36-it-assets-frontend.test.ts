import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as schemas from "../lib/modules/it-assets/schemas";
import {
  IT_ASSET_TYPES,
  IT_DUTY_ROLES,
  ItApiError,
  cleanStrictPayload,
  deriveItCapabilities,
  formatLabel,
  formatShortId,
  makeItIdempotencyKey,
  type ItDuty,
} from "../app/admin/(console)/it-assets/_lib/api";


/** A page is a thin server guard (page.tsx) plus the interactive UI beside it (PageClient.tsx): the contract is read over both. */
const rf = (p: string, enc: BufferEncoding): string => {
  let s = fs.readFileSync(p, enc) as string;
  if (String(p).endsWith("page.tsx")) { const c = String(p).replace(/page\.tsx$/, "PageClient.tsx"); if (fs.existsSync(c)) s += "\n" + (fs.readFileSync(c, enc) as string); }
  return s;
};

const ROOT = path.resolve(__dirname, "..");
const FRONTEND_DIR = path.join(ROOT, "app", "admin", "(console)", "it-assets");
const API_DIR = path.join(ROOT, "app", "api", "v1", "it-assets");

const SAMPLE_UUID_1 = "11111111-1111-4111-8111-111111111111";
const SAMPLE_UUID_2 = "22222222-2222-4222-8222-222222222222";
const SAMPLE_UUID_3 = "33333333-3333-4333-8333-333333333333";

function makeDuty(role: ItDuty["role"], status = "active"): ItDuty {
  return {
    id: SAMPLE_UUID_1,
    user_id: SAMPLE_UUID_2,
    role,
    campus_id: null,
    status,
    expires_at: role === "external_technician" ? "2027-01-01T00:00:00Z" : null,
  };
}

describe("M36 IT Assets & Classroom Devices — Frontend Contract & Permission Suite", () => {
  describe("1. Complete 11-screen coverage & responsive design system", () => {
    const requiredFiles = [
      "it-assets.css",
      "layout.tsx",
      "page.tsx",
      "_lib/api.ts",
      "_components/ItAssetsUI.tsx",
      "_components/ItAssetsSubNav.tsx",
      "directory/page.tsx",
      "directory/[id]/page.tsx",
      "assignments/page.tsx",
      "classrooms/page.tsx",
      "repairs/page.tsx",
      "warranty/page.tsx",
      "software/page.tsx",
      "security/page.tsx",
      "audits/page.tsx",
      "reports/page.tsx",
    ];

    it("contains all 11 operational screens and shared M36 modules", () => {
      for (const rel of requiredFiles) {
        const full = path.join(FRONTEND_DIR, rel);
        expect(fs.existsSync(full), `Missing M36 frontend file: ${rel}`).toBe(true);
      }
    });

    it("enforces DronaIQ design tokens and responsive breakpoints in it-assets.css", () => {
      const css = rf(path.join(FRONTEND_DIR, "it-assets.css"), "utf8");
      expect(css.toUpperCase()).toContain("#10243D");
      expect(css.toUpperCase()).toContain("#0A2142");
      expect(css.toUpperCase()).toContain("#D2A64A");
      expect(css).toContain("Manrope");
      expect(css).toContain("Inter");
      expect(css).toMatch(/@media\s*\(max-width:\s*960px\)/);
      expect(css).toMatch(/@media\s*\(max-width:\s*640px\)/);
    });
  });

  describe("2. Backend API route & strict Zod schema alignment", () => {
    it("matches backend DUTY_ROLES and ASSET_TYPES enumerations exactly", () => {
      expect([...IT_DUTY_ROLES]).toEqual([...schemas.DUTY_ROLES]);
      expect([...IT_ASSET_TYPES]).toEqual([...schemas.ASSET_TYPES]);
    });

    it("maps every client endpoint to an existing M36 Next.js API route", () => {
      const expectedRouteFiles = [
        "duties/me/route.ts",
        "duties/route.ts",
        "duties/[id]/route.ts",
        "settings/route.ts",
        "dashboard/route.ts",
        "assets/route.ts",
        "assets/from-fixed-asset/[id]/route.ts",
        "assets/duplicates/route.ts",
        "assets/[id]/route.ts",
        "assets/[id]/corrections/route.ts",
        "assets/[id]/transition/route.ts",
        "assets/[id]/history/route.ts",
        "assets/[id]/inspections/route.ts",
        "assets/[id]/retire-request/route.ts",
        "assets/[id]/retire-decision/route.ts",
        "assets/[id]/dispose/route.ts",
        "assets/[id]/relocate/route.ts",
        "assignments/route.ts",
        "assignments/mine/route.ts",
        "assets/[id]/assign/route.ts",
        "assets/[id]/transfer/route.ts",
        "assignments/[id]/return/route.ts",
        "assignments/[id]/acknowledge/route.ts",
        "rooms/route.ts",
        "rooms/[id]/route.ts",
        "rooms/[id]/readiness/route.ts",
        "tickets/route.ts",
        "tickets/[id]/route.ts",
        "tickets/[id]/assign/route.ts",
        "tickets/[id]/progress/route.ts",
        "tickets/[id]/verify/route.ts",
        "tickets/[id]/close/route.ts",
        "tickets/[id]/notes/route.ts",
        "contracts/route.ts",
        "expiring/route.ts",
        "vendors/[id]/performance/route.ts",
        "vendors/[id]/reviews/route.ts",
        "software/route.ts",
        "licences/route.ts",
        "licences/[id]/installs/route.ts",
        "installs/[id]/route.ts",
        "assets/[id]/posture/route.ts",
        "incidents/route.ts",
        "assets/[id]/incidents/route.ts",
        "incidents/[id]/resolve/route.ts",
        "assets/[id]/revocations/route.ts",
        "revocations/[id]/decision/route.ts",
        "audits/route.ts",
        "audits/[id]/route.ts",
        "audits/[id]/open/route.ts",
        "audits/[id]/assign/route.ts",
        "audit-items/[id]/verify/route.ts",
        "audit-items/[id]/resolve/route.ts",
        "audits/[id]/submit/route.ts",
        "audits/[id]/approve/route.ts",
        "audits/[id]/close/route.ts",
        "documents/route.ts",
        "reports/route.ts",
        "audit-trail/route.ts",
      ];

      for (const rel of expectedRouteFiles) {
        expect(fs.existsSync(path.join(API_DIR, rel)), `Missing backend route: ${rel}`).toBe(true);
      }
    });

    it("cleanStrictPayload strips empty strings and undefined so strict Zod schemas pass", () => {
      const assetPayload = cleanStrictPayload({
        campus_id: SAMPLE_UUID_1,
        asset_tag: "LT-2026-001",
        name: "Dell Latitude 5440",
        type: "laptop",
        manufacturer: "",
        model: undefined,
        serial_no: "SN-998877",
        idempotency_key: makeItIdempotencyKey("asset"),
      });
      expect(schemas.assetCreate.safeParse(assetPayload).success).toBe(true);

      const assignPayload = cleanStrictPayload({
        kind: "staff",
        staff_id: SAMPLE_UUID_2,
        location_id: "",
        student_id: undefined,
        issue_condition: "good",
        idempotency_key: makeItIdempotencyKey("assign"),
      });
      expect(schemas.assign.safeParse(assignPayload).success).toBe(true);

      const transferPayload = cleanStrictPayload({
        kind: "room",
        location_id: SAMPLE_UUID_3,
        staff_id: "",
        reason: "Moved to Physics Lab 2 for term exams",
        return_condition: "good",
        idempotency_key: makeItIdempotencyKey("transfer"),
      });
      expect(schemas.transfer.safeParse(transferPayload).success).toBe(true);

      const ticketPayload = cleanStrictPayload({
        asset_id: SAMPLE_UUID_1,
        kind: "repair",
        priority: "high",
        title: "Projector lamp flickers on HDMI",
        description: "",
        idempotency_key: makeItIdempotencyKey("ticket"),
      });
      expect(schemas.ticketCreate.safeParse(ticketPayload).success).toBe(true);

      const auditPayload = cleanStrictPayload({
        campus_id: SAMPLE_UUID_1,
        name: "Annual Lab Audit",
        scope_type: "",
        due_on: "2027-03-31",
      });
      expect(schemas.auditCreate.safeParse(auditPayload).success).toBe(true);

      const verifyPayload = cleanStrictPayload({
        result: "verified",
        found_serial: "SN-998877",
        found_location_id: "",
        condition: "",
        note: "",
      });
      expect(schemas.auditVerify.safeParse(verifyPayload).success).toBe(true);

      const resolvePayload = cleanStrictPayload({
        resolution: "Confirmed device relocated to Smart Room B2",
      });
      expect(schemas.auditResolve.safeParse(resolvePayload).success).toBe(true);

      const dutyPayload = cleanStrictPayload({
        user_id: SAMPLE_UUID_2,
        role: "external_technician",
        campus_id: "",
        expires_at: "2027-01-15T12:00:00.000Z",
      });
      expect(schemas.dutyAssign.safeParse(dutyPayload).success).toBe(true);
    });

    it("makeItIdempotencyKey generates valid backend idempotency keys (8-100 chars)", () => {
      const k = makeItIdempotencyKey("assign");
      expect(k.length).toBeGreaterThanOrEqual(8);
      expect(k.length).toBeLessThanOrEqual(100);
      expect(k.startsWith("assign-")).toBe(true);
    });
  });

  describe("3. Duty-based permission derivation (zero implicit powers)", () => {
    it("grants zero IT operational capabilities when a user has no active IT duty", () => {
      const caps = deriveItCapabilities([]);
      expect(caps.hasAnyDuty).toBe(false);
      expect(caps.isItAdmin).toBe(false);
      expect(caps.canWriteAssets).toBe(false);
      expect(caps.canAssignToPeople).toBe(false);
      expect(caps.canManageRooms).toBe(false);
      expect(caps.canManageTickets).toBe(false);
      expect(caps.canWorkTickets).toBe(false);
      expect(caps.canViewContracts).toBe(false);
      expect(caps.canViewSoftware).toBe(false);
      expect(caps.canViewSecurity).toBe(false);
      expect(caps.canManageAudits).toBe(false);
      expect(caps.canApproveAudits).toBe(false);
      expect(caps.canViewReports).toBe(false);
      expect(caps.canViewAuditTrail).toBe(false);
    });

    it("ignores ended or inactive duties", () => {
      const caps = deriveItCapabilities([makeDuty("it_admin", "ended")]);
      expect(caps.hasAnyDuty).toBe(false);
      expect(caps.isItAdmin).toBe(false);
      expect(caps.canViewAuditTrail).toBe(false);
    });

    it("scopes external_technician strictly to working assigned tickets", () => {
      const caps = deriveItCapabilities([makeDuty("external_technician")]);
      expect(caps.hasAnyDuty).toBe(true);
      expect(caps.canWorkTickets).toBe(true);
      expect(caps.canManageTickets).toBe(false);
      expect(caps.canVerifyRepairs).toBe(false);
      expect(caps.canViewSecurity).toBe(false);
      expect(caps.canEditPosture).toBe(false);
      expect(caps.canViewReports).toBe(false);
      expect(caps.canViewAuditTrail).toBe(false);
    });

    it("restricts audit trail strictly to it_admin and auditor", () => {
      expect(deriveItCapabilities([makeDuty("it_admin")]).canViewAuditTrail).toBe(true);
      expect(deriveItCapabilities([makeDuty("auditor")]).canViewAuditTrail).toBe(true);
      expect(deriveItCapabilities([makeDuty("campus_it_admin")]).canViewAuditTrail).toBe(false);
      expect(deriveItCapabilities([makeDuty("asset_manager")]).canViewAuditTrail).toBe(false);
      expect(deriveItCapabilities([makeDuty("finance_viewer")]).canViewAuditTrail).toBe(false);
    });

    it("restricts retirement approval, disposal, audit approval, and restriction lift to it_admin / campus_it_admin", () => {
      const manager = deriveItCapabilities([makeDuty("asset_manager")]);
      expect(manager.canWriteAssets).toBe(true);
      expect(manager.canManageAudits).toBe(true);
      expect(manager.canRetireApproveOrDispose).toBe(false);
      expect(manager.canApproveAudits).toBe(false);
      expect(manager.canLiftRestrictionOrRevoke).toBe(false);

      const campusAdmin = deriveItCapabilities([makeDuty("campus_it_admin")]);
      expect(campusAdmin.canRetireApproveOrDispose).toBe(true);
      expect(campusAdmin.canApproveAudits).toBe(true);
      expect(campusAdmin.canLiftRestrictionOrRevoke).toBe(true);
    });

    it("scopes classroom_coordinator to rooms and room assignments only", () => {
      const cc = deriveItCapabilities([makeDuty("classroom_coordinator")]);
      expect(cc.canManageRooms).toBe(true);
      expect(cc.canAssignToRooms).toBe(true);
      expect(cc.canCheckReadiness).toBe(true);
      expect(cc.canAssignToPeople).toBe(false);
      expect(cc.canWriteAssets).toBe(false);
      expect(cc.canViewReports).toBe(false);
    });
  });

  describe("4. Security, secret-hygiene & maker-checker UI guarantees", () => {
    it("never asks for or displays raw licence keys, passwords, or unlock codes in software or security screens", () => {
      const softwareSrc = rf(path.join(FRONTEND_DIR, "software", "page.tsx"), "utf8");
      const securitySrc = rf(path.join(FRONTEND_DIR, "security", "page.tsx"), "utf8");
      const uiSrc = rf(path.join(FRONTEND_DIR, "_components", "ItAssetsUI.tsx"), "utf8");

      expect(softwareSrc).toContain("has_secret_ref");
      expect(softwareSrc).not.toMatch(/name=["'](licence_key|license_key|password|unlock_code)["']/i);
      expect(securitySrc).not.toMatch(/name=["'](password|unlock_code|secret_value)["']/i);
      expect(securitySrc).toContain("manual");
      expect(securitySrc).toContain("provider");

      // Wipe status "not_confirmed" must never be rendered with success styling
      expect(uiSrc).toMatch(/status === "not_confirmed"[\s\S]*?itm-pill-danger/);
    });

    it("surfaces clear maker-checker and integration boundary notices in audits and reports", () => {
      const auditsSrc = rf(path.join(FRONTEND_DIR, "audits", "page.tsx"), "utf8");
      const reportsSrc = rf(path.join(FRONTEND_DIR, "reports", "page.tsx"), "utf8");

      expect(auditsSrc).toContain("Separation of duties");
      expect(reportsSrc).toContain("M17");
      expect(reportsSrc).toContain("M30");
      expect(reportsSrc).toContain("M29");
      expect(reportsSrc).toContain("no public QR route");
    });

    it("preserves error status and message in ItApiError and formats labels/IDs safely", () => {
      const err = new ItApiError("Not permitted", 403, "FORBIDDEN");
      expect(err.status).toBe(403);
      expect(err.code).toBe("FORBIDDEN");
      expect(formatLabel("serial_mismatch")).toBe("Serial Mismatch");
      expect(formatLabel(null)).toBe("—");
      expect(formatShortId(SAMPLE_UUID_1)).toBe("11111111…");
      expect(formatShortId(null)).toBe("—");
    });
  });
});
