import type { SupabaseClient } from "@supabase/supabase-js";

export const CERTIFICATE_EVENT_TYPES = [
  "certificate.requested",
  "certificate.review_requested",
  "certificate.clearance_requested",
  "certificate.clearance_completed",
  "certificate.approved",
  "certificate.generated",
  "certificate.signed",
  "certificate.issued",
  "certificate.verified",
  "certificate.cancelled",
  "certificate.reissued",
  "certificate.downloaded",
] as const;

export type CertificateEventType = (typeof CERTIFICATE_EVENT_TYPES)[number];

export interface CertificateEventInput {
  tenantId: string;
  eventType: CertificateEventType;
  idempotencyKey: string;
  correlationId?: string | null;
  /** Strictly non-PII operational metadata only. */
  payload: Record<string, unknown>;
}

/**
 * Emits a durable idempotent event into public.domain_events via the existing outbox RPC.
 * Never throws on duplicate idempotency keys (Postgres ON CONFLICT DO NOTHING).
 */
export async function emitCertificateEvent(
  db: SupabaseClient,
  input: CertificateEventInput,
): Promise<{ emitted: boolean; eventId: string | null }> {
  const safePayload = {
    ...input.payload,
    ...(input.correlationId ? { correlation_id: input.correlationId } : {}),
  };
  const { data, error } = await db.rpc("emit_domain_event", {
    p_tenant_id: input.tenantId,
    p_event_type: input.eventType,
    p_payload: safePayload,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) return { emitted: false, eventId: null };
  return { emitted: Boolean(data), eventId: typeof data === "string" ? data : null };
}
