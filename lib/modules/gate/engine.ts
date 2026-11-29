import { createHash } from "node:crypto";
import {
  VERIFICATION_METHODS,
  type VerificationMethod,
  type VisitorStatus,
} from "./schemas";

// ---------------------------------------------------------------------------
// Pass number formatters
// ---------------------------------------------------------------------------

/** Formats a visitor pass number: e.g. `VIS/2026-11-29/001`. */
export function formatVisitorPassNo(dateYmd: string, sequence: number): string {
  const safeSeq = Math.max(1, Math.floor(sequence));
  return `VIS/${dateYmd}/${String(safeSeq).padStart(3, "0")}`;
}

/** Formats a student early-pickup pass number: e.g. `SGP/2026-11-29/001`. */
export function formatStudentPassNo(dateYmd: string, sequence: number): string {
  const safeSeq = Math.max(1, Math.floor(sequence));
  return `SGP/${dateYmd}/${String(safeSeq).padStart(3, "0")}`;
}

// ---------------------------------------------------------------------------
// DPDP ID proof last-4 validation
// ---------------------------------------------------------------------------

/**
 * Validates DPDP-compliant `id_proof_last4`: optional, max 4 alphanumeric characters.
 * Rejects full government IDs (e.g., 12-digit Aadhaar or 10-char PAN).
 */
export function validateIdProofLast4(
  last4: string | null | undefined,
): { valid: true } | { valid: false; reason: string } {
  if (last4 === null || last4 === undefined || last4 === "") {
    return { valid: true };
  }
  const trimmed = last4.trim();
  if (trimmed.length > 4) {
    return {
      valid: false,
      reason: "Only the last 4 characters of an ID proof may be stored (DPDP minimization)",
    };
  }
  if (!/^[A-Za-z0-9]{1,4}$/.test(trimmed)) {
    return {
      valid: false,
      reason: "id_proof_last4 must contain only alphanumeric characters",
    };
  }
  return { valid: true };
}

// ---------------------------------------------------------------------------
// Visitor state machine
// ---------------------------------------------------------------------------

export type VisitorAction = "approve" | "deny" | "checkout";

export function transitionVisitorStatus(
  currentStatus: VisitorStatus,
  action: VisitorAction,
): { ok: true; nextStatus: VisitorStatus } | { ok: false; reason: string } {
  if (action === "approve") {
    if (currentStatus !== "pending_host_approval") {
      return {
        ok: false,
        reason: `Cannot approve visitor from status '${currentStatus}'; expected 'pending_host_approval'`,
      };
    }
    return { ok: true, nextStatus: "checked_in" };
  }

  if (action === "deny") {
    if (currentStatus !== "pending_host_approval") {
      return {
        ok: false,
        reason: `Cannot deny visitor from status '${currentStatus}'; expected 'pending_host_approval'`,
      };
    }
    return { ok: true, nextStatus: "denied" };
  }

  if (action === "checkout") {
    if (currentStatus !== "checked_in") {
      return {
        ok: false,
        reason: `Cannot check out visitor from status '${currentStatus}'; expected 'checked_in'`,
      };
    }
    return { ok: true, nextStatus: "checked_out" };
  }

  return { ok: false, reason: `Unsupported visitor action: ${String(action)}` };
}

// ---------------------------------------------------------------------------
// Early-pickup child-safety guard
// ---------------------------------------------------------------------------

export interface EarlyPickupPassState {
  status: string;
  verification_method: string | null | undefined;
  approved_by: string | null | undefined;
  approved_at: string | null | undefined;
}

/**
 * Child-safe early-pickup guard:
 * A student cannot be marked `exited` unless:
 *  1) `status === 'approved'`
 *  2) Human approver metadata (`approved_by` and `approved_at`) is present
 *  3) A recognized `verification_method` is recorded
 */
export function validateEarlyPickupExit(
  pass: EarlyPickupPassState,
): { ok: true } | { ok: false; reason: string } {
  if (pass.status !== "approved") {
    return {
      ok: false,
      reason: `Student gate pass must be 'approved' before exit (current status: '${pass.status}')`,
    };
  }
  if (!pass.approved_by || !pass.approved_at) {
    return {
      ok: false,
      reason: "Student gate pass is missing human approver record (approved_by / approved_at)",
    };
  }
  if (
    !pass.verification_method ||
    !(VERIFICATION_METHODS as readonly string[]).includes(pass.verification_method)
  ) {
    return {
      ok: false,
      reason: "A valid guardian verification_method is required before releasing student",
    };
  }
  return { ok: true };
}

export function hashPickupOtp(otp: string): string {
  return createHash("sha256").update(otp.trim(), "utf8").digest("hex");
}

export function verifyPickupOtp(otp: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  return hashPickupOtp(otp) === storedHash;
}

// ---------------------------------------------------------------------------
// Overstay visitor detection
// ---------------------------------------------------------------------------

export interface ActiveVisitorRecord {
  id: string;
  pass_no: string;
  visitor_name: string;
  status: VisitorStatus | string;
  checked_in_at: string | null;
  checked_out_at?: string | null;
  [key: string]: unknown;
}

export interface VisitorOverstayReport<T extends ActiveVisitorRecord = ActiveVisitorRecord> {
  visitor: T;
  checked_in_minutes: number;
  is_overstay: boolean;
  overstay_minutes: number;
}

export const DEFAULT_VISITOR_OVERSTAY_HOURS = 4;

/**
 * Evaluates currently checked-in visitors and flags anyone exceeding `maxHours` (default 4h).
 */
export function detectOverstayVisitors<T extends ActiveVisitorRecord>(
  visitors: readonly T[],
  now: Date = new Date(),
  maxHours: number = DEFAULT_VISITOR_OVERSTAY_HOURS,
): VisitorOverstayReport<T>[] {
  const thresholdMs = Math.max(0, maxHours) * 60 * 60 * 1000;
  const nowMs = now.getTime();

  return visitors
    .filter((v) => v.status === "checked_in" && !v.checked_out_at && Boolean(v.checked_in_at))
    .map((visitor) => {
      const checkedInMs = new Date(visitor.checked_in_at!).getTime();
      const elapsedMs = Math.max(0, nowMs - checkedInMs);
      const checkedInMinutes = Math.floor(elapsedMs / 60_000);
      const isOverstay = elapsedMs > thresholdMs;
      const overstayMinutes = isOverstay ? Math.floor((elapsedMs - thresholdMs) / 60_000) : 0;

      return {
        visitor,
        checked_in_minutes: checkedInMinutes,
        is_overstay: isOverstay,
        overstay_minutes: overstayMinutes,
      };
    });
}

export function isValidVerificationMethod(v: string): v is VerificationMethod {
  return (VERIFICATION_METHODS as readonly string[]).includes(v);
}
