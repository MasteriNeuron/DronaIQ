import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import { validatePromotionPlan } from "./engine";
import { promotionPlanSchema } from "./schemas";

export interface PromotionActor {
  tenantId: string;
  userId: string;
  role: string;
}

export function createPromotionService(db: SupabaseClient) {
  return {
    /**
     * Dry-run validation: returns counts and any conflicts without touching the DB.
     */
    async preview(actor: PromotionActor, input: unknown) {
      const parsed = promotionPlanSchema.parse(input);
      const check = validatePromotionPlan(parsed);
      if (!check.valid) {
        throw new ApiError(422, "invalid_promotion_plan", check.errors.join("; "));
      }

      const counts = {
        total: parsed.decisions.length,
        promote: parsed.decisions.filter((d) => d.action === "promote").length,
        detain: parsed.decisions.filter((d) => d.action === "detain").length,
        graduate: parsed.decisions.filter((d) => d.action === "graduate").length,
      };

      return { valid: true, counts, decisions: parsed.decisions };
    },

    /**
     * Executes the promotion plan atomically via the SECURITY DEFINER RPC.
     */
    async execute(actor: PromotionActor, input: unknown) {
      const parsed = promotionPlanSchema.parse(input);
      const check = validatePromotionPlan(parsed);
      if (!check.valid) {
        throw new ApiError(422, "invalid_promotion_plan", check.errors.join("; "));
      }

      const decisionsJson = parsed.decisions.map((d) => ({
        student_id: d.student_id,
        action: d.action,
        target_class_id: d.target_class_id ?? null,
        target_section_id: d.target_section_id ?? null,
        new_roll_no: d.new_roll_no ?? null,
      }));

      const { data, error } = await db.rpc("execute_section_promotion", {
        p_tenant_id: actor.tenantId,
        p_from_session_id: parsed.from_session_id,
        p_to_session_id: parsed.to_session_id,
        p_from_section_id: parsed.from_section_id,
        p_decisions: decisionsJson,
        p_actor_user_id: actor.userId,
      });

      if (error) {
        // Map known PG error codes
        if (error.code === "22023") {
          throw new ApiError(422, "invalid_value", error.message);
        }
        if (error.code === "P0404") {
          throw new ApiError(404, "not_found", error.message);
        }
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "promotion.executed",
        resourceType: "promotion_batches",
        resourceId: (data as Record<string, unknown>)?.batch_id as string | undefined,
        metadata: { total: parsed.decisions.length },
      });

      return data;
    },

    async listBatches(tenantId: string, filters: { from_session_id?: string; to_session_id?: string } = {}) {
      let query = db
        .from("promotion_batches")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("executed_at", { ascending: false });

      if (filters.from_session_id) query = query.eq("from_session_id", filters.from_session_id);
      if (filters.to_session_id) query = query.eq("to_session_id", filters.to_session_id);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },
  };
}
