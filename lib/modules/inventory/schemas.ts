import { z } from "zod";

export const INVENTORY_CATEGORIES = [
  "stationery",
  "lab_consumable",
  "sports",
  "cleaning",
  "medical",
  "uniform",
  "books",
  "maintenance",
  "other",
] as const;
export type InventoryCategory = (typeof INVENTORY_CATEGORIES)[number];

export const INVENTORY_UNITS = [
  "pcs",
  "box",
  "ream",
  "kg",
  "liter",
  "pack",
  "set",
] as const;
export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

export const INVENTORY_TXN_TYPES = [
  "stock_in",
  "issue",
  "return_to_store",
  "adjustment_in",
  "adjustment_out",
  "damaged_writeoff",
] as const;
export type InventoryTxnType = (typeof INVENTORY_TXN_TYPES)[number];

export const createInventoryItemSchema = z.object({
  item_code: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(200),
  category: z.enum(INVENTORY_CATEGORIES),
  unit: z.enum(INVENTORY_UNITS).default("pcs"),
  current_qty: z.number().min(0).max(1_000_000).default(0),
  reorder_level: z.number().min(0).max(1_000_000).default(0),
  unit_cost_paise: z.number().int().min(0).default(0),
  storage_location: z.string().trim().max(160).nullable().optional(),
  is_active: z.boolean().default(true),
});

export const patchInventoryItemSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  category: z.enum(INVENTORY_CATEGORIES).optional(),
  unit: z.enum(INVENTORY_UNITS).optional(),
  reorder_level: z.number().min(0).max(1_000_000).optional(),
  unit_cost_paise: z.number().int().min(0).optional(),
  storage_location: z.string().trim().max(160).nullable().optional(),
  is_active: z.boolean().optional(),
});

export const createInventoryTxnSchema = z.object({
  item_id: z.string().uuid(),
  txn_type: z.enum(INVENTORY_TXN_TYPES),
  quantity: z.number().positive("Quantity must be strictly positive").max(1_000_000),
  department_name: z.string().trim().max(120).nullable().optional(),
  issued_to_staff_id: z.string().uuid().nullable().optional(),
  reference_no: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  /** Optional stock location; without it, stock goes into / comes out of the default location. */
  location_id: z.string().uuid().nullable().optional(),
});

export const createStockAuditSchema = z.object({
  item_id: z.string().uuid(),
  physical_qty: z.number().min(0).max(1_000_000),
  reason: z.string().trim().max(500).nullable().optional(),
});

export const approveStockAuditSchema = z.object({
  decision: z.enum(["approve", "reject"]).default("approve"),
  reason: z.string().trim().max(500).nullable().optional(),
});

export const saveLocationSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().regex(/^[A-Za-z0-9._-]{1,30}$/, "code may use letters, digits . _ - (max 30)").optional(),
  name: z.string().trim().min(1).max(120).optional(),
  is_default: z.boolean().optional(),
  is_active: z.boolean().optional(),
  /** Campus the new location belongs to (Module 28). Needed by people who work at several campuses; to move an existing one use the campus assignment. */
  campus_id: z.string().uuid().nullable().optional(),
}).strict().refine((v) => v.id || (v.code && v.name), { message: "a new location needs a code and a name", path: ["code"] });

export const transferStockSchema = z.object({
  item_id: z.string().uuid(),
  from_location_id: z.string().uuid(),
  to_location_id: z.string().uuid(),
  quantity: z.number().positive("Quantity must be strictly positive").max(1_000_000),
  reference_no: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(500).optional(),
}).strict();

export const requestAdjustmentSchema = z.object({
  item_id: z.string().uuid(),
  location_id: z.string().uuid().nullable().optional(),
  txn_type: z.enum(["adjustment_in", "adjustment_out", "damaged_writeoff"]),
  quantity: z.number().positive("Quantity must be strictly positive").max(1_000_000),
  reason: z.string().trim().min(5).max(500),
}).strict();

export const decideAdjustmentSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional(),
}).strict();
