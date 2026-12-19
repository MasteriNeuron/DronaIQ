import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { postgresJsonbText, sha256Hex, verifyDigestConstantTime } from "./engine";
import { examResultsHandoffV1PayloadSchema } from "./schemas";

export interface HandoffAckResult {
  ackStatus: "acknowledged" | "pending" | "failed";
  detail: string;
}

export interface UpstreamHandoffValidator {
  verifyAndAck(input: {
    tenantId: string;
    handoffId: string;
    outcome: "delivered" | "acknowledged" | "failed";
    error?: string | null;
  }): Promise<HandoffAckResult>;
}

/**
 * Integrates with Module 9's actual producer RPC `public.ack_exam_results_handoff`
 * (branch `feat/m09-examinations-agent02`, migration `20261219000048`).
 * Never fabricates an acknowledgement when Module 9's migration is not yet applied
 * in the current database.
 */
export function createModule9AckAdapter(db: SupabaseClient): UpstreamHandoffValidator {
  return {
    async verifyAndAck(input) {
      const { error } = await db.rpc("ack_exam_results_handoff", {
        p_tenant_id: input.tenantId,
        p_handoff_id: input.handoffId,
        p_outcome: input.outcome,
        p_error: input.error ?? null,
      });
      if (!error) {
        return { ackStatus: "acknowledged", detail: "Acknowledged via Module 9 ack_exam_results_handoff RPC." };
      }
      // PGRST202 / 42883 => Module 9 RPC not yet integrated into this database.
      const code = (error as { code?: string }).code ?? "";
      if (code === "PGRST202" || code === "42883" || /does not exist|not found/i.test(error.message ?? "")) {
        return {
          ackStatus: "pending",
          detail: "Module 9 ack_exam_results_handoff RPC not present in this DB; acknowledgement deferred until integration.",
        };
      }
      return { ackStatus: "failed", detail: error.message ?? "Upstream acknowledgement failed." };
    },
  };
}

/**
 * Validates an incoming `exam-results-handoff.v1` payload strictly:
 * - Contract version must equal `exam-results-handoff.v1`.
 * - Tenant inside payload must match the authenticated session tenant.
 * - Source examination lock must be `final`.
 * - Every candidate mark must be verified/approved/exempt (never `entered` or `rejected`).
 * - Payload integrity check verifies caller-provided SHA-256 digest against either
 *   canonical JSON or raw JSON serialization.
 */
export function validateHandoffPayload(input: {
  sessionTenantId: string;
  rawPayload: unknown;
  claimedSha256: string;
}) {
  const parsed = examResultsHandoffV1PayloadSchema.safeParse(input.rawPayload);
  if (!parsed.success) {
    throw new ApiError(422, "invalid_handoff_contract", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  const p = parsed.data;
  if (p.tenant_id !== input.sessionTenantId) {
    throw new ApiError(403, "cross_tenant_handoff", "Handoff payload tenant_id does not match authenticated tenant.");
  }
  if (p.lock.level !== "final") {
    throw new ApiError(422, "exam_not_finally_locked", "Only finally locked examination handoffs may be ingested.");
  }
  const unverified = p.candidates.filter(
    (c) => c.verification_status === "entered" || c.verification_status === "rejected",
  );
  if (unverified.length > 0) {
    throw new ApiError(
      422,
      "unverified_marks_rejected",
      `${unverified.length} candidate mark(s) are unverified (entered/rejected) and cannot be ingested into official results.`,
    );
  }

  // Module 9 computes SHA-256 over Postgres `v_payload::text` (jsonb::text ordering & spacing).
  // Verify constant-time against canonical JSON, standard JSON.stringify, and Postgres jsonb::text.
  const canonicalSha = sha256Hex(p);
  const rawSha = sha256Hex(JSON.stringify(input.rawPayload));
  const pgJsonbSha = sha256Hex(postgresJsonbText(input.rawPayload));
  const pgParsedSha = sha256Hex(postgresJsonbText(p));
  const integrityOk =
    verifyDigestConstantTime(canonicalSha, input.claimedSha256) ||
    verifyDigestConstantTime(rawSha, input.claimedSha256) ||
    verifyDigestConstantTime(pgJsonbSha, input.claimedSha256) ||
    verifyDigestConstantTime(pgParsedSha, input.claimedSha256);

  if (!integrityOk) {
    throw new ApiError(422, "handoff_integrity_mismatch", "Handoff payload SHA-256 does not match payload content.");
  }

  return p;
}
