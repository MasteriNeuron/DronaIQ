import { describe, expect, it } from "vitest";
import {
  calculateAuditVariance,
  detectLowStockItems,
  exportInventoryCsv,
  requiresPrincipalApproval,
  validateStockMovement,
  type InventoryItemSnapshot,
} from "@/lib/modules/inventory/engine";

describe("inventory engine", () => {
  const sampleItems: InventoryItemSnapshot[] = [
    {
      id: "item-1",
      item_code: "STN-A4",
      name: "A4 Paper Ream",
      category: "stationery",
      unit: "ream",
      current_qty: 5,
      reorder_level: 10,
      unit_cost_paise: 25_000,
      storage_location: "Store Room A",
      is_active: true,
    },
    {
      id: "item-2",
      item_code: "LAB-BEAKER",
      name: "Glass Beaker 250ml",
      category: "lab_consumable",
      unit: "pcs",
      current_qty: 0,
      reorder_level: 8,
      unit_cost_paise: 12_000,
      storage_location: "Chem Lab",
      is_active: true,
    },
    {
      id: "item-3",
      item_code: "CLN-SOAP",
      name: "Handwash Refill",
      category: "cleaning",
      unit: "liter",
      current_qty: 25,
      reorder_level: 10,
      unit_cost_paise: 18_000,
      storage_location: "Utility Room",
      is_active: true,
    },
    {
      id: "item-4",
      item_code: "OLD-CHALK",
      name: "Chalk Box (Discontinued)",
      category: "stationery",
      unit: "box",
      current_qty: 0,
      reorder_level: 5,
      unit_cost_paise: 5_000,
      storage_location: null,
      is_active: false,
    },
  ];

  it("detects active items at or below reorder threshold and calculates deficit", () => {
    const alerts = detectLowStockItems(sampleItems);
    expect(alerts).toHaveLength(2);

    const a4 = alerts.find((a) => a.item.id === "item-1");
    expect(a4?.deficit_qty).toBe(5);
    expect(a4?.severity).toBe("low_stock");

    const beaker = alerts.find((a) => a.item.id === "item-2");
    expect(beaker?.deficit_qty).toBe(8);
    expect(beaker?.severity).toBe("out_of_stock");

    // Inactive item excluded even though current_qty <= reorder_level
    expect(alerts.find((a) => a.item.id === "item-4")).toBeUndefined();
  });

  it("validates stock movements and rejects negative resulting stock", () => {
    expect(
      validateStockMovement({ currentQty: 10, txnType: "stock_in", quantity: 5 }),
    ).toEqual({ ok: true, qtyBefore: 10, qtyAfter: 15 });

    expect(
      validateStockMovement({ currentQty: 10, txnType: "issue", quantity: 4 }),
    ).toEqual({ ok: true, qtyBefore: 10, qtyAfter: 6 });

    const overIssue = validateStockMovement({
      currentQty: 3,
      txnType: "issue",
      quantity: 5,
    });
    expect(overIssue.ok).toBe(false);

    const overWriteoff = validateStockMovement({
      currentQty: 2,
      txnType: "damaged_writeoff",
      quantity: 4,
    });
    expect(overWriteoff.ok).toBe(false);

    expect(
      validateStockMovement({ currentQty: 10, txnType: "issue", quantity: 0 }).ok,
    ).toBe(false);

    expect(requiresPrincipalApproval("adjustment_in")).toBe(true);
    expect(requiresPrincipalApproval("adjustment_out")).toBe(true);
    expect(requiresPrincipalApproval("damaged_writeoff")).toBe(true);
    expect(requiresPrincipalApproval("issue")).toBe(false);
  });

  it("calculates positive, negative, and zero physical-count audit variance", () => {
    // Surplus (physical > system -> adjustment_in)
    expect(calculateAuditVariance({ systemQty: 20, physicalQty: 24.5 })).toEqual({
      system_qty: 20,
      physical_qty: 24.5,
      variance_qty: 4.5,
      adjustment_txn_type: "adjustment_in",
      adjustment_qty: 4.5,
    });

    // Shortage (physical < system -> adjustment_out)
    expect(calculateAuditVariance({ systemQty: 20, physicalQty: 17 })).toEqual({
      system_qty: 20,
      physical_qty: 17,
      variance_qty: -3,
      adjustment_txn_type: "adjustment_out",
      adjustment_qty: 3,
    });

    // Exact match
    expect(calculateAuditVariance({ systemQty: 15, physicalQty: 15 })).toEqual({
      system_qty: 15,
      physical_qty: 15,
      variance_qty: 0,
      adjustment_txn_type: null,
      adjustment_qty: 0,
    });
  });

  it("defuses spreadsheet formula injection in CSV stock exports", () => {
    const malicious: InventoryItemSnapshot[] = [
      {
        id: "evil-1",
        item_code: "=CMD|' /C calc'!A0",
        name: "+SUM(1,2)",
        category: "stationery",
        unit: "pcs",
        current_qty: 10,
        reorder_level: 2,
        unit_cost_paise: 1000,
        storage_location: "@HYPERLINK(\"http://evil\")",
        is_active: true,
      },
      {
        id: "evil-2",
        item_code: "-2+3",
        name: "Normal Marker",
        category: "stationery",
        unit: "pcs",
        current_qty: 5,
        reorder_level: 1,
        unit_cost_paise: 2500,
        storage_location: "Cupboard 1",
        is_active: true,
      },
    ];

    const csv = exportInventoryCsv(malicious);
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("'=CMD|' /C calc'!A0");
    expect(lines[1]).toContain("'+SUM(1,2)");
    expect(lines[1]).toContain("'@HYPERLINK");
    expect(lines[2]).toContain("'-2+3");
  });
});
