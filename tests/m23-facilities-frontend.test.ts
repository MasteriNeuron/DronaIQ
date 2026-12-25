import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  availableTransitionsFor,
  buildCsv,
  canApproveWorkOrder,
  canAssignWorkOrder,
  escapeCsvCell,
  formatPaiseInr,
  friendlyFacilitiesError,
  generateIdempotencyKey,
  isUuid,
  rupeesToPaise,
} from "../app/admin/(console)/facilities/_lib/api";

const ROOT = process.cwd();

describe("M23 Facilities & Maintenance Frontend Utilities & Contracts", () => {
  it("formats paise to INR and parses rupees to integer paise accurately", () => {
    expect(formatPaiseInr(1000000)).toBe("₹10,000.00");
    expect(formatPaiseInr(0)).toBe("₹0.00");
    expect(formatPaiseInr(null)).toBe("₹0.00");
    expect(rupeesToPaise("12,345.67")).toBe(1234567);
    expect(rupeesToPaise(-50)).toBe(0);
    expect(rupeesToPaise("invalid")).toBe(0);
  });

  it("generates bounded idempotency keys and validates UUIDs", () => {
    const key = generateIdempotencyKey("req");
    expect(key.length).toBeGreaterThanOrEqual(8);
    expect(key.length).toBeLessThanOrEqual(100);
    expect(key.startsWith("req-")).toBe(true);

    expect(isUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
  });

  it("maps 403/404/409/422/429 HTTP statuses to role-safe friendly messages", () => {
    expect(friendlyFacilitiesError(403, "forbidden")).toContain("permission");
    expect(friendlyFacilitiesError(404, "not_found")).toContain("scope");
    expect(friendlyFacilitiesError(409, "conflict")).toContain("Conflict");
    expect(friendlyFacilitiesError(422, "validation_error")).toContain("required fields");
    expect(friendlyFacilitiesError(429, "rate_limited")).toContain("Too many requests");
  });

  it("enforces role-scoped work order permissions and transitions", () => {
    expect(canApproveWorkOrder("full", "pending_approval")).toBe(true);
    expect(canApproveWorkOrder("work", "pending_approval")).toBe(false);
    expect(canApproveWorkOrder("contractor", "pending_approval")).toBe(false);

    expect(canAssignWorkOrder("full", "approved")).toBe(true);
    expect(canAssignWorkOrder("contractor", "approved")).toBe(false);

    expect(availableTransitionsFor("own", "in_progress")).toEqual([]);
    expect(availableTransitionsFor("contractor", "assigned")).toEqual(["start"]);
    expect(availableTransitionsFor("work", "in_progress")).toEqual(["hold", "complete"]);
    expect(availableTransitionsFor("full", "completed")).toEqual(["close", "reopen", "cancel"]);
  });

  it("neutralizes spreadsheet formula injection in CSV exports", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+1+2")).toBe("'+1+2");
    expect(escapeCsvCell("-10")).toBe("'-10");
    expect(escapeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell('Lab, "A"')).toBe('"Lab, ""A"""');

    const csv = buildCsv(["Col1", "Col2"], [["=1+1", "Normal"]]);
    expect(csv).toBe("Col1,Col2\r\n'=1+1,Normal");
  });

  it("verifies all 8 M23 frontend pages and shared files exist", () => {
    const expectedFiles = [
      "app/admin/(console)/facilities/layout.tsx",
      "app/admin/(console)/facilities/page.tsx",
      "app/admin/(console)/facilities/FacilitiesDashboardConsole.tsx",
      "app/admin/(console)/facilities/directory/page.tsx",
      "app/admin/(console)/facilities/directory/DirectoryConsole.tsx",
      "app/admin/(console)/facilities/requests/page.tsx",
      "app/admin/(console)/facilities/requests/RequestsConsole.tsx",
      "app/admin/(console)/facilities/work-orders/page.tsx",
      "app/admin/(console)/facilities/work-orders/WorkOrdersConsole.tsx",
      "app/admin/(console)/facilities/preventive/page.tsx",
      "app/admin/(console)/facilities/preventive/PreventiveConsole.tsx",
      "app/admin/(console)/facilities/emergencies/page.tsx",
      "app/admin/(console)/facilities/emergencies/EmergenciesConsole.tsx",
      "app/admin/(console)/facilities/costs/page.tsx",
      "app/admin/(console)/facilities/costs/CostsAndPartsConsole.tsx",
      "app/admin/(console)/facilities/reports/page.tsx",
      "app/admin/(console)/facilities/reports/ReportsAndAuditConsole.tsx",
      "app/admin/(console)/facilities/_lib/api.ts",
      "app/admin/(console)/facilities/_styles/facilities.css",
      "app/admin/(console)/facilities/_components/FacilitiesUI.tsx",
      "app/admin/(console)/facilities/_components/FacilitiesSubNav.tsx",
    ];
    for (const rel of expectedFiles) {
      expect(fs.existsSync(path.join(ROOT, rel)), `Missing file: ${rel}`).toBe(true);
    }
  });

  it("verifies every M23 API client endpoint maps to an existing backend route.ts", () => {
    const apiSource = fs.readFileSync(
      path.join(ROOT, "app/admin/(console)/facilities/_lib/api.ts"),
      "utf8",
    );
    const routeMatches = apiSource.matchAll(/\/api\/v1\/facilities\/[a-z0-9\-/${}()A-Za-z_]+/g);
    const seen = new Set<string>();

    for (const match of routeMatches) {
      const raw = match[0]
        .replace(/\$\{buildQuery\([^)]*\)\}/g, "")
        .replace(/\$\{encodeURIComponent\([^)]*\)\}/g, "[id]");
      seen.add(raw);
    }

    expect(seen.size).toBeGreaterThanOrEqual(40);
    for (const endpoint of seen) {
      const relRoute = path.join("app", endpoint.replace(/^\//, ""), "route.ts");
      expect(fs.existsSync(path.join(ROOT, relRoute)), `Missing backend route for ${endpoint} (${relRoute})`).toBe(true);
    }
  });
});
