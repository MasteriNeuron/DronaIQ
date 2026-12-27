import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { createCampusGate, type Viewer } from "@/lib/modules/inventory-procurement/campus";
import type { Rpc } from "@/lib/db/rpc";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  buildAssetAlerts,
  canRequestDisposal,
  computeAssetBookValue,
  validateDisposalApproval,
  type AssetAlertRecord,
  type MaintenanceAlertRecord,
} from "./engine";
import {
  approveDisposalSchema,
  capitalizeGrnLineSchema,
  createAssetSchema,
  createMaintenanceSchema,
  patchAssetSchema,
  requestDisposalSchema,
  transferAssetSchema,
} from "./schemas";
import { istToday } from "@/lib/admin/format";

export function createAssetsService(db: SupabaseClient) {
  const gate = createCampusGate(db as unknown as Rpc);
  return {
    async listAssets(
      v: Viewer,
      filters: { status?: string; category?: string } = {},
    ) {
      const acc = await gate.access(v);
      if (acc.mode !== "school_wide" && !(acc.mode === "scoped" && acc.campus_ids.length > 0)) return [];
      let query = db
        .from("fixed_assets")
        .select("*")
        .eq("tenant_id", v.tenantId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (acc.mode === "scoped") query = query.in("campus_id", acc.campus_ids);

      if (filters.status) query = query.eq("status", filters.status);
      if (filters.category) query = query.eq("category", filters.category);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async getAssetById(v: Viewer, assetId: string) {
      const tenantId = v.tenantId;
      await gate.assertRead(v, "asset", assetId);
      const { data: asset, error } = await db
        .from("fixed_assets")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("id", assetId)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!asset) throw new ApiError(404, "not_found");

      const [custodyRes, maintRes] = await Promise.all([
        db
          .from("asset_custody_logs")
          .select("*")
          .eq("tenant_id", tenantId)
          .eq("asset_id", assetId)
          .order("created_at", { ascending: false }),
        db
          .from("asset_maintenance_logs")
          .select("*")
          .eq("tenant_id", tenantId)
          .eq("asset_id", assetId)
          .order("created_at", { ascending: false }),
      ]);

      if (custodyRes.error || maintRes.error) {
        throw new ApiError(500, "server_error");
      }
      // History keeps the campus it was made at: a record of work done at another campus is not shown, even on an asset that has since moved here.
      const custodyRows = await gate.filter(v, "custody", (custodyRes.data ?? []) as Record<string, unknown>[]);
      const maintRows = await gate.filter(v, "maintenance", (maintRes.data ?? []) as Record<string, unknown>[]);

      const slm = computeAssetBookValue({
        purchaseCostPaise: Number(asset.purchase_cost_paise),
        depreciationRateBps: Number(asset.depreciation_rate_bps),
        purchaseDate: asset.purchase_date as string | null,
        method: "SLM",
      });
      const wdv = computeAssetBookValue({
        purchaseCostPaise: Number(asset.purchase_cost_paise),
        depreciationRateBps: Number(asset.depreciation_rate_bps),
        purchaseDate: asset.purchase_date as string | null,
        method: "WDV",
      });

      return {
        asset,
        depreciation: { slm, wdv },
        custody_logs: custodyRows,
        maintenance_logs: maintRows,
      };
    },

    async createAsset(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createAssetSchema.parse(input);
      // An asset bought on an order belongs to the order's campus (the database takes it from there and refuses a different one). Any other asset
      // is created at the campus the person chooses, or at their only campus.
      if (parsed.purchase_order_id) await gate.assert(actor, "purchase_order", parsed.purchase_order_id, true);
      const campusId = parsed.purchase_order_id && !parsed.campus_id ? null : await gate.chooseCampus(actor, parsed.campus_id ?? null);

      const { data, error } = await db
        .from("fixed_assets")
        .insert({
          tenant_id: actor.tenantId,
          asset_tag: parsed.asset_tag,
          name: parsed.name,
          category: parsed.category,
          serial_no: parsed.serial_no ?? null,
          brand_model: parsed.brand_model ?? null,
          purchase_date: parsed.purchase_date ?? null,
          purchase_cost_paise: parsed.purchase_cost_paise,
          depreciation_rate_bps: parsed.depreciation_rate_bps,
          warranty_expires_on: parsed.warranty_expires_on ?? null,
          amc_expires_on: parsed.amc_expires_on ?? null,
          location_label: parsed.location_label,
          custodian_staff_id: parsed.custodian_staff_id ?? null,
          condition: parsed.condition,
          status: parsed.status,
          created_by: actor.userId,
          vendor_id: parsed.vendor_id ?? null,
          purchase_order_id: parsed.purchase_order_id ?? null,
          goods_receipt_line_id: parsed.goods_receipt_line_id ?? null,
          vendor_invoice_id: parsed.vendor_invoice_id ?? null,
          campus_id: campusId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23514") throw new ApiError(422, "invalid_value", error.message);
        if (error.code === "23505") throw new ApiError(409, "conflict", "asset_tag already exists");
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid custodian_staff_id");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "assets.created",
        resourceType: "fixed_assets",
        resourceId: data.id as string,
        ipHash,
        metadata: { asset_tag: parsed.asset_tag, category: parsed.category },
      });

      return data;
    },

    /** Creates the missing fixed assets for an accepted goods-receipt line, once per unit however often it is called. */
    async capitalizeGrnLine(actor: CampusOpsActor, input: unknown) {
      const parsed = capitalizeGrnLineSchema.parse(input);
      await gate.assert(actor, "grn_line", parsed.goods_receipt_line_id, true);
      const { data, error } = await db.rpc("fin_asset_capitalize_grn_line_v1", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_data: parsed });
      if (error) {
        if (error.code === "P0404") throw new ApiError(404, "not_found", error.message);
        if (error.code === "42501" || error.code === "P0403") throw new ApiError(403, "forbidden", error.message);
        if (error.code === "P0409") throw new ApiError(409, "conflict", error.message);
        if (error.code === "22023" || error.code === "23514") throw new ApiError(422, "invalid_value", error.message);
        throw new ApiError(500, "server_error");
      }
      return data;
    },

    async updateAsset(actor: CampusOpsActor, assetId: string, input: unknown, ipHash?: string) {
      const parsed = patchAssetSchema.parse(input);
      await gate.assert(actor, "asset", assetId, true);

      const { data: current, error: fetchErr } = await db
        .from("fixed_assets")
        .select("status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");
      if (current.status === "disposed") {
        throw new ApiError(409, "conflict", "Disposed assets cannot be edited");
      }

      const { data, error } = await db
        .from("fixed_assets")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "assets.updated",
        resourceType: "fixed_assets",
        resourceId: assetId,
        ipHash,
      });

      return data;
    },

    async transferAsset(actor: CampusOpsActor, assetId: string, input: unknown, ipHash?: string) {
      await gate.assert(actor, "asset", assetId, true);
      const parsed = transferAssetSchema.parse(input);

      const { data: asset, error: fetchErr } = await db
        .from("fixed_assets")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!asset) throw new ApiError(404, "not_found");
      if (asset.status === "disposed") {
        throw new ApiError(409, "conflict", "Cannot transfer a disposed asset");
      }

      const nowIso = new Date().toISOString();
      const fromLocation = asset.location_label as string | null;
      const fromStaffId = asset.custodian_staff_id as string | null;

      const { data: updatedAsset, error: updErr } = await db
        .from("fixed_assets")
        .update({
          location_label: parsed.to_location,
          custodian_staff_id: parsed.to_staff_id ?? null,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .select("*")
        .single();

      if (updErr) {
        if (updErr.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid staff reference");
        throw new ApiError(500, "server_error");
      }

      const { data: custodyLog, error: logErr } = await db
        .from("asset_custody_logs")
        .insert({
          tenant_id: actor.tenantId,
          asset_id: assetId,
          from_location: fromLocation,
          to_location: parsed.to_location,
          from_staff_id: fromStaffId,
          to_staff_id: parsed.to_staff_id ?? null,
          handover_note: parsed.handover_note ?? null,
          transferred_by: actor.userId,
          acknowledged_by_staff_id: parsed.acknowledged_by_staff_id ?? null,
          acknowledged_at: parsed.acknowledged_by_staff_id ? nowIso : null,
        })
        .select("*")
        .single();

      if (logErr) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "assets.custody.transferred",
        resourceType: "fixed_assets",
        resourceId: assetId,
        ipHash,
        metadata: {
          from_location: fromLocation,
          to_location: parsed.to_location,
          from_staff_id: fromStaffId,
          to_staff_id: parsed.to_staff_id ?? null,
        },
      });

      return { asset: updatedAsset, custody_log: custodyLog };
    },

    async requestDisposal(actor: CampusOpsActor, assetId: string, input: unknown, ipHash?: string) {
      await gate.assert(actor, "asset", assetId, true);
      const parsed = requestDisposalSchema.parse(input);

      const { data: asset, error: fetchErr } = await db
        .from("fixed_assets")
        .select("id, status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!asset) throw new ApiError(404, "not_found");

      const check = canRequestDisposal(asset.status as string);
      if (!check.ok) {
        throw new ApiError(409, "invalid_transition", check.reason);
      }

      const { data, error } = await db
        .from("fixed_assets")
        .update({
          status: "disposal_pending",
          disposal_reason: parsed.disposal_reason,
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "assets.disposal.requested",
        resourceType: "fixed_assets",
        resourceId: assetId,
        ipHash,
        metadata: { disposal_reason: parsed.disposal_reason },
      });

      return data;
    },

    async approveDisposal(actor: CampusOpsActor, assetId: string, input: unknown, ipHash?: string) {
      await gate.assert(actor, "asset", assetId, true);   // the approver is checked separately from the requester: both must be allowed at the asset's campus
      const parsed = approveDisposalSchema.parse(input ?? {});

      const { data: asset, error: fetchErr } = await db
        .from("fixed_assets")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!asset) throw new ApiError(404, "not_found");

      const finalReason = parsed.disposal_reason ?? (asset.disposal_reason as string | null);
      const guard = validateDisposalApproval({
        currentStatus: asset.status as string,
        actorRole: actor.role,
        disposalReason: finalReason,
      });

      if (!guard.ok) {
        throw new ApiError(
          guard.statusCode,
          guard.statusCode === 403 ? "forbidden" : guard.statusCode === 409 ? "invalid_transition" : "invalid_value",
          guard.reason,
        );
      }

      const nowIso = new Date().toISOString();

      if (parsed.decision === "reject") {
        const { data, error } = await db
          .from("fixed_assets")
          .update({
            status: "active",
            disposal_reason: null,
            updated_at: nowIso,
          })
          .eq("tenant_id", actor.tenantId)
          .eq("id", assetId)
          .select("*")
          .single();

        if (error) throw new ApiError(500, "server_error");

        await writeCampusAuditLog(db, {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          actorRole: actor.role,
          action: "assets.disposal.rejected",
          resourceType: "fixed_assets",
          resourceId: assetId,
          ipHash,
        });

        return data;
      }

      const { data, error } = await db
        .from("fixed_assets")
        .update({
          status: "disposed",
          condition: "disposed",
          disposal_reason: finalReason,
          disposal_approved_by: actor.userId,
          disposed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "assets.disposal.approved",
        resourceType: "fixed_assets",
        resourceId: assetId,
        ipHash,
        metadata: { disposal_reason: finalReason },
      });

      return data;
    },

    async listMaintenance(v: Viewer, assetId: string) {
      const tenantId = v.tenantId;
      await gate.assertRead(v, "asset", assetId);
      const { data, error } = await db
        .from("asset_maintenance_logs")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("asset_id", assetId)
        .order("created_at", { ascending: false });

      if (error) throw new ApiError(500, "server_error");
      return gate.filter(v, "maintenance", (data ?? []) as Record<string, unknown>[]);
    },

    async createMaintenance(actor: CampusOpsActor, assetId: string, input: unknown, ipHash?: string) {
      const parsed = createMaintenanceSchema.parse(input);
      await gate.assert(actor, "asset", assetId, true);

      const { data: asset, error: assetErr } = await db
        .from("fixed_assets")
        .select("id, status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", assetId)
        .maybeSingle();

      if (assetErr) throw new ApiError(500, "server_error");
      if (!asset) throw new ApiError(404, "not_found");
      if (asset.status === "disposed") {
        throw new ApiError(409, "conflict", "Cannot log maintenance on a disposed asset");
      }

      const { data, error } = await db
        .from("asset_maintenance_logs")
        .insert({
          tenant_id: actor.tenantId,
          asset_id: assetId,
          maintenance_type: parsed.maintenance_type,
          vendor_name: parsed.vendor_name ?? null,
          cost_paise: parsed.cost_paise,
          reported_on: parsed.reported_on ?? istToday(),
          completed_on: parsed.completed_on ?? null,
          status: parsed.status,
          notes: parsed.notes ?? null,
          attachment_storage_key: parsed.attachment_storage_key ?? null,
          logged_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      if (parsed.status === "open" || parsed.status === "in_progress") {
        await db
          .from("fixed_assets")
          .update({ status: "under_maintenance", updated_at: new Date().toISOString() })
          .eq("tenant_id", actor.tenantId)
          .eq("id", assetId)
          .eq("status", "active");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "assets.maintenance.logged",
        resourceType: "asset_maintenance_logs",
        resourceId: data.id as string,
        ipHash,
        metadata: { asset_id: assetId, maintenance_type: parsed.maintenance_type, cost_paise: parsed.cost_paise },
      });

      return data;
    },

    async getAlerts(v: Viewer, windowDays = 30) {
      const tenantId = v.tenantId;
      const acc = await gate.access(v);
      if (acc.mode !== "school_wide" && !(acc.mode === "scoped" && acc.campus_ids.length > 0)) return buildAssetAlerts({ assets: [], maintenanceLogs: [], asOf: new Date(), windowDays });
      let assetsQ = db.from("fixed_assets").select("id, asset_tag, name, status, warranty_expires_on, amc_expires_on").eq("tenant_id", tenantId);
      let maintQ = db.from("asset_maintenance_logs").select("id, asset_id, maintenance_type, status, reported_on").eq("tenant_id", tenantId).in("status", ["open", "in_progress"]);
      if (acc.mode === "scoped") { assetsQ = assetsQ.in("campus_id", acc.campus_ids); maintQ = maintQ.in("campus_id", acc.campus_ids); }
      const [assetsRes, maintRes] = await Promise.all([assetsQ, maintQ]);

      if (assetsRes.error || maintRes.error) {
        throw new ApiError(500, "server_error");
      }

      return buildAssetAlerts({
        assets: (assetsRes.data ?? []) as AssetAlertRecord[],
        maintenanceLogs: (maintRes.data ?? []) as MaintenanceAlertRecord[],
        asOf: new Date(),
        windowDays,
      });
    },
  };
}
