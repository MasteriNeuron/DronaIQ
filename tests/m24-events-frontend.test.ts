import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildCsv,
  buildMonthGrid,
  escapeCsvCell,
  eventSpansDate,
  formatPaiseInr,
  friendlyEventsError,
  generateIdempotencyKey,
  isUuid,
  rupeesToPaise,
} from "../app/admin/(console)/events/_lib/api";

const ROOT = process.cwd();

describe("M24 Events & Activities Frontend Utilities & API Contracts", () => {
  it("formats paise to INR and converts rupee inputs to integer paise", () => {
    expect(formatPaiseInr(250000)).toBe("₹2,500.00");
    expect(formatPaiseInr(0)).toBe("₹0.00");
    expect(formatPaiseInr(undefined)).toBe("₹0.00");
    expect(rupeesToPaise("1,250.50")).toBe(125050);
    expect(rupeesToPaise(-10)).toBe(0);
    expect(rupeesToPaise("abc")).toBe(0);
  });

  it("generates bounded idempotency keys and validates UUIDs", () => {
    const key = generateIdempotencyKey("part");
    expect(key.length).toBeGreaterThanOrEqual(8);
    expect(key.length).toBeLessThanOrEqual(100);
    expect(key.startsWith("part-")).toBe(true);

    expect(isUuid("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
    expect(isUuid("invalid-uuid")).toBe(false);
  });

  it("maps M24 domain error codes and HTTP statuses cleanly", () => {
    expect(friendlyEventsError(409, "event_capacity_reached")).toContain("capacity");
    expect(friendlyEventsError(409, "guardian_consent_required")).toContain("consent");
    expect(friendlyEventsError(422, "event_eligibility_failed")).toContain("eligibility");
    expect(friendlyEventsError(503, "module_adapter_unavailable")).toContain("not configured");
    expect(friendlyEventsError(403, "forbidden")).toContain("permission");
    expect(friendlyEventsError(404, "not_found")).toContain("scope");
    expect(friendlyEventsError(409, "conflict")).toContain("Conflict");
  });

  it("builds a 42-cell calendar month grid and matches multi-day events accurately", () => {
    const grid = buildMonthGrid(2026, 11); // December 2026
    expect(grid).toHaveLength(42);
    expect(grid.some((c) => c.dateYmd === "2026-12-01" && c.inMonth)).toBe(true);
    expect(grid.some((c) => c.dateYmd === "2026-12-31" && c.inMonth)).toBe(true);

    const ev = { starts_on: "2026-12-10", ends_on: "2026-12-12" };
    expect(eventSpansDate(ev, "2026-12-09")).toBe(false);
    expect(eventSpansDate(ev, "2026-12-10")).toBe(true);
    expect(eventSpansDate(ev, "2026-12-11")).toBe(true);
    expect(eventSpansDate(ev, "2026-12-12")).toBe(true);
    expect(eventSpansDate(ev, "2026-12-13")).toBe(false);
  });

  it("neutralizes CSV formula injection characters", () => {
    expect(escapeCsvCell("=HYPERLINK(\"http://evil\")")).toBe('"\'=HYPERLINK(""http://evil"")"');
    expect(escapeCsvCell("+SUM(A1)")).toBe("'+SUM(A1)");
    expect(escapeCsvCell("-5")).toBe("'-5");
    expect(escapeCsvCell("@cmd")).toBe("'@cmd");
    expect(buildCsv(["A", "B"], [["=1+1", "ok"]])).toBe("A,B\r\n'=1+1,ok");
  });

  it("verifies all 7 M24 frontend screens and shared foundation files exist", () => {
    const expectedFiles = [
      "app/admin/(console)/events/layout.tsx",
      "app/admin/(console)/events/_styles/events.css",
      "app/admin/(console)/events/_lib/api.ts",
      "app/admin/(console)/events/_components/EventsUI.tsx",
      "app/admin/(console)/events/_components/EventsSubNav.tsx",
      "app/admin/(console)/events/page.tsx",
      "app/admin/(console)/events/EventsDashboardConsole.tsx",
      "app/admin/(console)/events/calendar/page.tsx",
      "app/admin/(console)/events/calendar/CalendarConsole.tsx",
      "app/admin/(console)/events/manage/page.tsx",
      "app/admin/(console)/events/manage/EventManageConsole.tsx",
      "app/admin/(console)/events/registrations/page.tsx",
      "app/admin/(console)/events/registrations/RegistrationsConsole.tsx",
      "app/admin/(console)/events/activities/page.tsx",
      "app/admin/(console)/events/activities/ActivitiesConsole.tsx",
      "app/admin/(console)/events/coordination/page.tsx",
      "app/admin/(console)/events/coordination/CoordinationConsole.tsx",
      "app/admin/(console)/events/reports/page.tsx",
      "app/admin/(console)/events/reports/ReportsConsole.tsx",
    ];
    for (const rel of expectedFiles) {
      expect(fs.existsSync(path.join(ROOT, rel)), `Missing file: ${rel}`).toBe(true);
    }
  });

  it("verifies every M24 API client endpoint maps 1-to-1 to a real backend route.ts", () => {
    const apiSource = fs.readFileSync(
      path.join(ROOT, "app/admin/(console)/events/_lib/api.ts"),
      "utf8",
    );
    const routeMatches = apiSource.matchAll(/\/api\/v1\/activities\/[a-z0-9\-/${}()A-Za-z_]+/g);
    const seen = new Set<string>();

    for (const match of routeMatches) {
      let raw = match[0].replace(/\$\{buildQuery\([^)]*\)\}/g, "");
      raw = raw.replace(/\$\{encodeURIComponent\(eventId\)\}/g, "[id]");
      raw = raw.replace(/\$\{encodeURIComponent\(houseId\)\}/g, "[id]");
      raw = raw.replace(/\$\{encodeURIComponent\(id\)\}/g, "[id]");
      raw = raw.replace(/\$\{encodeURIComponent\(participationId\)\}/g, "[participationId]");
      raw = raw.replace(/\$\{encodeURIComponent\(resourceId\)\}/g, "[resourceId]");
      seen.add(raw);
    }

    expect(seen.size).toBeGreaterThanOrEqual(22);
    for (const endpoint of seen) {
      const relRoute = path.join("app", endpoint.replace(/^\//, ""), "route.ts");
      expect(fs.existsSync(path.join(ROOT, relRoute)), `Missing backend route for ${endpoint} (${relRoute})`).toBe(true);
    }
  });
});
