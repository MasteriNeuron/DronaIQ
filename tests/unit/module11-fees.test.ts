import { describe, expect, it, vi } from "vitest";
import {
  assertNoCardCredentials,
  computeAgingBuckets,
  computeConcessionPaise,
  computeLateFeePaise,
  computeSiblingDiscountPaise,
  planFifoAllocation,
  sha256Hex,
  validateInstallmentSchedule,
  verifyReceiptHashConstantTime,
} from "@/lib/modules/fees/engine";
import { FEE_EVENT_TYPES } from "@/lib/modules/fees/events";
import { buildHandlers } from "@/core/events/handlers";
import { can } from "@/lib/auth/rbac";

describe("Module 11 — pure calculation & integrity engine", () => {
  it("validates installment schedules match structure total without duplicates", () => {
    expect(
      validateInstallmentSchedule(100_000, [
        { installment_no: 1, amount_paise: 60_000, due_date: "2026-04-10" },
        { installment_no: 2, amount_paise: 40_000, due_date: "2026-07-10" },
      ]).valid,
    ).toBe(true);
    expect(
      validateInstallmentSchedule(100_000, [
        { installment_no: 1, amount_paise: 50_000, due_date: "2026-04-10" },
        { installment_no: 1, amount_paise: 50_000, due_date: "2026-07-10" },
      ]).valid,
    ).toBe(false);
    expect(
      validateInstallmentSchedule(100_000, [
        { installment_no: 1, amount_paise: 50_000, due_date: "2026-04-10" },
      ]).valid,
    ).toBe(false);
  });

  it("computes concessions, caps, and sibling discounts in integer paise", () => {
    expect(computeConcessionPaise(100_000, { calc_mode: "bps", value: 1500 })).toBe(15_000);
    expect(computeConcessionPaise(100_000, { calc_mode: "bps", value: 5000, max_cap_paise: 20_000 })).toBe(20_000);
    expect(computeConcessionPaise(10_000, { calc_mode: "fixed_paise", value: 50_000 })).toBe(10_000);

    expect(computeSiblingDiscountPaise(100_000, 1, { second_child_bps: 500, third_plus_bps: 1000 })).toBe(0);
    expect(computeSiblingDiscountPaise(100_000, 2, { second_child_bps: 500, third_plus_bps: 1000 })).toBe(5_000);
    expect(computeSiblingDiscountPaise(100_000, 4, { second_child_bps: 500, third_plus_bps: 1000 })).toBe(10_000);
  });

  it("computes late fees with grace period and caps", () => {
    expect(computeLateFeePaise("2026-04-10", "2026-04-12", { type: "flat", amount_paise: 5000, grace_days: 3 })).toBe(0);
    expect(computeLateFeePaise("2026-04-10", "2026-04-14", { type: "flat", amount_paise: 5000, grace_days: 3 })).toBe(5000);
    expect(computeLateFeePaise("2026-04-10", "2026-04-20", { type: "per_day", amount_paise: 1000, grace_days: 2, cap_paise: 5000 })).toBe(5000);
    expect(computeLateFeePaise("2026-04-10", "2026-04-15", { type: "per_day", amount_paise: 1000, grace_days: 2, cap_paise: 10_000 })).toBe(3000);
  });

  it("allocates payments FIFO, prioritizes target invoice when requested, and tracks advance credit", () => {
    const invs = [
      { id: "inv-2", due_date: "2026-05-01", balance_paise: 50_000 },
      { id: "inv-1", due_date: "2026-04-01", balance_paise: 30_000 },
    ];
    const fifo = planFifoAllocation(45_000, invs);
    expect(fifo.allocations).toEqual([
      { invoice_id: "inv-1", amount_paise: 30_000 },
      { invoice_id: "inv-2", amount_paise: 15_000 },
    ]);
    expect(fifo.unallocated_paise).toBe(0);

    const over = planFifoAllocation(100_000, invs);
    expect(over.allocated_paise).toBe(80_000);
    expect(over.unallocated_paise).toBe(20_000);

    const targeted = planFifoAllocation(40_000, invs, "inv-2");
    expect(targeted.allocations[0]).toEqual({ invoice_id: "inv-2", amount_paise: 40_000 });
  });

  it("computes aging buckets accurately", () => {
    const buckets = computeAgingBuckets(
      [
        { due_date: "2026-05-10", balance_paise: 1000, status: "open" },
        { due_date: "2026-04-20", balance_paise: 2000, status: "open" },
        { due_date: "2026-03-10", balance_paise: 3000, status: "partial" },
        { due_date: "2026-01-01", balance_paise: 4000, status: "open" },
        { due_date: "2026-01-01", balance_paise: 0, status: "paid" },
      ],
      "2026-05-01",
    );
    expect(buckets.current.amount_paise).toBe(1000);
    expect(buckets["0-30"].amount_paise).toBe(2000);
    expect(buckets["31-60"].amount_paise).toBe(3000);
    expect(buckets["90+"].amount_paise).toBe(4000);
  });

  it("rejects sensitive card credentials and verifies receipt hashes constant-time", () => {
    expect(() => assertNoCardCredentials({ amount_paise: 1000, method: "upi_qr" })).not.toThrow();
    expect(() => assertNoCardCredentials({ card_number: "4111" })).toThrow(/card_number/i);
    expect(() => assertNoCardCredentials({ meta: { cvv: "123" } })).toThrow(/cvv/i);
    expect(() => assertNoCardCredentials({ expiry: "12/29" })).toThrow(/expiry/i);

    const h = sha256Hex("receipt-payload");
    expect(verifyReceiptHashConstantTime(h, h)).toBe(true);
    expect(verifyReceiptHashConstantTime(h, "0".repeat(64))).toBe(false);
    expect(verifyReceiptHashConstantTime(h, null)).toBe(false);
  });

  it("enforces strict RBAC separation and registers all 7 fee event handlers", () => {
    expect(can("principal", "fees:approve")).toBe(true);
    expect(can("super_admin", "fees:approve")).toBe(true);
    for (const r of ["accountant", "admin_staff", "teacher", "trustee", "parent", "student"]) {
      expect(can(r, "fees:approve"), `${r} fees:approve`).toBe(false);
    }
    expect(can("accountant", "fees:manage")).toBe(true);
    expect(can("accountant", "fees:reconcile")).toBe(true);
    expect(can("admin_staff", "fees:collect")).toBe(true);
    expect(can("admin_staff", "fees:manage")).toBe(false);
    expect(can("parent", "fees:read_own")).toBe(true);
    expect(can("student", "fees:read_own")).toBe(true);
    expect(can("parent", "fees:collect")).toBe(false);

    const handlers = buildHandlers({ db: {} as never, notify: vi.fn().mockResolvedValue([]), captureLead: vi.fn() });
    for (const evt of FEE_EVENT_TYPES) {
      expect(handlers[evt], `handler for ${evt}`).toBeTypeOf("function");
    }
  });
});
