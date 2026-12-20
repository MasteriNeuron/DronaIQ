import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { notify, APPROVER_ROLES, NOTIFY_TEMPLATES } from "@/lib/modules/inventory-procurement/notify";
import {
  calculateAuditVariance,
  detectLowStockItems,
  exportInventoryCsv,
  requiresPrincipalApproval,
  validateStockMovement,
  type InventoryItemSnapshot,
} from "./engine";
import {
  approveStockAuditSchema,
  createInventoryItemSchema,
  createInventoryTxnSchema,
  decideAdjustmentSchema,
  requestAdjustmentSchema,
  saveLocationSchema,
  transferStockSchema,
  createStockAuditSchema,
  patchInventoryItemSchema,
} from "./schemas";

const PRINCIPAL_ROLES = new Set(["super_admin", "principal"]);

/** Maps the database's stable error codes onto the API's error contract. */
export function mapInventoryRpcError(error: { code?: string; message?: string }): ApiError {
  const msg = error.message ?? undefined;
  if (error.code === "P0409") return new ApiError(409, "insufficient_stock", msg);
  if (error.code === "P0404") return new ApiError(404, "not_found", msg);
  if (error.code === "P0403" || error.code === "42501") return new ApiError(403, "forbidden", msg);
  if (error.code === "22023" || error.code === "23514") return new ApiError(422, "invalid_value", msg);
  return new ApiError(500, "server_error");
}

