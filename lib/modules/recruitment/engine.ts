import { isValidStorageKey } from "@/lib/modules/campus-ops/storage-key";
import type { ApplicationStage } from "./schemas";

const ALLOWED_STAGE_TRANSITIONS: Record<ApplicationStage, readonly ApplicationStage[]> = {
  applied: ["screening", "rejected", "withdrawn"],
  screening: ["interview", "rejected", "withdrawn"],
  interview: ["offer_pending", "rejected", "withdrawn"],
  offer_pending: ["offered", "rejected", "withdrawn"],
  offered: ["hired", "rejected", "withdrawn"],
  hired: [],
  rejected: [],
  withdrawn: [],
};

/**
 * Enforces human-in-the-loop recruitment stage progression:
 * `applied -> screening -> interview -> offer_pending -> offered -> hired`
 * (or terminal `rejected` / `withdrawn` prior to hiring).
 */
export function canTransitionApplicationStage(
  from: ApplicationStage,
  to: ApplicationStage,
): { ok: true } | { ok: false; reason: string } {
  if (from === to) {
    return { ok: true };
  }
  const allowed = ALLOWED_STAGE_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    return {
      ok: false,
      reason: `Cannot transition candidate stage from '${from}' to '${to}'`,
    };
  }
  return { ok: true };
}

/**
 * Validates optional resume storage key (internal B2 object key only).
 */
export function validateResumeStorageKey(
  key: string | null | undefined,
): { valid: true } | { valid: false; reason: string } {
  if (key === null || key === undefined || key === "") {
    return { valid: true };
  }
  if (!isValidStorageKey(key)) {
    return {
      valid: false,
      reason: "resume_storage_key must be a safe internal B2 object key (no URLs or path traversal)",
    };
  }
  return { valid: true };
}

/**
 * Maker-checker offer approval gate:
 * Transitioning `offer_pending -> offered` requires `principal` (or `super_admin`)
 * and a valid non-negative `offered_ctc_paise`.
 */
export function validateOfferApproval(params: {
  currentStage: ApplicationStage | string;
  actorRole: string;
  offeredCtcPaise: number | null | undefined;
}): { ok: true } | { ok: false; statusCode: 403 | 409 | 422; reason: string } {
  if (params.actorRole !== "principal" && params.actorRole !== "super_admin") {
    return {
      ok: false,
      statusCode: 403,
      reason: "Only principal or super_admin may approve a recruitment offer",
    };
  }
  if (params.currentStage !== "offer_pending") {
    return {
      ok: false,
      statusCode: 409,
      reason: `Application must be in 'offer_pending' before approval (current stage: '${params.currentStage}')`,
    };
  }
  if (params.offeredCtcPaise === null || params.offeredCtcPaise === undefined || params.offeredCtcPaise < 0) {
    return {
      ok: false,
      statusCode: 422,
      reason: "offered_ctc_paise (non-negative) is required to approve an offer",
    };
  }
  return { ok: true };
}
