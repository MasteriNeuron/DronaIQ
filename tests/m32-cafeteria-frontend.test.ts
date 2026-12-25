import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  CafeteriaApiError,
  REPORT_KINDS,
  computePosCartTotals,
  formatPaise,
  hasCapability,
  isValidUpiReference,
  makeIdempotencyKey,
  mapCafeteriaError,
  mapEligibilityReason,
  parseRupeesToPaise,
  sanitizeCsvCell,
  toFormulaSafeCsv,
} from "../app/admin/(console)/cafeteria/_lib/api";

const ROOT = process.cwd();
const CAF_DIR = path.join(ROOT, "app", "admin", "(console)", "cafeteria");
const API_DIR = path.join(ROOT, "app", "api", "v1", "cafeteria");

function collectFiles(dir: string, predicate: (f: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, predicate));
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

describe("M32 Cafeteria / Mess & POS Frontend — Structure & Contract Wiring", () => {
  it("contains all 10 required screens and foundation files (25 files)", () => {
    const requiredFiles = [
      "layout.tsx",
      "_styles/cafeteria.css",
      "_lib/api.ts",
      "_components/CafeteriaUI.tsx",
      "_components/CafeteriaSubNav.tsx",
      "page.tsx",
      "CafeteriaDashboardConsole.tsx",
      "setup/page.tsx",
      "setup/SetupConsole.tsx",
      "menus/page.tsx",
      "menus/MenusConsole.tsx",
      "kitchen/page.tsx",
      "kitchen/KitchenConsole.tsx",
      "meal-plans/page.tsx",
      "meal-plans/MealPlansConsole.tsx",
      "issuance/page.tsx",
      "issuance/IssuanceConsole.tsx",
      "pos/page.tsx",
      "pos/PosConsole.tsx",
      "orders/page.tsx",
      "orders/OrdersReconciliationConsole.tsx",
      "inventory/page.tsx",
      "inventory/InventoryCoordinationConsole.tsx",
      "reports/page.tsx",
      "reports/ReportsAuditConsole.tsx",
    ];
    for (const rel of requiredFiles) {
      expect(fs.existsSync(path.join(CAF_DIR, rel)), `Missing ${rel}`).toBe(true);
    }
  });

  it("wires all 63 backend /api/v1/cafeteria route files in _lib/api.ts", () => {
    const routeFiles = collectFiles(API_DIR, (f) => f.endsWith("route.ts"));
    expect(routeFiles.length).toBe(63);

    const apiSource = fs.readFileSync(path.join(CAF_DIR, "_lib", "api.ts"), "utf8");
    for (const rf of routeFiles) {
      const routePath = rf
        .replace(path.join(ROOT, "app"), "")
        .replace(/\\route\.ts$|\/route\.ts$/, "")
        .replace(/\\/g, "/");
      // Convert Next.js dynamic segments [id], [kind], [docId] to a regex matching template literal interpolations
      const patternStr = routePath
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\\\[[^\]]+\\\]/g, "\\$\\{encodeURIComponent\\([^)]+\\)\\}");
      const regex = new RegExp(patternStr);
      expect(regex.test(apiSource), `Unwired backend route: ${routePath}`).toBe(true);
    }
  });

  it("never exposes /api/cron/cafeteria or M22 medical endpoints", () => {
    const frontendFiles = collectFiles(CAF_DIR, (f) => f.endsWith(".ts") || f.endsWith(".tsx"));
    for (const file of frontendFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toContain("/api/cron/cafeteria");
      expect(content).not.toContain("/api/v1/medical");
    }
  });

  it("includes all 12 official report kinds", () => {
    expect(REPORT_KINDS).toEqual([
      "sales",
      "popular_items",
      "entitlement_utilisation",
      "hostel_mess",
      "customer_mix",
      "production",
      "waste",
      "ingredient_consumption",
      "food_cost_margin",
      "shifts",
      "refunds_voids",
      "campus_performance",
    ]);
  });
});

