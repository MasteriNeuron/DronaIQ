import { describe, expect, it } from "vitest";
import {
  buildAssetAlerts,
  calculateSlmDepreciation,
  calculateWdvDepreciation,
  canRequestDisposal,
  evaluateExpiryRadar,
  validateDisposalApproval,
} from "@/lib/modules/assets/engine";

describe("assets engine", () => {
  it("computes SLM depreciation in integer paise and floors cleanly at 0", () => {
    // ₹1,000.00 = 100_000 paise, 15% (1500 bps) per year for 3 years -> 45_000 dep, 55_000 book
    const year3 = calculateSlmDepreciation({
      purchaseCostPaise: 100_000,
      depreciationRateBps: 1500,
      yearsElapsed: 3,
    });
    expect(year3.accumulated_depreciation_paise).toBe(45_000);
    expect(year3.book_value_paise).toBe(55_000);
    expect(Number.isInteger(year3.book_value_paise)).toBe(true);

    // Over 10 years at 15% = 150%, must floor cleanly at 0
    const year10 = calculateSlmDepreciation({
      purchaseCostPaise: 100_000,
      depreciationRateBps: 1500,
      yearsElapsed: 10,
    });
    expect(year10.accumulated_depreciation_paise).toBe(100_000);
    expect(year10.book_value_paise).toBe(0);
  });

  it("computes WDV depreciation in integer paise and floors cleanly at 0", () => {
    // 100_000 paise at 20% (2000 bps):
    // Year 1: 100_000 - 20_000 = 80_000
    // Year 2: 80_000 - 16_000 = 64_000
    const year2 = calculateWdvDepreciation({
      purchaseCostPaise: 100_000,
      depreciationRateBps: 2000,
      yearsElapsed: 2,
    });
    expect(year2.book_value_paise).toBe(64_000);
    expect(year2.accumulated_depreciation_paise).toBe(36_000);
    expect(Number.isInteger(year2.book_value_paise)).toBe(true);

    // 100% rate over 5 years floors cleanly at 0
    const fullDep = calculateWdvDepreciation({
      purchaseCostPaise: 50_000,
      depreciationRateBps: 10_000,
      yearsElapsed: 5,
    });
    expect(fullDep.book_value_paise).toBe(0);
    expect(fullDep.accumulated_depreciation_paise).toBe(50_000);
  });

  it("evaluates warranty and AMC 30-day expiry radar accurately", () => {
    const asOf = new Date("2026-11-29T10:00:00Z");

    expect(evaluateExpiryRadar("2026-11-20", asOf, 30)).toEqual({
      state: "expired",
      days_remaining: -9,
    });
    expect(evaluateExpiryRadar("2026-12-15", asOf, 30)).toEqual({
      state: "expiring_within_30_days",
      days_remaining: 16,
    });
    expect(evaluateExpiryRadar("2026-12-29", asOf, 30)).toEqual({
      state: "expiring_within_30_days",
      days_remaining: 30,
    });
    expect(evaluateExpiryRadar("2027-03-01", asOf, 30).state).toBe("ok");
    expect(evaluateExpiryRadar(null, asOf, 30)).toEqual({
      state: "none",
      days_remaining: null,
    });

    const summary = buildAssetAlerts({
      asOf,
      assets: [
        {
          id: "ast-1",
          asset_tag: "AST/LAB/001",
          name: "Smartboard 75in",
          status: "active",
          warranty_expires_on: "2026-12-10",
          amc_expires_on: "2026-11-15",
        },
        {
          id: "ast-2",
          asset_tag: "AST/IT/002",
          name: "Old Projector",
          status: "disposal_pending",
          warranty_expires_on: "2025-01-01",
          amc_expires_on: null,
        },
        {
          id: "ast-3",
          asset_tag: "AST/OLD/003",
          name: "Disposed Printer",
          status: "disposed",
          warranty_expires_on: "2025-01-01",
          amc_expires_on: null,
        },
      ],
      maintenanceLogs: [
        {
          id: "m-1",
          asset_id: "ast-1",
          maintenance_type: "repair",
          status: "open",
          reported_on: "2026-11-28",
        },
        {
          id: "m-2",
          asset_id: "ast-1",
          maintenance_type: "preventive",
          status: "completed",
          reported_on: "2026-10-01",
        },
      ],
    });

    expect(summary.warranty_alerts).toHaveLength(2);
    expect(summary.amc_alerts).toHaveLength(1);
    expect(summary.pending_disposals.map((a) => a.id)).toEqual(["ast-2"]);
    expect(summary.open_maintenance.map((m) => m.id)).toEqual(["m-1"]);
  });

  it("enforces 2-step principal disposal approval guard", () => {
    expect(canRequestDisposal("active").ok).toBe(true);
    expect(canRequestDisposal("under_maintenance").ok).toBe(true);
    expect(canRequestDisposal("disposal_pending").ok).toBe(false);
    expect(canRequestDisposal("disposed").ok).toBe(false);

    // Non-principal blocked
    const staffTry = validateDisposalApproval({
      currentStatus: "disposal_pending",
      actorRole: "admin_staff",
      disposalReason: "Irreparable motherboard burn",
    });
    expect(staffTry).toMatchObject({ ok: false, statusCode: 403 });

    // Skipping request-disposal blocked (active -> disposed directly not allowed)
    const skipStep = validateDisposalApproval({
      currentStatus: "active",
      actorRole: "principal",
      disposalReason: "Irreparable motherboard burn",
    });
    expect(skipStep).toMatchObject({ ok: false, statusCode: 409 });

    // Missing/short reason blocked
    const noReason = validateDisposalApproval({
      currentStatus: "disposal_pending",
      actorRole: "principal",
      disposalReason: "old",
    });
    expect(noReason).toMatchObject({ ok: false, statusCode: 422 });

    // Principal approving a pending disposal with valid reason succeeds
    expect(
      validateDisposalApproval({
        currentStatus: "disposal_pending",
        actorRole: "principal",
        disposalReason: "Obsolete hardware beyond repair",
      }),
    ).toEqual({ ok: true });
  });
});
