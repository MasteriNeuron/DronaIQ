import type { SupabaseClient } from "@supabase/supabase-js";

export const RESULT_EVENT_TYPES = [
  "result.calculated",
  "result.submitted_for_moderation",
  "result.approved",
  "result.published",
  "result.amended",
  "report_card.generated",
  "report_card.reissued",
] as const;

export type ResultEventType = (typeof RESULT_EVENT_TYPES)[number];

/**
 * Emits an idempotent event into public.domain_events via the existing outbox RPC.
 * Note: For `result.published`, `result.amended`, `report_card.generated`, and
 * `report_card.reissued`, the SQL RPC `public.publish_result_batch` emits the events
 * INSIDE the same database transaction as the publication commit.
 */
export async function emitResultEvent(
  db: SupabaseClient,
  input: {
    tenantId: string;
    eventType: ResultEventType;
    idempotencyKey: string;
    correlationId?: string | null;
    payload: Record<string, unknown>;
  },
): Promise<{ emitted: boolean; eventId: string | null }> {
  const { data, error } = await db.rpc("emit_domain_event", {
    p_tenant_id: input.tenantId,
    p_event_type: input.eventType,
    p_payload: {
      schema_version: 1,
      ...input.payload,
      ...(input.correlationId ? { correlation_id: input.correlationId } : {}),
    },
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) return { emitted: false, eventId: null };
  return { emitted: Boolean(data), eventId: typeof data === "string" ? data : null };
}