export function createInventoryService(db: SupabaseClient) {
  return {
    async listItems(
      tenantId: string,
      filters: { category?: string; is_active?: boolean } = {},
    ) {
      let query = db
        .from("inventory_items")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("name", { ascending: true });

      if (filters.category) query = query.eq("category", filters.category);
      if (filters.is_active !== undefined) query = query.eq("is_active", filters.is_active);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return (data ?? []) as InventoryItemSnapshot[];
    },

    async exportItemsCsv(tenantId: string): Promise<string> {
      const items = await this.listItems(tenantId);
      return exportInventoryCsv(items);
    },

    async listLowStock(tenantId: string) {
      const items = await this.listItems(tenantId, { is_active: true });
      const alerts = detectLowStockItems(items);
      return {
        items: alerts.map((a) => ({
          ...a.item,
          deficit_qty: a.deficit_qty,
          severity: a.severity,
        })),
        count: alerts.length,
      };
    },

    async createItem(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createInventoryItemSchema.parse(input);

      const { data, error } = await db
        .from("inventory_items")
        .insert({
          tenant_id: actor.tenantId,
          item_code: parsed.item_code,
          name: parsed.name,
          category: parsed.category,
          unit: parsed.unit,
          current_qty: parsed.current_qty,
          reorder_level: parsed.reorder_level,
          unit_cost_paise: parsed.unit_cost_paise,
          storage_location: parsed.storage_location ?? null,
          is_active: parsed.is_active,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict", "item_code already exists");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "inventory.item.created",
        resourceType: "inventory_items",
        resourceId: data.id as string,
        ipHash,
        metadata: { item_code: parsed.item_code, initial_qty: parsed.current_qty },
      });

      return data;
    },

    async updateItem(actor: CampusOpsActor, itemId: string, input: unknown, ipHash?: string) {
      const parsed = patchInventoryItemSchema.parse(input);

      const { data, error } = await db
        .from("inventory_items")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", itemId)
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "inventory.item.updated",
        resourceType: "inventory_items",
        resourceId: itemId,
        ipHash,
      });

      return data;
    },

    async listTransactions(
      tenantId: string,
      filters: { item_id?: string; txn_type?: string } = {},
    ) {
      let query = db
        .from("inventory_transactions")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(200);

      if (filters.item_id) query = query.eq("item_id", filters.item_id);
      if (filters.txn_type) query = query.eq("txn_type", filters.txn_type);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async recordTransaction(actor: CampusOpsActor, input: unknown) {
      const parsed = createInventoryTxnSchema.parse(input);
      const needsApproval = requiresPrincipalApproval(parsed.txn_type);

      if (needsApproval && !PRINCIPAL_ROLES.has(actor.role)) {
        throw new ApiError(
          403,
          "forbidden",
          `Principal approval is required for '${parsed.txn_type}'`,
        );
      }
      if (needsApproval) {
        // Module 17: an adjustment needs two different people (maker-checker). One person can no longer record and approve it alone.
        throw new ApiError(
          403,
          "forbidden",
          `'${parsed.txn_type}' needs two people: request it at /inventory/adjustments and have a different principal approve it`,
        );
      }

      // Pre-check current stock for clear validation message before RPC lock
      const { data: item, error: itemErr } = await db
        .from("inventory_items")
        .select("id, current_qty")
        .eq("tenant_id", actor.tenantId)
        .eq("id", parsed.item_id)
        .maybeSingle();

      if (itemErr) throw new ApiError(500, "server_error");
      if (!item) throw new ApiError(404, "not_found", "Inventory item not found");

      const check = validateStockMovement({
        currentQty: Number(item.current_qty),
        txnType: parsed.txn_type,
        quantity: parsed.quantity,
      });

      if (!check.ok) {
        throw new ApiError(409, "insufficient_stock", check.reason);
      }

      const movementArgs = {
        p_tenant_id: actor.tenantId,
        p_item_id: parsed.item_id,
        p_txn_type: parsed.txn_type,
        p_quantity: parsed.quantity,
        p_department_name: parsed.department_name ?? null,
        p_issued_to_staff_id: parsed.issued_to_staff_id ?? null,
        p_reference_no: parsed.reference_no ?? null,
        p_notes: parsed.notes ?? null,
        p_recorded_by: actor.userId,
        p_approved_by: null,
      };
      const { data, error } = parsed.location_id
        ? await db.rpc("inventory_record_movement_at", { ...movementArgs, p_location_id: parsed.location_id })
        : await db.rpc("record_inventory_movement", movementArgs);

      if (error) {
        if (error.code === "P0409") throw new ApiError(409, "insufficient_stock", error.message);
        if (error.code === "P0404") throw new ApiError(404, "not_found", error.message);
        if (error.code === "P0403") throw new ApiError(403, "forbidden", error.message);
        if (error.code === "22023") throw new ApiError(422, "invalid_value", error.message);
        throw new ApiError(500, "server_error");
      }

      return data;
    },

    // -----------------------------------------------------------------------
    // Physical Stock Audits
    // -----------------------------------------------------------------------
    async listAudits(tenantId: string, filters: { status?: string; item_id?: string } = {}) {
      let query = db
        .from("inventory_stock_audits")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(200);

      if (filters.status) query = query.eq("status", filters.status);
      if (filters.item_id) query = query.eq("item_id", filters.item_id);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createAudit(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createStockAuditSchema.parse(input);

      const { data: item, error: itemErr } = await db
        .from("inventory_items")
        .select("id, current_qty")
        .eq("tenant_id", actor.tenantId)
        .eq("id", parsed.item_id)
        .maybeSingle();

      if (itemErr) throw new ApiError(500, "server_error");
      if (!item) throw new ApiError(404, "not_found", "Inventory item not found");

      const variance = calculateAuditVariance({
        systemQty: Number(item.current_qty),
        physicalQty: parsed.physical_qty,
      });

      const { data, error } = await db
        .from("inventory_stock_audits")
        .insert({
          tenant_id: actor.tenantId,
          item_id: parsed.item_id,
          system_qty: variance.system_qty,
          physical_qty: variance.physical_qty,
          variance_qty: variance.variance_qty,
          reason: parsed.reason ?? null,
          status: "pending_approval",
          counted_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "inventory.audit.submitted",
        resourceType: "inventory_stock_audits",
        resourceId: data.id as string,
        ipHash,
        metadata: {
          item_id: parsed.item_id,
          system_qty: variance.system_qty,
          physical_qty: variance.physical_qty,
          variance_qty: variance.variance_qty,
        },
      });

      return data;
    },

    async approveAudit(actor: CampusOpsActor, auditId: string, input: unknown, ipHash?: string) {
      const parsed = approveStockAuditSchema.parse(input ?? {});

      const { data: audit, error: fetchErr } = await db
        .from("inventory_stock_audits")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", auditId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!audit) throw new ApiError(404, "not_found");
      if (audit.status !== "pending_approval") {
        throw new ApiError(409, "invalid_transition", `Audit is '${audit.status}', expected 'pending_approval'`);
      }

      if (audit.counted_by === actor.userId) {
        throw new ApiError(403, "forbidden", "A stock audit cannot be approved or rejected by the person who counted it");
      }

      const nowIso = new Date().toISOString();

      if (parsed.decision === "reject") {
        const { data: rejected, error: rejErr } = await db
          .from("inventory_stock_audits")
          .update({
            status: "rejected",
            reason: parsed.reason ?? audit.reason,
            approved_by: actor.userId,
            approved_at: nowIso,
          })
          .eq("tenant_id", actor.tenantId)
          .eq("id", auditId)
          .select("*")
          .single();

        if (rejErr) throw new ApiError(500, "server_error");

        await writeCampusAuditLog(db, {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          actorRole: actor.role,
          action: "inventory.audit.rejected",
          resourceType: "inventory_stock_audits",
          resourceId: auditId,
          ipHash,
        });

        return { audit: rejected, movement: null };
      }

      // Compute adjustment against the live item quantity so stock stays consistent
      const { data: item, error: itemErr } = await db
        .from("inventory_items")
        .select("id, current_qty")
        .eq("tenant_id", actor.tenantId)
        .eq("id", audit.item_id as string)
        .maybeSingle();

      if (itemErr) throw new ApiError(500, "server_error");
      if (!item) throw new ApiError(404, "not_found", "Inventory item not found");

      const variance = calculateAuditVariance({
        systemQty: Number(item.current_qty),
        physicalQty: Number(audit.physical_qty),
      });

      let movement: unknown = null;
      if (variance.adjustment_txn_type && variance.adjustment_qty > 0) {
        const { data: rpcData, error: rpcErr } = await db.rpc("record_inventory_movement", {
          p_tenant_id: actor.tenantId,
          p_item_id: audit.item_id as string,
          p_txn_type: variance.adjustment_txn_type,
          p_quantity: variance.adjustment_qty,
          p_department_name: null,
          p_issued_to_staff_id: null,
          p_reference_no: `AUDIT-${auditId.slice(0, 8)}`,
          p_notes: parsed.reason ?? (audit.reason as string | null) ?? "Physical stock audit adjustment",
          p_recorded_by: audit.counted_by as string,
          p_approved_by: actor.userId,
        });

        if (rpcErr) {
          if (rpcErr.code === "P0409") throw new ApiError(409, "insufficient_stock", rpcErr.message);
          throw new ApiError(500, "server_error");
        }
        movement = rpcData;
      }

      const { data: approved, error: appErr } = await db
        .from("inventory_stock_audits")
        .update({
          status: "approved",
          approved_by: actor.userId,
          approved_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", auditId)
        .select("*")
        .single();

      if (appErr) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "inventory.audit.approved",
        resourceType: "inventory_stock_audits",
        resourceId: auditId,
        ipHash,
        metadata: { variance_qty: variance.variance_qty, movement_posted: Boolean(movement) },
      });

      return { audit: approved, movement };
    },
    // -----------------------------------------------------------------------
    // Locations, transfers, adjustments, reconciliation (Module 17)
    // -----------------------------------------------------------------------
    async listLocations(tenantId: string) {
      const { data, error } = await db.rpc("inventory_locations_list_v1", { p_tenant_id: tenantId });
      if (error) throw mapInventoryRpcError(error);
      return data;
    },

    async saveLocation(actor: CampusOpsActor, input: unknown) {
      const parsed = saveLocationSchema.parse(input);
      const { data, error } = await db.rpc("inventory_location_save_v1", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_data: parsed });
      if (error) throw mapInventoryRpcError(error);
      return data;
    },

    async stockLevels(tenantId: string, itemId?: string) {
      const { data, error } = await db.rpc("inventory_stock_levels_v1", { p_tenant_id: tenantId, p_item_id: itemId ?? null });
      if (error) throw mapInventoryRpcError(error);
      return data;
    },

    async transferStock(actor: CampusOpsActor, input: unknown) {
      const parsed = transferStockSchema.parse(input);
      const { data, error } = await db.rpc("inventory_transfer_v1", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_data: parsed });
      if (error) throw mapInventoryRpcError(error);
      return data;
    },

    async listTransfers(tenantId: string, itemId?: string) {
      const { data, error } = await db.rpc("inventory_transfers_list_v1", { p_tenant_id: tenantId, p_item_id: itemId ?? null, p_limit: 100 });
      if (error) throw mapInventoryRpcError(error);
      return data;
    },

    async requestAdjustment(actor: CampusOpsActor, input: unknown) {
      const parsed = requestAdjustmentSchema.parse(input);
      const { data, error } = await db.rpc("inventory_adjustment_request_v1", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_data: parsed });
      if (error) throw mapInventoryRpcError(error);
      const row = data as { id?: string; item_id?: string; quantity?: number; txn_type?: string } | null;
      await notify(db, { tenantId: actor.tenantId, template: NOTIFY_TEMPLATES.adjustmentPending, roles: APPROVER_ROLES, excludeUserId: actor.userId, dedupeKey: `adjustment_pending:${row?.id}`,
        variables: { txn_type: parsed.txn_type, quantity: parsed.quantity } });
      return data;
    },

    async decideAdjustment(actor: CampusOpsActor, requestId: string, input: unknown) {
      const parsed = decideAdjustmentSchema.parse(input);
      const { data, error } = await db.rpc("inventory_adjustment_decide_v1", {
        p_tenant_id: actor.tenantId, p_actor: actor.userId, p_request_id: requestId, p_decision: parsed.decision, p_note: parsed.note ?? null,
      });
      if (error) throw mapInventoryRpcError(error);
      const row = data as { requested_by?: string } | null;
      await notify(db, { tenantId: actor.tenantId, template: NOTIFY_TEMPLATES.adjustmentDecided, userIds: [row?.requested_by], excludeUserId: actor.userId, dedupeKey: `adjustment_decided:${requestId}:${parsed.decision}`,
        variables: { decision: parsed.decision } });
      return data;
    },

    async listAdjustments(tenantId: string, status?: string) {
      const { data, error } = await db.rpc("inventory_adjustments_list_v1", { p_tenant_id: tenantId, p_status: status ?? null, p_limit: 100 });
      if (error) throw mapInventoryRpcError(error);
      return data;
    },

    /** Reports every item whose total differs from the sum of its locations, and every location whose quantity differs from opening + movements + transfers. */
    async reconcile(tenantId: string, itemId?: string) {
      const { data, error } = await db.rpc("inventory_reconcile_v1", { p_tenant_id: tenantId, p_item_id: itemId ?? null });
      if (error) throw mapInventoryRpcError(error);
      return data;
    },
  };
}
