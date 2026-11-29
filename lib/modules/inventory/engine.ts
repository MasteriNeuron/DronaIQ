import { toCsv } from "@/lib/modules/bulk-import/csv";
import type { InventoryTxnType } from "./schemas";

// ---------------------------------------------------------------------------
// Low-stock reorder detector
// ---------------------------------------------------------------------------

export interface InventoryItemSnapshot {
  id: string;
  item_code: string;
  name: string;
  category: string;
  unit: string;
  current_qty: number;
  reorder_level: number;
  unit_cost_paise: number;
  storage_location?: string | null;
  is_active: boolean;
}

export interface LowStockAlert<T extends InventoryItemSnapshot = InventoryItemSnapshot> {
  item: T;
  deficit_qty: number;
  severity: "out_of_stock" | "low_stock";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Flags active inventory items whose `current_qty <= reorder_level`.
 */
export function detectLowStockItems<T extends InventoryItemSnapshot>(
  items: readonly T[],
): LowStockAlert<T>[] {
  return items
    .filter((item) => item.is_active && Number(item.current_qty) <= Number(item.reorder_level))
    .map((item) => {
      const current = Number(item.current_qty);
      const reorder = Number(item.reorder_level);
      return {
        item,
        deficit_qty: round2(Math.max(0, reorder - current)),
        severity: current <= 0 ? ("out_of_stock" as const) : ("low_stock" as const),
      };
    });
}

// ---------------------------------------------------------------------------
// Stock movement validation (rejects negative stock)
// ---------------------------------------------------------------------------

const INBOUND_TXN_TYPES = new Set<InventoryTxnType>([
  "stock_in",
  "return_to_store",
  "adjustment_in",
]);

export function requiresPrincipalApproval(txnType: InventoryTxnType): boolean {
  return (
    txnType === "adjustment_in" ||
    txnType === "adjustment_out" ||
    txnType === "damaged_writeoff"
  );
}

export function validateStockMovement(params: {
  currentQty: number;
  txnType: InventoryTxnType;
  quantity: number;
}): { ok: true; qtyBefore: number; qtyAfter: number } | { ok: false; reason: string } {
  const { currentQty, txnType, quantity } = params;

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: "Movement quantity must be strictly positive" };
  }

  if (INBOUND_TXN_TYPES.has(txnType)) {
    return {
      ok: true,
      qtyBefore: round2(currentQty),
      qtyAfter: round2(currentQty + quantity),
    };
  }

  if (currentQty < quantity) {
    return {
      ok: false,
      reason: `Insufficient stock for '${txnType}': available ${currentQty}, requested ${quantity}`,
    };
  }

  return {
    ok: true,
    qtyBefore: round2(currentQty),
    qtyAfter: round2(currentQty - quantity),
  };
}

// ---------------------------------------------------------------------------
// Physical count variance calculator
// ---------------------------------------------------------------------------

export interface AuditVarianceResult {
  system_qty: number;
  physical_qty: number;
  variance_qty: number;
  adjustment_txn_type: "adjustment_in" | "adjustment_out" | null;
  adjustment_qty: number;
}

/**
 * Computes physical-count variance: `variance_qty = physical_qty - system_qty`
 * and flags the adjustment direction (`adjustment_in` for surplus, `adjustment_out` for shortage).
 */
export function calculateAuditVariance(params: {
  systemQty: number;
  physicalQty: number;
}): AuditVarianceResult {
  if (params.physicalQty < 0) {
    throw new Error("physicalQty cannot be negative");
  }
  const sys = round2(params.systemQty);
  const phys = round2(params.physicalQty);
  const variance = round2(phys - sys);

  let direction: "adjustment_in" | "adjustment_out" | null = null;
  if (variance > 0) direction = "adjustment_in";
  else if (variance < 0) direction = "adjustment_out";

  return {
    system_qty: sys,
    physical_qty: phys,
    variance_qty: variance,
    adjustment_txn_type: direction,
    adjustment_qty: round2(Math.abs(variance)),
  };
}

// ---------------------------------------------------------------------------
// Formula-defused CSV stock export
// ---------------------------------------------------------------------------

/**
 * Exports inventory stock rows to RFC 4180 CSV with formula-injection defusal
 * (`=`, `+`, `-`, `@`, `\t`, `\r` cells prefixed with `'`).
 */
export function exportInventoryCsv(items: readonly InventoryItemSnapshot[]): string {
  const headers = [
    "item_code",
    "name",
    "category",
    "unit",
    "current_qty",
    "reorder_level",
    "unit_cost_paise",
    "storage_location",
    "is_active",
  ];

  const rows = items.map((item) => [
    item.item_code,
    item.name,
    item.category,
    item.unit,
    item.current_qty,
    item.reorder_level,
    item.unit_cost_paise,
    item.storage_location ?? "",
    item.is_active ? "true" : "false",
  ]);

  return toCsv(headers, rows);
}
