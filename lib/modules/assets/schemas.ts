import { z } from "zod";
import { isValidStorageKey } from "@/lib/modules/campus-ops/storage-key";

export const ASSET_CATEGORIES = [
  "it_hardware",
  "furniture",
  "lab_equipment",
  "av_smartboard",
  "electrical",
  "sports_equipment",
  "building_fixture",
  "other",
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_CONDITIONS = [
  "new",
  "good",
  "fair",
  "needs_repair",
  "damaged",
  "disposed",
] as const;
export type AssetCondition = (typeof ASSET_CONDITIONS)[number];

export const ASSET_STATUSES = [
  "active",
  "under_maintenance",
  "disposal_pending",
  "disposed",
  "missing",
] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const MAINTENANCE_TYPES = [
  "preventive",
  "repair",
  "amc_service",
  "calibration",
] as const;
export type MaintenanceType = (typeof MAINTENANCE_TYPES)[number];

export const MAINTENANCE_STATUSES = [
  "open",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

export const createAssetSchema = z.object({
  asset_tag: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(200),
  category: z.enum(ASSET_CATEGORIES),
  serial_no: z.string().trim().max(120).nullable().optional(),
  brand_model: z.string().trim().max(160).nullable().optional(),
  purchase_date: dateYmd.nullable().optional(),
  purchase_cost_paise: z.number().int().min(0).default(0),
  depreciation_rate_bps: z.number().int().min(0).max(10_000).default(1500),
  warranty_expires_on: dateYmd.nullable().optional(),
  amc_expires_on: dateYmd.nullable().optional(),
  location_label: z.string().trim().min(1).max(160),
  custodian_staff_id: z.string().uuid().nullable().optional(),
  condition: z.enum(["new", "good", "fair", "needs_repair", "damaged"]).default("good"),
  status: z.enum(["active", "under_maintenance", "missing"]).default("active"),
  /** Optional provenance (Module 17): where the asset came from. The database checks they agree with each other. */
  vendor_id: z.string().uuid().nullable().optional(),
  purchase_order_id: z.string().uuid().nullable().optional(),
  goods_receipt_line_id: z.string().uuid().nullable().optional(),
  vendor_invoice_id: z.string().uuid().nullable().optional(),
  /** Campus the asset belongs to (Module 28). Taken from the purchase order when there is one; people who work at several campuses name it. */
  campus_id: z.string().uuid().nullable().optional(),
});

export const capitalizeGrnLineSchema = z.object({
  goods_receipt_line_id: z.string().uuid(),
  category: z.enum(ASSET_CATEGORIES),
  location_label: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(200).optional(),
  depreciation_rate_bps: z.number().int().min(0).max(10_000).optional(),
  condition: z.enum(["new", "good", "fair", "needs_repair", "damaged"]).optional(),
  custodian_staff_id: z.string().uuid().optional(),
  vendor_invoice_id: z.string().uuid().optional(),
}).strict();

export const patchAssetSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  category: z.enum(ASSET_CATEGORIES).optional(),
  serial_no: z.string().trim().max(120).nullable().optional(),
  brand_model: z.string().trim().max(160).nullable().optional(),
  purchase_date: dateYmd.nullable().optional(),
  purchase_cost_paise: z.number().int().min(0).optional(),
  depreciation_rate_bps: z.number().int().min(0).max(10_000).optional(),
  warranty_expires_on: dateYmd.nullable().optional(),
  amc_expires_on: dateYmd.nullable().optional(),
  condition: z.enum(["new", "good", "fair", "needs_repair", "damaged"]).optional(),
  status: z.enum(["active", "under_maintenance", "missing"]).optional(),
});

export const transferAssetSchema = z.object({
  to_location: z.string().trim().min(1).max(160),
  to_staff_id: z.string().uuid().nullable().optional(),
  handover_note: z.string().trim().max(500).nullable().optional(),
  acknowledged_by_staff_id: z.string().uuid().nullable().optional(),
});

export const requestDisposalSchema = z.object({
  disposal_reason: z.string().trim().min(5, "Disposal reason must be at least 5 characters").max(500),
});

export const approveDisposalSchema = z.object({
  decision: z.enum(["approve", "reject"]).default("approve"),
  disposal_reason: z.string().trim().min(5).max(500).optional(),
});

export const createMaintenanceSchema = z
  .object({
    maintenance_type: z.enum(MAINTENANCE_TYPES),
    vendor_name: z.string().trim().max(160).nullable().optional(),
    cost_paise: z.number().int().min(0).default(0),
    reported_on: dateYmd.optional(),
    completed_on: dateYmd.nullable().optional(),
    status: z.enum(MAINTENANCE_STATUSES).default("open"),
    notes: z.string().trim().max(1000).nullable().optional(),
    attachment_storage_key: z
      .string()
      .trim()
      .refine((v) => isValidStorageKey(v), {
        message: "attachment_storage_key must be a safe internal B2 object key (no URLs or path traversal)",
      })
      .nullable()
      .optional(),
  })
  .refine(
    (v) => !v.reported_on || !v.completed_on || v.completed_on >= v.reported_on,
    { message: "completed_on must be on or after reported_on", path: ["completed_on"] },
  );
