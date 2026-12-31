import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCsv,
  csvEscape,
  describeHostelError,
  generateIdempotencyKey,
  hasHostelCap,
  HostelApiError,
  type HostelRecord,
  isValidIndianMobile,
  isValidUuid,
  isValidWelfareRef,
  occupancyPct,
  statusTone,
} from "../app/admin/(console)/hostel/_lib/api";

const ROOT = process.cwd();
const HOSTEL_DIR = path.join(ROOT, "app", "admin", "(console)", "hostel");
const API_DIR = path.join(ROOT, "app", "api", "v1", "hostel");

function collectRouteFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectRouteFiles(full, acc);
    else if (entry.name === "route.ts") acc.push(full);
  }
  return acc;
}

describe("M31 Hostel & Boarding Frontend Contract", () => {
  it("contains all 9 required operational screens and shared foundation files", () => {
    const required = [
      "layout.tsx",
      "_styles/hostel.css",
      "_lib/api.ts",
      "_components/HostelUI.tsx",
      "_components/HostelSubNav.tsx",
      "page.tsx",
      "HostelDashboardConsole.tsx",
      "structure/page.tsx",
      "structure/StructureConsole.tsx",
      "applications/page.tsx",
      "applications/ApplicationsConsole.tsx",
      "allocations/page.tsx",
      "allocations/AllocationsConsole.tsx",
      "leave/page.tsx",
      "leave/LeaveConsole.tsx",
      "attendance/page.tsx",
      "attendance/AttendanceConsole.tsx",
      "incidents/page.tsx",
      "incidents/IncidentsVisitorsConsole.tsx",
      "operations/page.tsx",
      "operations/OperationsConsole.tsx",
      "reports/page.tsx",
      "reports/ReportsAuditConsole.tsx",
    ];
    for (const rel of required) {
      expect(fs.existsSync(path.join(HOSTEL_DIR, rel)), `Missing ${rel}`).toBe(true);
    }
  });

  it("wires all 50 backend /api/v1/hostel route files and never exposes /api/cron/hostel", () => {
    const apiSource = fs.readFileSync(path.join(HOSTEL_DIR, "_lib", "api.ts"), "utf8");
    const routeFiles = collectRouteFiles(API_DIR);
    expect(routeFiles.length).toBe(50);

    for (const file of routeFiles) {
      const rel = path.relative(API_DIR, path.dirname(file)).replace(/\\/g, "/");
      const pattern = `/api/v1/hostel/${rel}`.replace(/\[[^\]]+\]/g, "${");
      const segments = pattern.split("${");
      for (const seg of segments) {
        if (seg.length > 0) {
          expect(apiSource.includes(seg), `Missing route segment ${seg} for ${rel}`).toBe(true);
        }
      }
    }

    expect(apiSource).not.toContain("/api/cron/hostel");
  });

  it("enforces role capabilities via my_access", () => {
    const hostel: HostelRecord = {
      id: "00000000-0000-0000-0000-000000000001",
      campus_id: null,
      code: "BH-01",
      name: "Aravalli Hostel",
      kind: "boys",
      status: "active",
      settings: {},
      version: 1,
      my_access: ["operate", "view"],
    };
    expect(hasHostelCap(hostel, "view")).toBe(true);
    expect(hasHostelCap(hostel, "operate")).toBe(true);
    expect(hasHostelCap(hostel, "incident")).toBe(false);
    expect(hasHostelCap(hostel, "decide")).toBe(false);
    expect(hasHostelCap(hostel, "manage")).toBe(false);
    expect(hasHostelCap(null, "view")).toBe(false);
  });

  it("maps maker-checker 403 self_decision and 409 version conflict clearly", () => {
    const selfErr = new HostelApiError(403, "forbidden", "self_decision");
    expect(selfErr.isSelfDecision).toBe(true);
    expect(describeHostelError(selfErr)).toContain("Maker-checker restriction");

    const verErr = new HostelApiError(409, "conflict", "the hostel changed; reload it");
    expect(verErr.isVersionConflict).toBe(true);
    expect(describeHostelError(verErr)).toContain("Reload the latest version");
  });

  it("validates UUIDs, Indian +91 mobile numbers, M22 welfare refs, and idempotency keys", () => {
    expect(isValidUuid("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);

    expect(isValidIndianMobile("+919876543210")).toBe(true);
    expect(isValidIndianMobile("+915123456789")).toBe(false);
    expect(isValidIndianMobile("9876543210")).toBe(false);

    expect(isValidWelfareRef("m22:incident:123e4567-e89b-12d3-a456-426614174000")).toBe(true);
    expect(isValidWelfareRef("m22:health:123")).toBe(false);

    const k1 = generateIdempotencyKey("hst-app");
    const k2 = generateIdempotencyKey("hst-app");
    expect(k1.length).toBeGreaterThanOrEqual(8);
    expect(k1.length).toBeLessThanOrEqual(100);
    expect(k1).not.toBe(k2);
  });

  it("computes occupancy percentage and semantic status tones safely", () => {
    expect(
      occupancyPct({
        beds_total: 40,
        occupied: 30,
        reserved: 5,
        vacant: 5,
        upcoming: 0,
        waitlisted: 2,
      }),
    ).toBe(75);
    expect(occupancyPct(null)).toBe(0);
    expect(statusTone("missing")).toBe("danger");
    expect(statusTone("checked_in")).toBe("ok");
    expect(statusTone("waitlisted")).toBe("warn");
  });

  it("neutralizes spreadsheet formula injection in CSV exports", () => {
    expect(csvEscape("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(csvEscape("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(csvEscape("-1+1")).toBe("'-1+1");
    expect(csvEscape("@risk")).toBe("'@risk");
    expect(csvEscape('Hello, "World"')).toBe('"Hello, ""World"""');

    const csv = buildCsv(["Name", "Formula"], [["Aarav", "=1+1"]]);
    expect(csv).toBe("Name,Formula\r\nAarav,'=1+1");
  });
});