describe("M32 Cafeteria — POS Cart Math, Currency & Validation", () => {
  it("computes tax-inclusive and tax-exclusive POS totals with proportional discount remainder", () => {
    // 2 items: ₹100.00 (10000 paise, 5% excl) + ₹50.00 (5000 paise, 5% incl), 10% discount (1000 bps)
    const calc = computePosCartTotals(
      [
        { variant_id: "v1", unit_price_paise: 10000, qty: 1, tax_bps: 500, tax_inclusive: false },
        { variant_id: "v2", unit_price_paise: 5000, qty: 1, tax_bps: 500, tax_inclusive: true },
      ],
      { discount_bps: 1000 },
    );

    expect(calc.gross_paise).toBe(15000);
    expect(calc.discount_paise).toBe(1500);
    // Line 1: gross 10000, discount 1000 -> 9000, tax 5% excl = 450, total = 9450
    expect(calc.lines[0]?.discount_paise).toBe(1000);
    expect(calc.lines[0]?.tax_paise).toBe(450);
    expect(calc.lines[0]?.total_paise).toBe(9450);
    // Line 2: gross 5000, discount 500 -> 4500, tax 5% incl = round(4500*500/10500) = 214, total = 4500
    expect(calc.lines[1]?.discount_paise).toBe(500);
    expect(calc.lines[1]?.tax_paise).toBe(214);
    expect(calc.lines[1]?.total_paise).toBe(4500);
    expect(calc.tax_paise).toBe(664);
    expect(calc.total_paise).toBe(13950);
  });

  it("caps flat paise discounts at gross total and ignores zero-qty lines", () => {
    const calc = computePosCartTotals(
      [
        { variant_id: "v1", unit_price_paise: 2500, qty: 2, tax_bps: 0, tax_inclusive: true },
        { variant_id: "v2", unit_price_paise: 1000, qty: 0, tax_bps: 500, tax_inclusive: false },
      ],
      { discount_paise: 99999 },
    );
    expect(calc.gross_paise).toBe(5000);
    expect(calc.discount_paise).toBe(5000);
    expect(calc.total_paise).toBe(0);
    expect(calc.lines.length).toBe(1);
  });

  it("formats and parses INR paise accurately", () => {
    expect(formatPaise(12550)).toBe("₹125.50");
    expect(formatPaise(-500)).toBe("-₹5.00");
    expect(formatPaise(0)).toBe("₹0.00");
    expect(parseRupeesToPaise("125.50")).toBe(12550);
    expect(parseRupeesToPaise("₹1,200.25")).toBe(120025);
    expect(parseRupeesToPaise("-50")).toBe(0);
  });

  it("validates manual UPI references against backend regex /^[A-Za-z0-9-]{4,40}$/", () => {
    expect(isValidUpiReference("UTR-1234567890")).toBe(true);
    expect(isValidUpiReference("abc")).toBe(false);
    expect(isValidUpiReference("BAD REF WITH SPACES")).toBe(false);
    expect(isValidUpiReference("A".repeat(41))).toBe(false);
  });

  it("generates unique idempotency keys within 8–100 chars", () => {
    const k1 = makeIdempotencyKey("order");
    const k2 = makeIdempotencyKey("order");
    expect(k1).not.toBe(k2);
    expect(k1.length).toBeGreaterThanOrEqual(8);
    expect(k1.length).toBeLessThanOrEqual(100);
  });
});

describe("M32 Cafeteria — Capabilities, Eligibility, Separation of Duties & CSV Safety", () => {
  it("evaluates my_capabilities with manage super-capability", () => {
    expect(hasCapability(["pos"], "pos")).toBe(true);
    expect(hasCapability(["pos"], "approve")).toBe(false);
    expect(hasCapability(["manage"], "approve")).toBe(true);
    expect(hasCapability([], "view")).toBe(false);
  });

  it("maps all 14 not_eligible reasons into clear plain-English guidance", () => {
    const reasons = [
      "no_plan",
      "suspended",
      "expired",
      "window_not_in_plan",
      "day_not_in_plan",
      "window_closed",
      "closed_today",
      "already_issued",
      "not_resident",
      "away",
      "hostel_unavailable",
      "plan_retired",
      "window_not_today",
      "facility_not_active",
    ];
    for (const r of reasons) {
      const msg = mapEligibilityReason(`not_eligible:${r}`);
      expect(msg.length).toBeGreaterThan(15);
      expect(msg).not.toContain("not_eligible:");
    }
  });

  it("maps separation-of-duties 403 and optimistic-locking 409 errors clearly", () => {
    expect(mapCafeteriaError(new CafeteriaApiError(403, "forbidden", "discount_over_limit"))).toContain(
      "cashier discount limit",
    );
    expect(mapCafeteriaError(new CafeteriaApiError(403, "forbidden", "self_decision"))).toContain(
      "Separation of duties",
    );
    expect(mapCafeteriaError(new CafeteriaApiError(403, "forbidden", "void_needs_manager"))).toContain(
      "manager",
    );
    expect(mapCafeteriaError(new CafeteriaApiError(403, "forbidden", "exception_meal_needs_manager"))).toContain(
      "exception meal",
    );
    expect(mapCafeteriaError(new CafeteriaApiError(409, "conflict", "version_conflict"))).toContain(
      "modified by another user",
    );
  });

  it("neutralizes spreadsheet formula injection in CSV exports", () => {
    expect(sanitizeCsvCell("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(sanitizeCsvCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("-10+20")).toBe("'-10+20");
    expect(sanitizeCsvCell("@HYPERLINK")).toBe("'@HYPERLINK");
    const csv = toFormulaSafeCsv(["Name", "Formula"], [["Normal, Inc", "=1+1"]]);
    expect(csv).toBe('Name,Formula\n"Normal, Inc",\'=1+1');
  });
});
